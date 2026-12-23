import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import type { Doc } from "./_generated/dataModel"
import { type ActionCtx, action, internalAction } from "./_generated/server"
import { assertAccountNotDeletingForAction } from "./lib/account_deletion_gate"
import { getComputerKeyEnv, getComputerKeyRoutes } from "./lib/sandbox/computer_keys"
import {
    COMPUTER_ARTIFACT_ROOT,
    COMPUTER_IDLE_SLEEP_MS,
    COMPUTER_SESSION_TIMEOUT_MS,
    COMPUTER_WAIT_POLL_MS,
    COMPUTER_WAIT_TIMEOUT_MS,
    COMPUTER_WORKSPACE_PATH,
    MAX_COMPUTER_COMMAND_CHARS,
    buildComputerNetworkPolicy,
    describeComputerOverLimit,
    getComputerOverLimitStep,
    getComputerRetentionStep,
    hasPendingComputerKeyChange,
    isComputerBillingWindowDue,
    resolveComputerCommandTimeout,
    resolveComputerWorkingDirectory
} from "./lib/sandbox/computer_policy"
import { decryptKey } from "./lib/encryption"
import { getUserIdentity } from "./lib/identity"
import {
    calculateSandboxUsageMicrousd,
    collectSandboxSessionUsage,
    estimateComputerSessionReservationMicrousd,
    getComputerStorageLimits,
    sandboxSessionNeedsStop
} from "./lib/sandbox/billing"
import {
    type SandboxHandle,
    createDriveIfMissing,
    createSandbox,
    deleteDrive,
    deleteSandbox,
    getSandbox,
    getVercelSandboxCredentials,
    isMissingSandboxError,
    isSandboxRefusal,
    isSandboxUnresponsiveError,
    listSandboxSessions,
    runCommandAwake,
    runSandboxCommand,
    stopSandboxSession,
    updateSandboxNetworkPolicy
} from "./lib/sandbox/api"
import { CODE_EXECUTION_ARTIFACT_DIRECTORY_ENV } from "./lib/sandbox/artifacts"
import { exportSandboxArtifacts } from "./lib/sandbox/export"
import { settleFinishedCodeExecutions } from "./lib/sandbox/runner"
import { refreshMathTemplate } from "./lib/sandbox/math_kit_template"
import { getConfiguredHostedUsageLimits } from "./lib/usage_metering"

type ComputerRecord = Doc<"computers">

const SESSION_RESERVATION_MINUTES = COMPUTER_SESSION_TIMEOUT_MS / 60_000
const DRIVE_MEASURE_TIMEOUT_MS = 15_000
const ARTIFACT_DIRECTORY_TIMEOUT_MS = 15_000

const getErrorMessage = (error: unknown, fallback = "Computer operation failed") =>
    error instanceof Error ? error.message : fallback

/** Null when the sandbox no longer exists. */
const findComputerSandbox = async (record: ComputerRecord, options: { wake: boolean }) => {
    try {
        return await getSandbox(record.sandboxName, options)
    } catch (error) {
        if (isMissingSandboxError(error)) return null
        throw error
    }
}

const loadKeyRoutes = async (ctx: ActionCtx, userId: string) => {
    const keys: Doc<"computerKeys">[] = await ctx.runQuery(
        internal.computer_keys.listEnabledComputerKeys,
        { userId }
    )
    const routes = await Promise.all(
        keys.map(async (key) => getComputerKeyRoutes(key, await decryptKey(key.valueEncrypted)))
    )
    return routes.flat()
}

