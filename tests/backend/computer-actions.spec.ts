import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { settleFinishedCodeExecutions } = vi.hoisted(() => ({
    settleFinishedCodeExecutions: vi.fn()
}))

vi.mock("../../convex/_generated/server", () => ({
    action: (config: unknown) => config,
    internalAction: (config: unknown) => config
}))

vi.mock("../../convex/_generated/api", () => {
    const reference = (path: string): unknown =>
        new Proxy(
            {},
            {
                get: (_target, key) =>
                    key === "toString" || key === Symbol.toPrimitive
                        ? () => path
                        : reference(path ? `${path}.${String(key)}` : String(key))
            }
        )
    return { internal: reference(""), api: reference("") }
})

vi.mock("../../convex/lib/account_deletion_gate", () => ({
    assertAccountNotDeletingForAction: vi.fn()
}))
vi.mock("../../convex/lib/identity", () => ({ getUserIdentity: vi.fn() }))
vi.mock("../../convex/lib/encryption", () => ({
    decryptKey: vi.fn(async () => "secret")
}))
vi.mock("../../convex/attachments", () => ({ r2: {} }))
vi.mock("../../convex/lib/sandbox/runner", () => ({ settleFinishedCodeExecutions }))
vi.mock("../../convex/lib/sandbox/math_kit_template", () => ({ refreshMathTemplate: vi.fn() }))

import {
    deleteComputerForUser,
    executeOnComputer,
    reconcileComputers,
    runComputerRetention,
    suspendIdleComputer
} from "../../convex/computer_actions"
import { COMPUTER_SESSION_ROLLOVER_MS } from "../../convex/lib/sandbox/computer_policy"
import {
    type SentRequest,
    finished,
    isCommand,
    lines,
    print,
    started,
    stubVercelApi,
    stubVercelEnv
} from "../fixtures/vercel-api"

type Handler = { handler: (ctx: any, args: any) => Promise<any> }
const execute = (ctx: unknown, command = "git push") =>
    (executeOnComputer as unknown as Handler).handler(ctx, { userId: "user-1", command })

let sent: SentRequest[]

/**
 * One computer on Vercel. Stopping it ends the session, and the next one starts healthy unless
 * `crashedSessions` says otherwise. A crashed VM still reads as running and refuses every command.
 */
const stubComputer = ({
    status = "running",
    exists = true,
    crashedSessions = 0,
    onCommand = () => lines(started, print("pushed"), finished()),
    onPrepare = () => lines(started, finished()),
    onPolicyChange = () => Response.json({}),
    driveUsedBytes = 0,
    snapshotBytes
}: {
    status?: string
    exists?: boolean
    crashedSessions?: number
    onCommand?: () => Response
    onPrepare?: () => Response
    onPolicyChange?: () => Response
    driveUsedBytes?: number | ""
    snapshotBytes?: number
} = {}) => {
    let session = 1
    const handle = () =>
        Response.json({
            sandbox: { name: "sandbox" },
            session: { id: `session-${session}`, status }
        })

    sent = stubVercelApi((request) => {
        const { method, path, body } = request
        if (path.endsWith("/network-policy") || method === "PATCH") return onPolicyChange()
        if (path.endsWith("/stop")) {
            session += 1
            return Response.json({
                snapshot: snapshotBytes === undefined ? undefined : { sizeBytes: snapshotBytes }
            })
        }
        if (isCommand(request)) {
            if (session <= crashedSessions) return new Response("", { status: 500 })
            if (isUserCommand(request)) return onCommand()
            if (body.command === "df") {
                return lines(
                    started,
                    print(driveUsedBytes === "" ? "" : `     Used\n${driveUsedBytes}\n`),
                    finished()
                )
            }
            return body.command === "mkdir" ? onPrepare() : lines(started, finished())
        }
        if (path.includes("/cmd/")) {
            return Response.json({ error: { code: "sandbox_stopped" } }, { status: 410 })
        }
        if (path === "/v2/sandboxes/sessions") {
            return Response.json({ sessions: [], pagination: { next: null } })
        }
        if (path === "/v3/sandboxes") exists = true
        if (method === "GET" && !exists) return new Response("", { status: 404 })
        if (path === "/v3/sandboxes" || method === "GET") return handle()
        return Response.json({})
    })
}

