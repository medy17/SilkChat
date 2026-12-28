import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { fileOwners } = vi.hoisted(() => ({ fileOwners: new Map<string, string | undefined>() }))

vi.mock("../../convex/_generated/server", () => ({ internalAction: (config: unknown) => config }))
vi.mock("../../convex/_generated/api", () => ({
    internal: {
        credits: { settleToolUsageCosts: "settleToolUsageCosts" }
    }
}))
vi.mock("../../convex/attachments", () => ({
    r2: {
        createDirectUpload: async (_ctx: unknown, { key }: { key: string }) => ({
            url: "https://r2.test/upload",
            key
        }),
        syncMetadata: async (_ctx: unknown, key: string, options?: { authorId?: string }) =>
            fileOwners.set(key, options?.authorId)
    }
}))

import { runSandboxCommand } from "../../convex/lib/sandbox/api"
import { exportSandboxArtifacts, selectArtifactCandidates } from "../../convex/lib/sandbox/export"
import {
    encodeCodeArguments,
    runEphemeralCode,
    settleFinishedCodeExecutions
} from "../../convex/lib/sandbox/runner"
import {
    type Reply,
    type SentRequest,
    finished,
    isCommand,
    lines,
    print,
    started,
    stubVercelApi,
    stubVercelEnv
} from "../fixtures/vercel-api"

let sent: SentRequest[]
const vercelReplies = (...replies: Reply[]) => {
    sent = stubVercelApi(...replies)
}

const creates: Reply = ({ path }) =>
    path === "/v3/sandboxes"
        ? Response.json({ sandbox: { name: "sandbox" }, session: { id: "session-1" } })
        : undefined
const stops: Reply = ({ path }) => (path.endsWith("/stop") ? Response.json({}) : undefined)
const lists =
    (listing = ""): Reply =>
    ({ body }) =>
        body?.args?.includes("list-artifacts")
            ? lines(started, print(listing), finished())
            : undefined
const runs =
    (...records: unknown[]): Reply =>
    ({ method, path }) =>
        method === "POST" && path.endsWith("/cmd") ? lines(...records) : undefined

const commandsSent = () => sent.filter(isCommand)
const run = (overrides: Record<string, unknown> = {}, ctx: unknown = {}): Promise<any> =>
    runEphemeralCode(ctx as any, {
        userId: "user-1",
        language: "javascript",
        code: "console.log('ok')",
        dependencies: [],
        timeoutMs: 5_000,
        creditEventId: "event-1",
        ...overrides
    })

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    stubVercelEnv()
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe("running a command", () => {
    const send = () => runSandboxCommand("session-1", { command: "bash", args: [], timeoutMs: 1 })

    it("follows a command whose connection dropped instead of running it again", async () => {
        vercelReplies(
            runs(started, print("one\n")),
            ({ path }) =>
                path.endsWith("/logs") ? lines(print("one\n"), print("two\n")) : undefined,
            ({ path }) => (path.endsWith("/cmd-1") ? Response.json(finished(5)) : undefined)
        )

        await expect(send()).resolves.toMatchObject({ exitCode: 5, stdout: "one\ntwo\n" })
        expect(commandsSent()).toHaveLength(1)
    })

    it("still reports a finished command when its output can't be read back", async () => {
        vercelReplies(
            runs(started, print("one\n")),
            ({ path }) => (path.endsWith("/logs") ? new Response("", { status: 404 }) : undefined),
            ({ path }) => (path.endsWith("/cmd-1") ? Response.json(finished(0)) : undefined)
        )

        await expect(send()).resolves.toMatchObject({ exitCode: 0, outputUnavailable: true })
    })

    it.each([
        ["the server fails", () => new Response("", { status: 503 })],
        ["the connection drops before it's known to have started", () => lines()]
    ])("doesn't send a command again when %s", async (_case, reply) => {
        vercelReplies(reply)

        await expect(send()).rejects.toThrow()
        expect(sent).toHaveLength(1)
    })

    it("gives up on a sandbox that went silent past the command's time limit", async () => {
        const deadline = new AbortController()
        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal)
        vercelReplies(
            ({ signal }) =>
                new Promise((_resolve, reject) => {
                    signal?.addEventListener("abort", () => reject(signal.reason))
                    deadline.abort()
                })
        )

        await expect(send()).rejects.toThrow("stopped answering")
        expect(timeout.mock.calls[0][0]).toBeGreaterThan(1)
        expect(commandsSent()).toHaveLength(1)
    })

    it("reads output split at any byte", async () => {
        const bytes = new TextEncoder().encode(
            [started, print("漢字\n"), print("oops", "stderr"), finished()]
                .map((record) => `${JSON.stringify(record)}\n`)
                .join("")
        )
        const body = new ReadableStream({
            start: (controller) => {
                for (const byte of bytes) controller.enqueue(new Uint8Array([byte]))
                controller.close()
            }
        })
        vercelReplies(() => new Response(body))

        await expect(send()).resolves.toMatchObject({ stdout: "漢字\n", stderr: "oops" })
    })
})

