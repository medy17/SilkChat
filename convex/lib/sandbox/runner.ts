import type { GenericActionCtx } from "convex/server"
import { internal } from "../../_generated/api"
import type { DataModel } from "../../_generated/dataModel"
import {
    SANDBOX_IMAGES,
    type SandboxLanguage,
    createSandbox,
    deleteSandbox,
    forkSandbox,
    getSandboxOwner,
    getVercelSandboxCredentials,
    isMissingSandboxError,
    isSandboxRefusal,
    listSandboxesByTag,
    runSandboxCommand,
    stopSandboxSession
} from "./api"
import {
    calculateSandboxUsageMicrousd,
    getFinishedSandboxUsage,
    sandboxSessionNeedsStop
} from "./billing"
import { CODE_EXECUTION_ARTIFACT_DIRECTORY_ENV } from "./artifacts"
import { exportSandboxArtifacts } from "./export"

const DEPENDENCY_INSTALL_TIMEOUT_MS = 90_000
const MAX_EXECUTION_TIMEOUT_MS = 30_000
// uv leaves compiling to the first import, which took up to 17 seconds for all of Math Kit's
// libraries. The model's time limit is for its own code, so that gets time on top.
const PYTHON_FIRST_IMPORT_ALLOWANCE_MS = 20_000
// Covers the longest install, run, and export.
const SANDBOX_SESSION_TIMEOUT_MS = 160_000
const SANDBOX_ARTIFACT_ROOT = "/vercel/sandbox/.silkchat/artifacts"
const STOP_REQUEST_TIMEOUT_MS = 300
const MAX_SETTLEMENTS_PER_RUN = 500
const DELETE_CONCURRENCY = 10
const SETTLEMENT_TAG = "settledBy"
// Linux caps a single argument at 128 KB. A multiple of three keeps each piece valid base64.
const CODE_ARGUMENT_BYTES = 90_000

/** Writes the code and starts it in one request. `exec` leaves the program as the timed process. */
const RUN_SCRIPT = 'mkdir -p "$1" && printf %s "${@:4}" | base64 -d > "$2" && exec "$3" "$2"'

export const encodeCodeArguments = (code: string) => {
    const bytes = new TextEncoder().encode(code)
    const pieces: string[] = []
    for (let start = 0; start < bytes.length; start += CODE_ARGUMENT_BYTES) {
        let binary = ""
        for (const byte of bytes.subarray(start, start + CODE_ARGUMENT_BYTES)) {
            binary += String.fromCharCode(byte)
        }
        pieces.push(btoa(binary))
    }
    return pieces
}

const getInstallCommand = (language: SandboxLanguage, dependencies: string[]) =>
    language === "javascript"
        ? {
              command: "npm",
              args: ["install", "--no-audit", "--no-fund", "--", ...dependencies]
          }
        : {
              command: "uv",
              args: ["pip", "install", "--system", "--no-progress", "--", ...dependencies]
          }

const getExecutionTimeout = (
    language: SandboxLanguage,
    dependencies: string[],
    requestedMs: number
) =>
    Math.min(MAX_EXECUTION_TIMEOUT_MS, Math.max(1_000, Math.round(requestedMs))) +
    (language === "python" && dependencies.length > 0 ? PYTHON_FIRST_IMPORT_ALLOWANCE_MS : 0)

/**
 * Vercel takes seconds to confirm a stop but only needs to receive the request, so this gives up on
 * the reply. If the request never lands, the sandbox stops at its session timeout.
 */
const requestSandboxStop = async (sessionId: string) => {
    const signal = AbortSignal.timeout(STOP_REQUEST_TIMEOUT_MS)
    try {
        await stopSandboxSession(sessionId, signal)
    } catch (error) {
        if (!signal.aborted) console.error("Failed to stop code execution sandbox", error)
    }
}

/** Adds how long the user waited, since `durationMs` only covers the command itself. */
export const withElapsedTime = async <T extends Record<string, unknown>>(run: Promise<T>) => {
    const startedAt = Date.now()
    const result = await run
    return { ...result, elapsedMs: Date.now() - startedAt }
}

/** Starts from a copy of the template if there is one, which saves installing what it holds. */
const startSandbox = async (
    template: string | undefined,
    { image, ...options }: Parameters<typeof createSandbox>[0]
) => {
    if (template) {
        try {
            return await forkSandbox(template, options)
        } catch (error) {
            if (!isSandboxRefusal(error)) throw error
            if (!isMissingSandboxError(error)) {
                console.error("Failed to start from a sandbox template", error)
            }
        }
    }
    return await createSandbox({ image, ...options })
}