const isUserCommand = (request: SentRequest) =>
    isCommand(request) && request.body.command === "bash" && request.body.args[0] === "-lc"
const userCommands = () => sent.filter(isUserCommand)
const stops = () => sent.filter(({ path }) => path.endsWith("/stop"))
const deletes = () => sent.filter(({ method }) => method === "DELETE").map(({ path }) => path)

const createRecord = (overrides: Record<string, unknown> = {}) => ({
    _id: "computer-1",
    userId: "user-1",
    authUserId: "user-1",
    sandboxName: "sandbox",
    driveName: "drive",
    status: "ready",
    ...overrides
})

const createCtx = (record: Record<string, unknown>, queries: Record<string, unknown> = {}) => {
    const mutations: string[] = []
    return {
        mutations,
        scheduler: {
            runAfter: vi.fn(async () => "scheduled-id"),
            cancel: vi.fn(async () => undefined)
        },
        runAction: vi.fn(async (): Promise<unknown> => undefined),
        runMutation: vi.fn(async (reference: unknown) => {
            const name = String(reference)
            mutations.push(name)
            if (name.endsWith("beginComputerExecution")) {
                return { ok: true, mode: "prepare", record }
            }
            if (name.endsWith("markComputerSessionPrepared")) return true
            if (name.endsWith("claimComputerRecovery")) return { status: "recover" }
            if (name.endsWith("claimComputerIdleStop")) return record
            if (name.endsWith("claimComputerDeletion")) return record
            if (name.endsWith("reserveCreditForMessage")) return { allowed: true }
            return undefined
        }),
        runQuery: vi.fn(async (reference: unknown) => {
            const name = String(reference)
            const stubbed = Object.keys(queries).find((key) => name.endsWith(key))
            if (stubbed) return queries[stubbed]
            if (name.endsWith("listEnabledComputerKeys")) return []
            if (name.endsWith("getComputerForUser")) return record
            if (name.endsWith("getUserCreditPlanInternal")) return "free"
            return undefined
        })
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    vi.stubGlobal("setTimeout", (callback: () => void) => {
        queueMicrotask(callback)
        return 0
    })
    stubVercelEnv()
    stubComputer()
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe("running a command on the computer", () => {
    it.each([
        ["the VM answers with an error", () => new Response("", { status: 500 })],
        [
            "the connection drops",
            () => {
                throw new TypeError("fetch failed")
            }
        ],
        [
            "the sandbox stops part way through",
            () => lines(started, { stream: "error", data: { message: "Sandbox stopped" } })
        ],
        ["the connection drops and the sandbox is gone afterwards", () => lines(started)]
    ])("never reruns a command when %s", async (_case, onCommand) => {
        stubComputer({ onCommand })

        const result = await execute(createCtx(createRecord()))

        expect(userCommands()).toHaveLength(1)
        expect(stops()).toHaveLength(0)
        expect(result.success).toBe(false)
        expect(result.error).toContain("may or may not have finished")
    })

    const refuseAsAsleep = () =>
        Response.json({ error: { code: "sandbox_stopping" } }, { status: 422 })
    const wakes = () => sent.filter(({ url }) => url.searchParams.get("resume") === "true")

    it("wakes a computer that turns out to be asleep, then runs the command once", async () => {
        const replies = [refuseAsAsleep(), lines(started, finished())]
        stubComputer({ onPrepare: () => replies.shift() as Response })

        const result = await execute(createCtx(createRecord()))

        expect(result).toMatchObject({ success: true, stdout: "pushed" })
        expect(wakes()).toHaveLength(2)
        expect(userCommands()).toHaveLength(1)
    })

    it("leaves the computer asleep if the user put it to sleep as the command was sent", async () => {
        stubComputer({ onCommand: refuseAsAsleep })

        const result = await execute(createCtx(createRecord()))

        expect(result.success).toBe(false)
        expect(wakes()).toHaveLength(1)
        expect(userCommands()).toHaveLength(1)
    })

    it("restarts a crashed VM before the command starts, then runs it once", async () => {
        stubComputer({ crashedSessions: 1 })

        const result = await execute(createCtx(createRecord()))

        expect(stops()).toHaveLength(1)
        expect(userCommands().map(({ path }) => path)).toEqual([
            "/v2/sandboxes/sessions/session-2/cmd"
        ])
        expect(result.success).toBe(true)
    })

    it("restarts a VM that says nothing at all", async () => {
        const silent = AbortSignal.abort()
        vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(silent)

        const result = await execute(createCtx(createRecord()))

        expect(stops()).toHaveLength(1)
        expect(userCommands()).toHaveLength(1)
        expect(result.success).toBe(true)
    })

    it("marks the computer stuck when a restart doesn't help", async () => {
        stubComputer({ crashedSessions: 2 })
        const ctx = createCtx(createRecord())

        const result = await execute(ctx)

        expect(result.success).toBe(false)
        expect(ctx.runMutation).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ stuck: true })
        )
    })

    it("runs nothing if a key change can't reach the sandbox", async () => {
        stubComputer({ onPolicyChange: () => new Response("", { status: 400 }) })

        const result = await execute(createCtx(createRecord({ keysChangedAt: 10 })))

        expect(userCommands()).toHaveLength(0)
        expect(result.success).toBe(false)
        expect(result.error).toContain("nothing ran")
    })

    it("sends a pending key change to the running session before the command runs", async () => {
        await execute(createCtx(createRecord({ keysChangedAt: 10, keysAppliedAt: 5 })))

        const policyChange = sent.findIndex(({ path }) => path.endsWith("/network-policy"))
        expect(policyChange).toBeGreaterThan(-1)
        expect(policyChange).toBeLessThan(sent.findIndex(isUserCommand))
        expect(sent.some(({ method }) => method === "PATCH")).toBe(true)
    })

    it("notices a key that changed while the computer was waking up", async () => {
        const ctx = createCtx(createRecord(), {
            getComputerForUser: createRecord({ keysChangedAt: 10 })
        })

        await execute(ctx)

        expect(sent.some(({ path }) => path.endsWith("/network-policy"))).toBe(true)
    })

    it("warns Silky in the result while the computer is over its storage limit", async () => {
        const ctx = createCtx(createRecord(), {
            getComputerOverLimitNotice: {
                usedBytes: 12_000_000_000,
                limitBytes: 10_000_000_000,
                deletesAt: Date.UTC(2026, 11, 12)
            }
        })

        const result = await execute(ctx)

        expect(result.success).toBe(true)
        expect(result.storageWarning).toContain("12.0 GB used of 10.0 GB")
        expect(result.storageWarning).toContain("2026-12-12")
    })

    it("closes an old billing window and re-checks credit before the next command", async () => {
        const ctx = createCtx(
            createRecord({
                billingMessageKey: "old-window",
                billingStartedAt: Date.now() - COMPUTER_SESSION_ROLLOVER_MS,
                reservedMicrousd: 100
            })
        )

        await execute(ctx)

        expect(stops()).toHaveLength(1)
        expect(
            ctx.mutations.filter((name) => name.endsWith("reserveCreditForMessage"))
        ).toHaveLength(1)
    })

    it("stops when the user has no credit left for a new window", async () => {
        const ctx = createCtx(
            createRecord({ billingMessageKey: "old-window", billingStartedAt: 1 })
        )
        const runMutation = ctx.runMutation.getMockImplementation()
        ctx.runMutation.mockImplementation(async (reference: unknown) =>
            String(reference).endsWith("reserveCreditForMessage")
                ? { allowed: false, reason: "usage" }
                : runMutation?.(reference)
        )

        const result = await execute(ctx)

        expect(userCommands()).toHaveLength(0)
        expect(result.error).toContain("usage limit")
    })

    it("leaves a young billing window open", async () => {
        await execute(
            createCtx(
                createRecord({
                    billingMessageKey: "window",
                    billingStartedAt: Date.now() - 60_000
                })
            )
        )

        expect(stops()).toHaveLength(0)
    })

    it("waits briefly when another command is preparing the session, then runs in parallel", async () => {
        const record = createRecord({
            sessionState: "running",
            billingMessageKey: "window",
            billingStartedAt: Date.now()
        })
        const ctx = createCtx(record)
        let attempts = 0
        const baseMutation = ctx.runMutation.getMockImplementation()
        ctx.runMutation.mockImplementation(async (reference: unknown) => {
            const name = String(reference)
            if (name.endsWith("beginComputerExecution")) {
                attempts += 1
                return attempts === 1
                    ? { ok: false, reason: "preparing" }
                    : { ok: true, mode: "join", record }
            }
            return baseMutation?.(reference)
        })

        const result = await execute(ctx, "ls -la")

        expect(attempts).toBe(2)
        expect(result.success).toBe(true)
        expect(userCommands()).toHaveLength(1)
        expect(
            ctx.mutations.filter((name) => name.endsWith("reserveCreditForMessage"))
        ).toHaveLength(0)
    })

    it("reuses a sibling's VM recovery when joining a crashed session", async () => {
        stubComputer({ crashedSessions: 1 })
        const record = createRecord({
            sessionState: "running",
            billingMessageKey: "window",
            billingStartedAt: Date.now()
        })
        const ctx = createCtx(record)
        const baseMutation = ctx.runMutation.getMockImplementation()
        ctx.runMutation.mockImplementation(async (reference: unknown) => {
            const name = String(reference)
            if (name.endsWith("beginComputerExecution")) {
                return { ok: true, mode: "join", record }
            }
            if (name.endsWith("claimComputerRecovery")) {
                // The sibling restarts the VM while this command waits.
                await fetch(
                    new URL("https://api.vercel.com/v2/sandboxes/sessions/session-1/stop"),
                    {
                        method: "POST"
                    }
                )
                return { status: "recovered" }
            }
            return baseMutation?.(reference)
        })

        const result = await execute(ctx, "pwd")

        expect(stops()).toHaveLength(1)
        expect(userCommands()).toHaveLength(1)
        expect(result.success).toBe(true)
    })
})