const createComputerSandbox = async (ctx: ActionCtx, record: ComputerRecord) => {
    // A Drive that predates plan limits has no recorded size, and it always exists already.
    if (record.driveMaxBytes !== undefined) {
        await createDriveIfMissing(record.driveName, record.driveMaxBytes)
    }
    return await createSandbox({
        name: record.sandboxName,
        timeoutMs: COMPUTER_SESSION_TIMEOUT_MS,
        persistent: true,
        // SilkChat owns the retention rules. A Vercel expiry would silently empty the computer.
        snapshotExpiration: 0,
        keepLastSnapshots: { count: 1, expiration: 0 },
        networkPolicy: buildComputerNetworkPolicy(await loadKeyRoutes(ctx, record.userId)),
        drives: { [COMPUTER_WORKSPACE_PATH]: record.driveName },
        tags: { app: "silkchat", feature: "computer", record: record._id }
    })
}

const openComputerBilling = async (ctx: ActionCtx, record: ComputerRecord) => {
    if (record.billingMessageKey) return
    const billingMessageKey = `computer:${record._id}:${crypto.randomUUID()}`
    const reservedMicrousd = estimateComputerSessionReservationMicrousd({
        sessionMinutes: SESSION_RESERVATION_MINUTES,
        vcpus: 1
    })
    const reservation = await ctx.runMutation(internal.credits.reserveCreditForMessage, {
        userId: record.userId,
        messageId: billingMessageKey,
        messageKey: billingMessageKey,
        providerSource: "internal",
        feature: "tool",
        counted: true,
        reservedMicrousd,
        pricingSource: "sandbox_estimate"
    })
    if (!reservation.allowed) {
        throw new Error(
            reservation.reason === "usage"
                ? "Using Silky's computer would exceed your current usage limit"
                : "Computer usage could not be reserved"
        )
    }
    await ctx.runMutation(internal.computers.setComputerBilling, {
        computerId: record._id,
        billingMessageKey,
        billingStartedAt: Date.now(),
        reservedMicrousd
    })
}

/** Settles the open billing window to measured use, or to the reservation if that's unknown. */
const settleComputerBilling = async (
    ctx: ActionCtx,
    record: ComputerRecord,
    sandbox: SandboxHandle | null
) => {
    if (!record.billingMessageKey) return
    if (!sandbox) {
        // Nothing exists to meter, which is how a failed setup ends. Don't charge for it.
        await ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
            userId: record.userId,
            messageKey: record.billingMessageKey
        })
        await ctx.runMutation(internal.computers.clearComputerBilling, { computerId: record._id })
        return
    }
    let settledMicrousd = record.reservedMicrousd
    try {
        settledMicrousd = calculateSandboxUsageMicrousd(
            await collectSandboxSessionUsage(
                listSandboxSessions(sandbox.name),
                record.billingStartedAt ?? 0
            )
        )
    } catch (error) {
        console.error("Failed to meter computer session", error)
    }
    await ctx.runMutation(internal.credits.commitReservedCreditForMessage, {
        userId: record.userId,
        messageKey: record.billingMessageKey,
        messageId: record.billingMessageKey,
        settledMicrousd,
        pricingSource: "sandbox_reported"
    })
    await ctx.runMutation(internal.computers.clearComputerBilling, { computerId: record._id })
}

/** Reads the Drive's used size. Only call this on a running session, as a command wakes it. */
const measureComputerDrive = async (sandbox: SandboxHandle) => {
    try {
        const { stdout } = await runSandboxCommand(sandbox.sessionId, {
            command: "df",
            args: ["-B1", "--output=used", COMPUTER_WORKSPACE_PATH],
            timeoutMs: DRIVE_MEASURE_TIMEOUT_MS
        })
        // Not Number(), which would read missing output as an empty Drive.
        const used = Number.parseInt(stdout.trim().split("\n").pop() ?? "", 10)
        return Number.isFinite(used) ? used : undefined
    } catch (error) {
        console.error("Failed to measure computer storage", error)
        return undefined
    }
}