describe("running code", () => {
    it("returns the result while the sandbox is still stopping", async () => {
        vercelReplies(creates, lists(), runs(started, print("ok"), finished()), ({ path }) =>
            path.endsWith("/stop") ? new Promise<Response>(() => {}) : undefined
        )

        await expect(run()).resolves.toMatchObject({ success: true, stdout: "ok" })
        expect(sent.at(-1)?.path).toBe("/v2/sandboxes/sessions/session-1/stop")
    })

    it.each([
        ["starts from a template", 200, ["/v2/sandboxes/template/fork"]],
        [
            "starts from scratch when the template is missing",
            404,
            ["/v2/sandboxes/template/fork", "/v3/sandboxes"]
        ]
    ])("%s", async (_case, status, requests) => {
        vercelReplies(
            ({ path }) =>
                path.endsWith("/fork")
                    ? Response.json(
                          { sandbox: { name: "fork" }, session: { id: "session-1" } },
                          { status }
                      )
                    : undefined,
            creates,
            stops,
            lists(),
            runs(started, print("ok"), finished())
        )

        const result = await run({ template: "template" })

        expect(result).toMatchObject({ success: true, stdout: "ok" })
        expect(sent.map(({ path }) => path).slice(0, requests.length)).toEqual(requests)
    })

    it("doesn't ask for a second sandbox when the first request may have worked", async () => {
        vercelReplies(() => new Response("", { status: 502 }))

        const result = await run({ template: "template" }, { runMutation: vi.fn(async () => null) })

        expect(result.success).toBe(false)
        expect(sent).toHaveLength(1)
    })

    it("doesn't run the code when a dependency fails to install", async () => {
        vercelReplies(creates, stops, runs(started, print("404", "stderr"), finished(1)))

        await expect(run({ dependencies: ["nope"] })).resolves.toMatchObject({
            success: false,
            phase: "dependency_install",
            stderr: "404"
        })
        expect(commandsSent()).toHaveLength(1)
    })

    it("doesn't count a library's slow first import against the code's time limit", async () => {
        const timeLimit = async (dependencies: string[]) => {
            vercelReplies(creates, stops, lists(), runs(started, finished()))
            await run({ language: "python", dependencies })
            return commandsSent().find(({ body }) => body.args.includes("run-code"))?.body.timeout
        }

        expect(await timeLimit([])).toBe(5_000)
        expect(await timeLimit(["scipy"])).toBeGreaterThan(5_000 + 17_000)
    })

    it("makes sure the sandbox was told to stop before a stopped turn ends", async () => {
        const turn = new AbortController()
        let stopped = false
        vercelReplies(
            creates,
            async ({ path }) => {
                if (!path.endsWith("/stop")) return undefined
                await new Promise((resolve) => setTimeout(resolve, 20))
                stopped = true
                return Response.json({})
            },
            ({ signal }) => {
                turn.abort(new Error("Stream stopped by user"))
                return Promise.reject(signal?.reason)
            }
        )

        await expect(run({ abortSignal: turn.signal })).resolves.toMatchObject({ success: false })
        expect(stopped).toBe(true)
    })

    it("gives back the flat charge when no sandbox could start", async () => {
        vercelReplies(() => new Response("", { status: 402 }))
        const runMutation = vi.fn(async () => undefined)

        await expect(run({}, { runMutation })).resolves.toMatchObject({ success: false })

        expect(runMutation).toHaveBeenCalledWith("settleToolUsageCosts", {
            settlements: [{ creditEventId: "event-1", settledMicrousd: 0 }]
        })
    })

    it("doesn't mistake an unreadable file listing for no files", async () => {
        vercelReplies(
            creates,
            stops,
            ({ body }) => (body?.args?.includes("list-artifacts") ? lines(started) : undefined),
            ({ path }) => (path.endsWith("/logs") ? new Response("", { status: 404 }) : undefined),
            ({ path }) => (path.endsWith("/cmd-1") ? Response.json(finished()) : undefined),
            runs(started, print("ok"), finished())
        )

        const result = await run()

        expect(result).toMatchObject({ success: true, stdout: "ok" })
        expect(result.artifactErrors).toHaveLength(1)
    })

    it("keeps the result when its files can't be exported", async () => {
        vercelReplies(
            creates,
            stops,
            lists("f/4/a.csv\0"),
            ({ body }) =>
                body?.args?.includes("inspect-artifacts") ? lines(started, finished(1)) : undefined,
            runs(started, print("ok"), finished())
        )

        await expect(run()).resolves.toMatchObject({
            success: true,
            stdout: "ok",
            artifacts: [],
            artifactErrors: [{ error: "Failed to inspect generated artifacts" }]
        })
    })

    it("splits code into arguments that rebuild it exactly", () => {
        const code = `"${"漢🙂\0".repeat(20_000)}"`
        const pieces = encodeCodeArguments(code)

        expect(Buffer.from(pieces.join(""), "base64").toString()).toBe(code)
        expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThan(128 * 1024)
    })
})