describe("rebuilding a computer on its Drive", () => {
    const rebuild = async (record: Record<string, unknown>) => {
        const ctx = createCtx(createRecord({ status: "archived", ...record }))
        await execute(ctx)
        return ctx
    }
    const driveRequests = () => sent.filter(({ path }) => path.startsWith("/v2/sandboxes/drives/"))
    const created = () => sent.find(({ path }) => path === "/v3/sandboxes")

    beforeEach(() => {
        stubComputer({ exists: false })
    })

    it("asks for a sized Drive only when the computer recorded one", async () => {
        await rebuild({ driveMaxBytes: 5_000_000_000 })

        expect(driveRequests().map(({ body }) => body.maxSizeBytes)).toEqual([5_000_000_000])
        expect(created()?.body.mounts).toEqual({
            "/vercel/workspace": { drive: "drive", mode: "read-write" }
        })
    })

    it("doesn't state a size for a Drive that predates plan limits", async () => {
        await rebuild({})

        expect(driveRequests()).toHaveLength(0)
        expect(created()?.body.mounts["/vercel/workspace"].drive).toBe("drive")
    })

    it("stops calling the computer archived even when setup fails after the rebuild", async () => {
        stubComputer({ exists: false, crashedSessions: 2 })

        const ctx = await rebuild({})

        expect(userCommands()).toHaveLength(0)
        expect(ctx.mutations.some((name) => name.endsWith("markComputerRebuilt"))).toBe(true)
    })

    it("uses the sandbox an earlier rebuild made if its reply was lost", async () => {
        stubComputer()

        const ctx = await rebuild({})

        expect(created()).toBeUndefined()
        expect(userCommands()).toHaveLength(1)
        expect(ctx.mutations.some((name) => name.endsWith("markComputerRebuilt"))).toBe(true)
    })
})