const stopComputerSession = async (ctx: ActionCtx, record: ComputerRecord) => {
    const sandbox = await findComputerSandbox(record, { wake: false })
    if (sandbox && sandboxSessionNeedsStop(sandbox.status)) {
        const driveUsedBytes =
            sandbox.status === "running" ? await measureComputerDrive(sandbox) : undefined
        const { snapshot } = await stopSandboxSession(sandbox.sessionId)
        await ctx.runMutation(internal.computers.recordComputerStorage, {
            computerId: record._id,
            driveUsedBytes,
            snapshotBytes: snapshot?.sizeBytes
        })
    }
    await settleComputerBilling(ctx, record, sandbox)
}

const ignoreMissing = (error: unknown) => {
    if (!isMissingSandboxError(error)) throw error
}

const deleteComputerSandbox = (record: ComputerRecord) =>
    deleteSandbox(record.sandboxName).catch(ignoreMissing)

/** With `lastUsedAt`, leaves the computer alone if it has been used or replaced since. */
const purgeComputer = async (ctx: ActionCtx, userId: string, lastUsedAt?: number) => {
    const record = await ctx.runMutation(internal.computers.claimComputerDeletion, {
        userId,
        lastUsedAt
    })
    if (!record) return
    await stopComputerSession(ctx, record)
    await deleteComputerSandbox(record)
    await deleteDrive(record.driveName).catch(ignoreMissing)
    await ctx.runMutation(internal.computers.removeComputerRecord, { computerId: record._id })
}

const scheduleIdleSleep = (ctx: ActionCtx, record: ComputerRecord, activityLeaseId: string) =>
    ctx.scheduler.runAfter(COMPUTER_IDLE_SLEEP_MS, internal.computer_actions.suspendIdleComputer, {
        computerId: record._id,
        activityLeaseId
    })

const UNAVAILABLE_MESSAGES = {
    missing: "Your computer isn't set up yet. Call request_computer once to set it up.",
    busy: "Your computer is busy right now. Retry shortly.",
    stopping: "Your computer is going to sleep. Retry shortly.",
    preparing: "Your computer is still starting up. Retry shortly.",
    draining: "Your computer is finishing a session rollover. Retry shortly.",
    capacity: "Too many commands are running on your computer at once. Retry shortly.",
    unavailable: "Your computer isn't available right now. Retry shortly."
}
const WAITABLE_REASONS = new Set<keyof typeof UNAVAILABLE_MESSAGES>([
    "stopping",
    "preparing",
    "draining",
    "capacity"
])
const KEY_CHANGE_FAILED_MESSAGE =
    "The user's keys changed and your computer couldn't pick that up, so nothing ran. Retry shortly."
const SETUP_ABANDONED_MESSAGE = "Setup didn't finish. Ask Silky to try again."
const LOST_COMMAND_MESSAGE =
    "Lost contact with your computer while that command ran, so it may or may not have finished. Check what it did before running it again."

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends the sandbox any key change it hasn't received. A sleeping sandbox gets it on waking. */
const applyPendingKeyChange = async (
    ctx: ActionCtx,
    record: ComputerRecord,
    sandbox: SandboxHandle
) => {
    // The record may be seconds old by now, and the keys may have changed since.
    const current = await ctx.runQuery(internal.computers.getComputerForUser, {
        userId: record.userId
    })
    let pending = current !== null && hasPendingComputerKeyChange(current)
    try {
        while (pending) {
            const appliedAt = Date.now()
            await updateSandboxNetworkPolicy(
                sandbox,
                buildComputerNetworkPolicy(await loadKeyRoutes(ctx, record.userId))
            )
            pending = await ctx.runMutation(internal.computers.markComputerKeysApplied, {
                computerId: record._id,
                appliedAt
            })
        }
    } catch (error) {
        console.error("Failed to apply computer key change", error)
        throw new Error(KEY_CHANGE_FAILED_MESSAGE)
    }
}

const acquireComputerExecution = async (ctx: ActionCtx, userId: string, executionId: string) => {
    const deadline = Date.now() + COMPUTER_WAIT_TIMEOUT_MS
    while (true) {
        const begun = await ctx.runMutation(internal.computers.beginComputerExecution, {
            userId,
            executionId
        })
        if (begun.ok) return begun
        if (!WAITABLE_REASONS.has(begun.reason) || Date.now() >= deadline) {
            throw new Error(UNAVAILABLE_MESSAGES[begun.reason])
        }
        await sleep(COMPUTER_WAIT_POLL_MS)
    }
}