/** Runs code in a throwaway sandbox. Stopping the turn stops the sandbox with it. */
export const runEphemeralCode = async (
    ctx: Pick<GenericActionCtx<DataModel>, "runAction" | "runMutation" | "runQuery">,
    {
        userId,
        language,
        code,
        dependencies,
        timeoutMs,
        template,
        creditEventId,
        abortSignal
    }: {
        userId: string
        language: SandboxLanguage
        code: string
        dependencies: string[]
        timeoutMs: number
        /** A sandbox with the dependencies already installed. */
        template?: string
        creditEventId?: string
        abortSignal?: AbortSignal
    }
) => {
    if (!getVercelSandboxCredentials()) {
        return {
            success: false,
            phase: "sandbox",
            language,
            error: "Vercel Sandbox is not configured"
        }
    }

    const executionId = crypto.randomUUID()
    const artifactDirectory = `${SANDBOX_ARTIFACT_ROOT}/${executionId}`
    let sessionId: string | undefined

    try {
        abortSignal?.throwIfAborted()
        // Not cancellable: giving up on this request could leave a sandbox nobody stops.
        const sandbox = await startSandbox(template, {
            image: SANDBOX_IMAGES[language],
            timeoutMs: SANDBOX_SESSION_TIMEOUT_MS,
            persistent: false,
            tags: {
                app: "silkchat",
                feature: "code-execution",
                [SETTLEMENT_TAG]: getSandboxOwner(),
                ...(creditEventId ? { creditEvent: creditEventId } : {})
            }
        })
        sessionId = sandbox.sessionId

        if (dependencies.length > 0) {
            const install = await runSandboxCommand(sessionId, {
                ...getInstallCommand(language, dependencies),
                timeoutMs: DEPENDENCY_INSTALL_TIMEOUT_MS,
                signal: abortSignal
            })
            if (install.exitCode !== 0) {
                return {
                    success: false,
                    phase: "dependency_install",
                    language,
                    dependencies,
                    ...install
                }
            }
        }

        const result = await runSandboxCommand(sessionId, {
            command: "bash",
            args: [
                "-c",
                RUN_SCRIPT,
                "run-code",
                artifactDirectory,
                `main-${executionId}.${language === "javascript" ? "mjs" : "py"}`,
                language === "javascript" ? "node" : "python",
                ...encodeCodeArguments(code)
            ],
            env: { [CODE_EXECUTION_ARTIFACT_DIRECTORY_ENV]: artifactDirectory },
            timeoutMs: getExecutionTimeout(language, dependencies, timeoutMs),
            signal: abortSignal
        })

        return {
            success: result.exitCode === 0,
            phase: "execution",
            language,
            dependencies,
            networkAccess: "public-internet",
            ...result,
            ...(await exportSandboxArtifacts(ctx, {
                sessionId,
                directory: artifactDirectory,
                userId
            }))
        }
    } catch (error) {
        // No sandbox means nothing to measure later, so give back the flat charge now.
        if (!sessionId && creditEventId) {
            await ctx
                .runMutation(internal.credits.settleToolUsageCosts, {
                    settlements: [{ creditEventId, settledMicrousd: 0 }]
                })
                .catch((settleError) =>
                    console.error("Failed to refund code execution", settleError)
                )
        }
        return {
            success: false,
            phase: "sandbox",
            language,
            error: error instanceof Error ? error.message : "Sandbox execution failed"
        }
    } finally {
        if (sessionId) {
            const stopping = requestSandboxStop(sessionId)
            // The model shouldn't wait on cleanup, but a stopped turn can end before it's sent.
            if (abortSignal?.aborted) await stopping
        }
    }
}

/**
 * Settles every finished execution to its measured cost, then deletes its sandbox. Vercel's own list
 * is the queue: a sandbox stays on it until it's settled, so the next call picks up a failed one.
 */
export const settleFinishedCodeExecutions = async (
    ctx: Pick<GenericActionCtx<DataModel>, "runMutation">
) => {
    if (!getVercelSandboxCredentials()) return

    const finished: Array<{ name: string; creditEventId?: string; settledMicrousd: number }> = []
    for await (const sandbox of listSandboxesByTag(SETTLEMENT_TAG, getSandboxOwner())) {
        if (sandboxSessionNeedsStop(sandbox.status)) continue
        finished.push({
            name: sandbox.name,
            creditEventId: sandbox.tags?.creditEvent,
            settledMicrousd: calculateSandboxUsageMicrousd(getFinishedSandboxUsage(sandbox))
        })
        if (finished.length >= MAX_SETTLEMENTS_PER_RUN) break
    }
    if (finished.length === 0) return

    await ctx.runMutation(internal.credits.settleToolUsageCosts, {
        settlements: finished.flatMap(({ creditEventId, settledMicrousd }) =>
            creditEventId ? [{ creditEventId, settledMicrousd }] : []
        )
    })

    for (let start = 0; start < finished.length; start += DELETE_CONCURRENCY) {
        await Promise.all(
            finished.slice(start, start + DELETE_CONCURRENCY).map(async ({ name }) => {
                try {
                    await deleteSandbox(name)
                } catch (error) {
                    if (isMissingSandboxError(error)) return
                    console.error("Failed to delete code execution sandbox", error)
                }
            })
        )
    }
}