describe("putting the computer to sleep", () => {
    const suspend = (ctx: unknown) =>
        (suspendIdleComputer as unknown as Handler).handler(ctx, {
            computerId: "computer-1",
            activityLeaseId: "lease"
        })

    it("records the Drive and snapshot size as it stops", async () => {
        stubComputer({ driveUsedBytes: 1_234_567, snapshotBytes: 800 })
        const ctx = createCtx(createRecord())

        await suspend(ctx)

        expect(ctx.runMutation).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ driveUsedBytes: 1_234_567, snapshotBytes: 800 })
        )
    })

    it("keeps the last reading when the new one can't be read", async () => {
        stubComputer({ driveUsedBytes: "" })
        const ctx = createCtx(createRecord())

        await suspend(ctx)

        expect(ctx.runMutation).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ driveUsedBytes: undefined })
        )
    })

    it("doesn't wake a computer that is already asleep just to measure it", async () => {
        stubComputer({ status: "stopped" })

        await suspend(createCtx(createRecord()))

        expect(sent.filter(isCommand)).toHaveLength(0)
        expect(sent[0].url.searchParams.get("resume")).toBe("false")
    })

    it("drops a snapshot past the plan limit and keeps the Drive", async () => {
        await suspend(createCtx(createRecord({ snapshotBytes: 50_000_000_000 })))

        expect(deletes()).toEqual(["/v2/sandboxes/sandbox"])
    })

    it("keeps a snapshot within the plan limit", async () => {
        await suspend(createCtx(createRecord({ snapshotBytes: 900_000_000 })))

        expect(deletes()).toEqual([])
    })
})