const recoverUnresponsiveJoinedSandbox = async (
    ctx: ActionCtx,
    record: ComputerRecord,
    executionId: string,
    sandbox: SandboxHandle,
    prepare: (sandbox: SandboxHandle) => Promise<void>
): Promise<{ stuck: false; sandbox: SandboxHandle } | { stuck: true; error: unknown }> => {
    const deadline = Date.now() + COMPUTER_WAIT_TIMEOUT_MS
    while (true) {
        const claim = await ctx.runMutation(internal.computers.claimComputerRecovery, {
            computerId: record._id,
            executionId
        })
        if (claim.status === "aborted") {
            throw new Error(UNAVAILABLE_MESSAGES.unavailable)
        }
        if (claim.status === "stuck") {
            return { stuck: true, error: new Error(UNAVAILABLE_MESSAGES.unavailable) }
        }
        if (claim.status === "wait") {
            if (Date.now() >= deadline) {
                throw new Error(UNAVAILABLE_MESSAGES.unavailable)
            }
            await sleep(COMPUTER_WAIT_POLL_MS)
            continue
        }
        // Anyone else finds the VM already restarted by the command that claimed the recovery.
        const isLeader = claim.status === "recover"
        if (isLeader) await stopSandboxSession(sandbox.sessionId)
        const restarted = await findComputerSandbox(record, { wake: true })
        if (!restarted) throw new Error(UNAVAILABLE_MESSAGES.unavailable)
        try {
            await prepare(restarted)
        } catch (retryError) {
            if (isSandboxUnresponsiveError(retryError)) return { stuck: true, error: retryError }
            throw retryError
        }
        if (isLeader) {
            const marked = await ctx.runMutation(internal.computers.markComputerSessionPrepared, {
                computerId: record._id,
                executionId,
                recovered: true
            })
            if (marked === false) throw new Error(UNAVAILABLE_MESSAGES.unavailable)
        }
        return { stuck: false, sandbox: restarted }
    }
}

/**
 * Runs work on the computer: claims an execution slot (allowing bounded concurrent commands on a
 * ready session), coordinates one-leader wake/rebuild/billing rollover, and hands back to the idle
 * timer once the last active command finishes.
 *
 * Only `prepare` is retried after an unresponsive VM. `run` acts on the user's real accounts, so
 * it runs at most once, even if the VM stops answering part way through.
 */