describe("exporting files", () => {
    const encode = (value: string) => Buffer.from(value).toString("base64")
    const exportFile = async (inspected: string, uploadExitCode = 0) => {
        vercelReplies(
            lists("f/4/table.csv\0"),
            ({ body }) =>
                body?.args?.includes("inspect-artifacts")
                    ? lines(started, print(inspected), finished())
                    : undefined,
            runs(started, finished(uploadExitCode))
        )
        return await exportSandboxArtifacts({} as any, {
            sessionId: "session-1",
            directory: "/out",
            userId: "user-1"
        })
    }
    const csv = `${encode("a,b\n")},${encode("a,b\n")},text\n`

    it("has the sandbox upload the file, and records whose it is", async () => {
        const { artifacts } = await exportFile(csv)

        expect(artifacts).toMatchObject([{ filename: "table.csv", mediaType: "text/csv", size: 4 }])
        expect(fileOwners.get(artifacts[0].key)).toBe("user-1")
        expect(commandsSent().at(-1)?.body.args.slice(-3)).toEqual([
            "/out/table.csv",
            "text/csv",
            "https://r2.test/upload"
        ])
        // Every request was a command. None read the file's contents back.
        expect(commandsSent()).toHaveLength(sent.length)
    })

    it("reports a file storage refused, for example because it changed", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        const { artifacts, artifactErrors } = await exportFile(csv, 22)

        expect(artifacts).toEqual([])
        expect(artifactErrors[0].error).toContain("changed")
    })

    it("won't upload a file that isn't what its name says", async () => {
        const { artifacts, artifactErrors } = await exportFile(
            `${encode("a\0b")},${encode("a\0b")},\n`
        )

        expect(artifacts).toEqual([])
        expect(artifactErrors[0].error).toContain("invalid file signature")
        expect(commandsSent()).toHaveLength(2)
    })
})

describe("choosing files to export", () => {
    it("takes regular files and explains the rest", () => {
        const { candidates, artifactErrors } = selectArtifactCandidates(
            [
                "d/4096/a",
                "f/2/a/b c\n.csv",
                "d/4096/1/2/3/4",
                "l/9/link",
                "p/0/pipe",
                "f/16000000/big"
            ]
                .map((entry) => `${entry}\0`)
                .join("")
        )

        expect(candidates).toEqual([{ path: "a/b c\n.csv", size: 2 }])
        expect(artifactErrors.map(({ filename }) => filename)).toEqual([
            "1/2/3/4",
            "link",
            "pipe",
            "big"
        ])
    })
})

describe("settling finished code executions", () => {
    const listed = (name: string, status: string) => ({
        name,
        status,
        memory: 2048,
        totalDurationMs: 3_700,
        totalActiveCpuDurationMs: 3_000,
        tags: { creditEvent: `event-${name}` }
    })
    const pages =
        (...all: unknown[][]): Reply =>
        ({ method, path, url }) => {
            if (method !== "GET" || path !== "/v2/sandboxes") return undefined
            const page = Number(url.searchParams.get("cursor") ?? 0)
            const next = page + 1 < all.length ? String(page + 1) : null
            return Response.json({ sandboxes: all[page], pagination: { count: 1, next } })
        }
    const deletes: Reply = ({ method }) => (method === "DELETE" ? Response.json({}) : undefined)
    const deleted = () =>
        sent.filter(({ method }) => method === "DELETE").map(({ path }) => path.split("/").at(-1))

    it("settles and deletes sandboxes that ended, and leaves running ones alone", async () => {
        vercelReplies(
            pages([listed("a", "stopped"), listed("b", "running")], [listed("c", "failed")]),
            deletes
        )
        const runMutation = vi.fn(async (_reference: unknown, _args: any) => undefined)

        await settleFinishedCodeExecutions({ runMutation } as any)

        expect(runMutation).toHaveBeenCalledTimes(1)
        const { settlements } = runMutation.mock.calls[0][1]
        expect(settlements.map((entry: any) => entry.creditEventId)).toEqual(["event-a", "event-c"])
        expect(settlements[0].settledMicrousd).toBeGreaterThan(0)
        expect(deleted()).toEqual(["a", "c"])
    })

    it("only looks at sandboxes its own deployment created", async () => {
        vercelReplies(creates, stops, lists(), runs(started, finished()), pages([]))
        await run()
        await settleFinishedCodeExecutions({ runMutation: vi.fn() } as any)

        const created = sent.find(({ path }) => path === "/v3/sandboxes")
        expect(created?.body.tags.settledBy).toBe("happy-otter-1")
        expect(sent.at(-1)?.url.searchParams.get("tags")).toBe("settledBy:happy-otter-1")
    })

    it("keeps every sandbox for the next run when settling fails", async () => {
        vercelReplies(pages([listed("a", "stopped")]), deletes)
        const runMutation = vi.fn(async () => {
            throw new Error("write conflict")
        })

        await expect(settleFinishedCodeExecutions({ runMutation } as any)).rejects.toThrow()

        expect(deleted()).toEqual([])
    })
})