describe("purging a computer that stayed over its storage limit", () => {
    const DAY_MS = 24 * 60 * 60_000
    const run = (ctx: unknown) => (runComputerRetention as unknown as Handler).handler(ctx, {})
    const overLimit = (days: number, overrides: Record<string, unknown> = {}) =>
        createRecord({
            overLimitSince: Date.now() - days * DAY_MS,
            overLimitWarningsSent: 3,
            ...overrides
        })
    const ctxFor = (record: Record<string, unknown>) =>
        createCtx(record, { listComputersForRetention: [], listComputersOverLimit: [record] })
    const purged = (ctx: ReturnType<typeof createCtx>) =>
        ctx.mutations.some((name) => name.endsWith("removeComputerRecord"))

    beforeEach(() => {
        stubComputer({ status: "stopped" })
    })

    it("emails the user first, and doesn't purge", async () => {
        const ctx = ctxFor(overLimit(0, { overLimitWarningsSent: 0 }))

        await run(ctx)

        expect(ctx.runAction).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ daysLeft: 35, reason: "storage" })
        )
        expect(ctx.mutations.some((name) => name.endsWith("recordComputerOverLimitWarning"))).toBe(
            true
        )
        expect(purged(ctx)).toBe(false)
    })

    it("purges once the deadline passes and every warning has gone out", async () => {
        const ctx = ctxFor(overLimit(36))

        await run(ctx)

        expect(purged(ctx)).toBe(true)
    })

    it("waits for a computer that's awake, in case it's being cleaned up", async () => {
        const ctx = ctxFor(overLimit(36, { sessionState: "running" }))

        await run(ctx)

        expect(purged(ctx)).toBe(false)
    })

    it("keeps going when one computer's step fails", async () => {
        const failing = overLimit(0, { overLimitWarningsSent: 0 })
        const next = overLimit(36, { _id: "computer-2" })
        const ctx = createCtx(next, {
            listComputersForRetention: [],
            listComputersOverLimit: [failing, next]
        })
        ctx.runAction.mockRejectedValueOnce(new Error("mail is down"))

        await run(ctx)

        expect(purged(ctx)).toBe(true)
    })
})

describe("the 15-minute reconcile", () => {
    it("still repairs a stuck computer when settling code executions fails", async () => {
        const record = createRecord({ sessionState: "stuck" })
        const ctx = createCtx(record, {
            listComputersNeedingReconcile: { stale: [record], abandoned: [] }
        })
        settleFinishedCodeExecutions.mockRejectedValue(new Error("Vercel is unavailable"))

        await (reconcileComputers as unknown as Handler).handler(ctx, {})

        expect(stops()).toHaveLength(1)
        expect(ctx.mutations.some((name) => name.endsWith("markComputerStopped"))).toBe(true)
    })
})

describe("deleting an account's computer", () => {
    it.each([
        ["", undefined],
        [" even when Vercel already lost them", 404]
    ])("removes the sandbox, the Drive, and the keys%s", async (_case, status) => {
        stubComputer({ status: "stopped" })
        if (status) sent = stubVercelApi(() => new Response("", { status }))
        const ctx = createCtx(createRecord())

        await (deleteComputerForUser as unknown as Handler).handler(ctx, { userId: "user-1" })

        expect(deletes()).toEqual(["/v2/sandboxes/sandbox", "/v2/sandboxes/drives/drive"])
        expect(ctx.mutations.some((name) => name.endsWith("removeComputerRecord"))).toBe(true)
        expect(ctx.mutations.some((name) => name.endsWith("deleteComputerKeysForUser"))).toBe(true)
    })
})