const withComputerSession = async <T>(
    ctx: ActionCtx,
    userId: string,
    prepare: (sandbox: SandboxHandle) => Promise<void>,
    run: (sandbox: SandboxHandle) => Promise<T>
): Promise<T> => {
    const executionId = crypto.randomUUID()
    const begun = await acquireComputerExecution(ctx, userId, executionId)

    let record = begun.record
    const mode = begun.mode
    let sessionReady = mode === "join"
    let stuck = false
    try {
        if (record.scheduledIdleStopId) {
            await ctx.scheduler.cancel(record.scheduledIdleStopId).catch(() => undefined)
        }

        let sandbox: SandboxHandle
        if (mode === "prepare") {
            // Closing the window here re-checks credit, and gives the next command a full session.
            if (isComputerBillingWindowDue(record)) {
                await stopComputerSession(ctx, record)
                record = { ...record, billingMessageKey: undefined }
            }
            await openComputerBilling(ctx, record)

            // An archived one can exist too, if the reply to an earlier rebuild was lost.
            sandbox =
                (await findComputerSandbox(record, { wake: true })) ??
                (await createComputerSandbox(ctx, record))
            if (record.status === "archived") {
                await ctx.runMutation(internal.computers.markComputerRebuilt, {
                    computerId: record._id
                })
            }
            sessionReady = true

            let recovered = false
            try {
                await prepare(sandbox)
            } catch (error) {
                if (!isSandboxUnresponsiveError(error)) throw error
                await stopSandboxSession(sandbox.sessionId)
                const restarted = await findComputerSandbox(record, { wake: true })
                if (!restarted) throw error
                sandbox = restarted
                try {
                    await prepare(sandbox)
                    recovered = true
                } catch (retryError) {
                    stuck = isSandboxUnresponsiveError(retryError)
                    throw retryError
                }
            }

            // Stop here rather than run a command with a key the user may have just turned off.
            await applyPendingKeyChange(ctx, record, sandbox)

            const prepared = await ctx.runMutation(internal.computers.markComputerSessionPrepared, {
                computerId: record._id,
                executionId,
                ...(recovered ? { recovered: true } : {})
            })
            if (prepared === false) {
                throw new Error(UNAVAILABLE_MESSAGES.unavailable)
            }
        } else {
            const existing = await findComputerSandbox(record, { wake: true })
            if (!existing) throw new Error(UNAVAILABLE_MESSAGES.unavailable)
            sandbox = existing
            try {
                await prepare(sandbox)
            } catch (error) {
                if (!isSandboxUnresponsiveError(error)) throw error
                const recovered = await recoverUnresponsiveJoinedSandbox(
                    ctx,
                    record,
                    executionId,
                    sandbox,
                    prepare
                )
                if (recovered.stuck) {
                    stuck = true
                    throw recovered.error
                }
                sandbox = recovered.sandbox
            }

            // Stop here rather than run a command with a key the user may have just turned off.
            await applyPendingKeyChange(ctx, record, sandbox)
        }

        return await run(sandbox)
    } finally {
        await ctx.runMutation(internal.computers.finishComputerExecution, {
            computerId: record._id,
            executionId,
            sessionReady,
            stuck
        })
    }
}

export const confirmComputerRequest = action({
    args: {
        threadId: v.id("threads"),
        messageId: v.string(),
        toolCallId: v.string(),
        cardId: v.string()
    },
    handler: async (ctx, args) => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) throw new ConvexError("Unauthorized")
        await assertAccountNotDeletingForAction(ctx, user.id)
        if (!getVercelSandboxCredentials()) {
            throw new ConvexError("Vercel Sandbox is not configured")
        }

        const id = crypto.randomUUID()
        const claimed = await ctx.runMutation(internal.computers.claimComputerRequest, {
            ...args,
            userId: user.id,
            authUserId: user.authId,
            sandboxName: `silkchat-computer-${id}`,
            driveName: `silkchat-computer-${id}`
        })
        if (!claimed.ok) throw new ConvexError(claimed.error)

        const record = claimed.record
        try {
            await openComputerBilling(ctx, record)
            await createComputerSandbox(ctx, record)
            const activityLeaseId = crypto.randomUUID()
            await ctx.runMutation(internal.computers.markComputerReady, {
                computerId: record._id,
                activityLeaseId,
                scheduledIdleStopId: await scheduleIdleSleep(ctx, record, activityLeaseId)
            })
            await ctx.runMutation(internal.computers.finishComputerRequest, {
                ...args,
                status: "ready"
            })
        } catch (error) {
            const message = getErrorMessage(error)
            await purgeComputer(ctx, user.id).catch((cleanupError) =>
                console.error("Failed to clean up computer setup", cleanupError)
            )
            await ctx.runMutation(internal.computers.finishComputerRequest, {
                ...args,
                status: "failed",
                error: message
            })
            throw new ConvexError(message)
        }
    }
})

export const executeOnComputer = internalAction({
    args: {
        userId: v.string(),
        command: v.string(),
        cwd: v.optional(v.string()),
        timeoutMs: v.optional(v.number())
    },
    handler: async (ctx, { userId, command, cwd, timeoutMs }): Promise<Record<string, unknown>> => {
        const workingDirectory = resolveComputerWorkingDirectory(cwd)
        if (!workingDirectory) {
            return {
                success: false,
                phase: "computer",
                error: `cwd must be inside ${COMPUTER_WORKSPACE_PATH}`
            }
        }
        if (!command.trim() || command.length > MAX_COMPUTER_COMMAND_CHARS) {
            return { success: false, phase: "computer", error: "Command is empty or too long" }
        }

        const artifactDirectory = `${COMPUTER_ARTIFACT_ROOT}/${crypto.randomUUID()}`
        try {
            const [keys, overLimit]: [
                Doc<"computerKeys">[],
                { usedBytes: number; limitBytes: number; deletesAt: number } | null
            ] = await Promise.all([
                ctx.runQuery(internal.computer_keys.listEnabledComputerKeys, { userId }),
                ctx.runQuery(internal.computers.getComputerOverLimitNotice, { userId })
            ])
            return await withComputerSession(
                ctx,
                userId,
                async (sandbox) => {
                    // Also how a crashed VM is noticed while restarting it is still safe.
                    const { exitCode, stderr } = await runCommandAwake(sandbox, {
                        command: "mkdir",
                        args: ["-p", artifactDirectory],
                        timeoutMs: ARTIFACT_DIRECTORY_TIMEOUT_MS
                    })
                    if (exitCode !== 0) throw new Error(stderr.trim() || "Failed to get ready")
                },
                async (sandbox) => {
                    let needsCleanup = true
                    try {
                        const result = await runSandboxCommand(sandbox.sessionId, {
                            command: "bash",
                            args: ["-lc", command],
                            cwd: workingDirectory,
                            env: {
                                [CODE_EXECUTION_ARTIFACT_DIRECTORY_ENV]: artifactDirectory,
                                ...getComputerKeyEnv(keys)
                            },
                            timeoutMs: resolveComputerCommandTimeout(timeoutMs)
                        })
                        const exported = await exportSandboxArtifacts(ctx, {
                            sessionId: sandbox.sessionId,
                            directory: artifactDirectory,
                            userId
                        })
                        needsCleanup =
                            exported.artifacts.length > 0 || exported.artifactErrors.length > 0
                        return {
                            success: result.exitCode === 0,
                            phase: "execution",
                            cwd: workingDirectory,
                            ...result,
                            ...exported,
                            ...(overLimit
                                ? { storageWarning: describeComputerOverLimit(overLimit) }
                                : {})
                        }
                    } catch (error) {
                        // Only a refusal proves the command never started.
                        if (isSandboxRefusal(error)) throw error
                        return { success: false, phase: "computer", error: LOST_COMMAND_MESSAGE }
                    } finally {
                        if (needsCleanup) {
                            await runSandboxCommand(sandbox.sessionId, {
                                command: "rm",
                                args: ["-rf", artifactDirectory],
                                timeoutMs: ARTIFACT_DIRECTORY_TIMEOUT_MS
                            }).catch(() => undefined)
                        }
                    }
                }
            )
        } catch (error) {
            return { success: false, phase: "computer", error: getErrorMessage(error) }
        }
    }
})

const runOperation = async (
    ctx: ActionCtx,
    operation: "sleep" | "restart" | "reset",
    work: (record: ComputerRecord) => Promise<void>
) => {
    const user = await getUserIdentity(ctx.auth, { allowAnons: false })
    if ("error" in user) throw new ConvexError("Unauthorized")
    await assertAccountNotDeletingForAction(ctx, user.id)
    const record = await ctx.runMutation(internal.computers.claimComputerOperation, {
        userId: user.id,
        operation
    })
    if (!record) throw new ConvexError("The computer can't do that right now")
    try {
        await work(record)
        await ctx.runMutation(internal.computers.markComputerStopped, { computerId: record._id })
    } catch (error) {
        await ctx.runMutation(internal.computers.releaseComputerOperation, {
            computerId: record._id
        })
        throw new ConvexError(getErrorMessage(error))
    }
}

export const sleepMyComputer = action({
    args: {},
    handler: async (ctx) => {
        await runOperation(ctx, "sleep", (record) => stopComputerSession(ctx, record))
    }
})

/** Stopping clears a stuck session. The next command boots fresh from the last snapshot. */
export const restartMyComputer = action({
    args: {},
    handler: async (ctx) => {
        await runOperation(ctx, "restart", (record) => stopComputerSession(ctx, record))
    }
})

/** Drops the computer but keeps the Drive. The next command rebuilds on the latest image. */
export const resetMyComputer = action({
    args: {},
    handler: async (ctx) => {
        await runOperation(ctx, "reset", async (record) => {
            await stopComputerSession(ctx, record)
            await deleteComputerSandbox(record)
            await ctx.runMutation(internal.computers.recordComputerStorage, {
                computerId: record._id,
                snapshotBytes: 0
            })
        })
    }
})

export const deleteMyComputer = action({
    args: {},
    handler: async (ctx) => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) throw new ConvexError("Unauthorized")
        try {
            await purgeComputer(ctx, user.id)
        } catch (error) {
            throw new ConvexError(getErrorMessage(error))
        }
    }
})

export const deleteComputerForUser = internalAction({
    args: { userId: v.string() },
    handler: async (ctx, { userId }) => {
        await purgeComputer(ctx, userId)
        await ctx.runMutation(internal.computer_keys.deleteComputerKeysForUser, { userId })
    }
})

/**
 * The Drive's size limit doesn't reach anything written outside the workspace, which lands in the
 * snapshot at a higher rate. Past the plan's limit, rebuild on the next command. Project files stay.
 */
const dropOversizedSnapshot = async (ctx: ActionCtx, record: ComputerRecord) => {
    const current = await ctx.runQuery(internal.computers.getComputerForUser, {
        userId: record.userId
    })
    const plan = await ctx.runQuery(internal.credits.getUserCreditPlanInternal, {
        userId: record.userId
    })
    const { snapshotMaxBytes } = getComputerStorageLimits(
        getConfiguredHostedUsageLimits(plan).monthlyMicrousd
    )
    if ((current?.snapshotBytes ?? 0) <= snapshotMaxBytes) return
    await deleteComputerSandbox(record)
    await ctx.runMutation(internal.computers.recordComputerStorage, {
        computerId: record._id,
        snapshotBytes: 0
    })
}

export const suspendIdleComputer = internalAction({
    args: { computerId: v.id("computers"), activityLeaseId: v.string() },
    handler: async (ctx, args) => {
        const record = await ctx.runMutation(internal.computers.claimComputerIdleStop, args)
        if (!record) return
        try {
            await stopComputerSession(ctx, record)
            await dropOversizedSnapshot(ctx, record)
        } catch (error) {
            console.error("Failed to put computer to sleep", error)
        }
        await ctx.runMutation(internal.computers.markComputerStopped, { computerId: record._id })
    }
})

export const applyComputerNetworkPolicy = internalAction({
    args: { userId: v.string() },
    handler: async (ctx, { userId }) => {
        const record = await ctx.runQuery(internal.computers.getComputerForUser, { userId })
        if (!record) return
        const sandbox = await findComputerSandbox(record, { wake: false })
        if (sandbox) await applyPendingKeyChange(ctx, record, sandbox)
    }
})

const sendDeletionNotice = async (
    ctx: ActionCtx,
    record: ComputerRecord,
    daysLeft: number,
    reason: "dormant" | "storage"
) => {
    await ctx.runAction(internal.computer_emails_node.sendDeletionNotice, {
        authUserId: record.authUserId,
        daysLeft,
        reason,
        idempotencyKey:
            reason === "storage"
                ? `computer-over-limit/${record._id}/${record.overLimitSince}/${daysLeft}`
                : `computer-deletion/${record._id}/${record.lastUsedAt}/${daysLeft}`
    })
}

const purgeOverLimitComputers = async (ctx: ActionCtx, now: number) => {
    const records: ComputerRecord[] = await ctx.runQuery(
        internal.computers.listComputersOverLimit,
        {}
    )
    for (const record of records) {
        const step = getComputerOverLimitStep({
            overLimitSince: record.overLimitSince as number,
            warningsSent: record.overLimitWarningsSent ?? 0,
            now
        })
        try {
            if (step.action === "warn") {
                await sendDeletionNotice(ctx, record, step.daysLeft, "storage")
                await ctx.runMutation(internal.computers.recordComputerOverLimitWarning, {
                    computerId: record._id
                })
            } else if (step.action === "delete") {
                // An awake computer may be cleaning up right now, and its reading is out of date.
                if (record.executionInProgress || record.sessionState === "running") continue
                await purgeComputer(ctx, record.userId, record.lastUsedAt)
            }
        } catch (error) {
            console.error("Computer over-limit step failed", {
                computerId: record._id,
                step: step.action,
                error
            })
        }
    }
}

export const runComputerRetention = internalAction({
    args: {},
    handler: async (ctx) => {
        const now = Date.now()
        const records = await ctx.runQuery(internal.computers.listComputersForRetention, { now })
        for (const record of records) {
            const step = getComputerRetentionStep({
                status: record.status,
                lastUsedAt: record.lastUsedAt,
                warningsSent: record.deletionWarningsSent ?? 0,
                now
            })
            try {
                if (step.action === "archive") {
                    const claimed = await ctx.runMutation(internal.computers.claimComputerArchive, {
                        computerId: record._id
                    })
                    if (!claimed) continue
                    await stopComputerSession(ctx, claimed)
                    await deleteComputerSandbox(claimed)
                    await ctx.runMutation(internal.computers.markComputerArchived, {
                        computerId: record._id
                    })
                } else if (step.action === "warn") {
                    await sendDeletionNotice(ctx, record, step.daysLeft, "dormant")
                    await ctx.runMutation(internal.computers.recordComputerDeletionWarning, {
                        computerId: record._id
                    })
                } else if (step.action === "delete") {
                    await purgeComputer(ctx, record.userId, record.lastUsedAt)
                }
            } catch (error) {
                console.error("Computer retention step failed", {
                    computerId: record._id,
                    step: step.action,
                    error
                })
            }
        }
        await purgeOverLimitComputers(ctx, now)
    }
})

const repairStuckComputers = async (ctx: ActionCtx) => {
    const { stale, abandoned } = await ctx.runQuery(
        internal.computers.listComputersNeedingReconcile,
        { now: Date.now() }
    )
    for (const record of stale) {
        try {
            await stopComputerSession(ctx, record)
            await ctx.runMutation(internal.computers.markComputerStopped, {
                computerId: record._id
            })
        } catch (error) {
            console.error("Failed to reconcile computer", { computerId: record._id, error })
        }
    }
    for (const record of abandoned) {
        await purgeComputer(ctx, record.userId).catch((error) =>
            console.error("Failed to clean up abandoned computer", {
                computerId: record._id,
                error
            })
        )
        if (record.setupCard) {
            await ctx.runMutation(internal.computers.finishComputerRequest, {
                ...record.setupCard,
                status: "failed",
                error: SETUP_ABANDONED_MESSAGE
            })
        }
    }
}

/**
 * Repairs stuck computers, settles finished code executions, and keeps Math Kit's template current.
 * One failing never stops the others.
 */
export const reconcileComputers = internalAction({
    args: {},
    handler: async (ctx) => {
        const results = await Promise.allSettled([
            repairStuckComputers(ctx),
            settleFinishedCodeExecutions(ctx),
            refreshMathTemplate()
        ])
        for (const result of results) {
            if (result.status === "rejected") {
                console.error("Sandbox reconcile step failed", result.reason)
            }
        }
    }
})
