/**
 * SilkChat's client for Vercel Sandbox. It only uses `fetch`, so it runs in Convex's default runtime
 * and skips the seconds a Node action takes to start. https://vercel.com/docs/rest-api/sandboxes
 */

const API_BASE_URL = "https://api.vercel.com"
const MAX_RETRIES = 2
const RETRY_BASE_DELAY_MS = 400
const MAX_RETRY_AFTER_MS = 20_000
const MAX_OUTPUT_CHARS_PER_STREAM = 32_000
const OUTPUT_HEAD_SHARE = 0.25
const LIST_PAGE_SIZE = 50
const COMMAND_REPLY_GRACE_MS = 15_000

export type SandboxLanguage = "javascript" | "python"

export const SANDBOX_IMAGES: Record<SandboxLanguage, string> = {
    javascript: "vercel/sandbox/node:24",
    python: "vercel/sandbox/python:3.14"
}

type SandboxCommandResult = {
    exitCode: number
    durationMs?: number
    stdout: string
    stderr: string
    outputTruncated: boolean
    /** The command finished, but what it printed couldn't be read back. */
    outputUnavailable?: true
}

/** A sandbox and the session its commands go to. Waking it starts a new session. */
export type SandboxHandle = {
    name: string
    sessionId: string
    status: string
    createdAt: number
    tags?: Record<string, string>
}

export type SandboxNetworkPolicy =
    | "allow-all"
    | { allow: Record<string, Array<{ transform: Array<{ headers: Record<string, string> }> }>> }

export type SandboxSession = {
    memory: number
    requestedAt: number
    duration?: number
    activeCpuDurationMs?: number
    networkTransfer?: { ingress: number; egress: number }
}

type SandboxCommand = {
    command: string
    args: string[]
    cwd?: string
    env?: Record<string, string>
    timeoutMs: number
    maxOutputChars?: number
    signal?: AbortSignal
}

type ListedSandbox = {
    name: string
    status: string
    memory?: number
    totalDurationMs?: number
    totalActiveCpuDurationMs?: number
    totalIngressBytes?: number
    totalEgressBytes?: number
    tags?: Record<string, string>
}

type CommandRecord = { id: string; exitCode: number | null; durationMs?: number }
type StreamRecord = {
    command?: CommandRecord
    stream?: "stdout" | "stderr" | "error"
    data?: string | { code?: string; message?: string }
}

export class SandboxApiError extends Error {
    readonly status: number
    readonly code?: string

    constructor(status: number, detail?: string, code?: string) {
        super(`Status code ${status} is not ok${detail ? `: ${detail}` : ""}`)
        this.name = "SandboxApiError"
        this.status = status
        this.code = code
    }
}

/** The response stopped partway, which says nothing about the command itself. */
class DroppedStreamError extends Error {}

/** The sandbox went silent for longer than the command was allowed to take. */
class SilentSandboxError extends Error {}

export const isMissingSandboxError = (error: unknown) =>
    error instanceof SandboxApiError && error.status === 404

/** Vercel turned the request down, so nothing it asked for happened. */
export const isSandboxRefusal = (error: unknown) =>
    error instanceof SandboxApiError && error.status < 500

/** After a VM crash the session still reads as running, and commands return a 5xx or nothing. */
export const isSandboxUnresponsiveError = (error: unknown) =>
    error instanceof SilentSandboxError || (error instanceof SandboxApiError && error.status >= 500)

export const getVercelSandboxCredentials = () => {
    const teamId = process.env.VERCEL_TEAM_ID?.trim()
    const projectId = process.env.VERCEL_PROJECT_ID?.trim()
    const token = process.env.VERCEL_TOKEN?.trim()

    return teamId && projectId && token ? { teamId, projectId, token } : null
}

/**
 * Which deployment a sandbox belongs to. Deployments can share a Vercel project, and one must never
 * delete another's sandboxes before they're billed.
 */
export const getSandboxOwner = () => {
    const url = process.env.CONVEX_CLOUD_URL
    if (!url) throw new Error("CONVEX_CLOUD_URL is not set")
    return new URL(url).hostname.split(".")[0]
}

const requireCredentials = () => {
    const credentials = getVercelSandboxCredentials()
    if (!credentials) throw new Error("Vercel Sandbox is not configured")
    return credentials
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const toApiError = async (response: Response) => {
    const text = await response.text().catch(() => "")
    try {
        const error = JSON.parse(text)?.error
        return new SandboxApiError(response.status, error?.message, error?.code)
    } catch {
        return new SandboxApiError(response.status)
    }
}

const request = async (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    {
        query = {},
        body,
        signal,
        repeatable = true
    }: {
        query?: Record<string, string | undefined>
        body?: unknown
        signal?: AbortSignal
        /** Off for requests that must not happen twice, which a lost reply can't rule out. */
        repeatable?: boolean
    } = {}
): Promise<Response> => {
    const { teamId, token } = requireCredentials()
    const url = new URL(path, API_BASE_URL)
    url.searchParams.set("teamId", teamId)
    for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) url.searchParams.set(key, value)
    }

    for (let attempt = 0; ; attempt += 1) {
        signal?.throwIfAborted()
        let failure: unknown
        let delayMs = RETRY_BASE_DELAY_MS * 2 ** attempt
        try {
            const response = await fetch(url, {
                method,
                headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal
            })
            if (response.ok) return response

            failure = await toApiError(response)
            if (response.status !== 429 && response.status < 500) throw failure
            const retryAfterMs = Number(response.headers.get("retry-after")) * 1_000
            if (retryAfterMs > MAX_RETRY_AFTER_MS) throw failure
            if (retryAfterMs > 0) delayMs = retryAfterMs
        } catch (error) {
            if (signal?.aborted || error === failure) throw error
            failure = error
        }
        if (attempt >= MAX_RETRIES || (!repeatable && !isSandboxRefusal(failure))) throw failure
        await wait(delayMs)
    }
}

/** Keeps the start and end of a stream in bounded memory, however much is written to it. */
export const createOutputCollector = (maxChars = MAX_OUTPUT_CHARS_PER_STREAM) => {
    // Builds and test runs report what went wrong last, so most of the budget goes to the end.
    const headLimit = Math.floor(maxChars * OUTPUT_HEAD_SHARE)
    const tailLimit = maxChars - headLimit
    let head = ""
    let tail = ""
    let length = 0

    return {
        append: (text: string) => {
            length += text.length
            const headPart = text.slice(0, headLimit - head.length)
            head += headPart
            tail += text.slice(headPart.length)
            if (tail.length > tailLimit * 2) tail = tail.slice(-tailLimit)
        },
        finish: () => {
            const omitted = length - maxChars
            return omitted > 0
                ? {
                      value: `${head}\n[${omitted} characters truncated]\n${tail.slice(-tailLimit)}`,
                      truncated: true
                  }
                : { value: head + tail, truncated: false }
        }
    }
}

const readRecords = async function* (response: Response): AsyncGenerator<StreamRecord> {
    if (!response.body) throw new DroppedStreamError("The response had no body")
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffered = ""
    try {
        while (true) {
            const { done, value } = await reader.read().catch((error) => {
                throw new DroppedStreamError("The response was cut off", { cause: error })
            })
            buffered += done ? decoder.decode() : decoder.decode(value, { stream: true })
            const lines = buffered.split("\n")
            buffered = lines.pop() ?? ""
            for (const line of lines) if (line.trim()) yield JSON.parse(line)
            if (done) return
        }
    } finally {
        await reader.cancel().catch(() => undefined)
    }
}

/** Reads a command's stream until it finishes. Returns nothing if the stream ends before that. */
const collectCommand = async (
    records: AsyncIterable<StreamRecord>,
    maxOutputChars: number | undefined,
    onStarted?: (commandId: string) => void
) => {
    const stdout = createOutputCollector(maxOutputChars)
    const stderr = createOutputCollector(maxOutputChars)
    let finished: CommandRecord | undefined

    for await (const { command, stream, data } of records) {
        if (command) {
            onStarted?.(command.id)
            if (command.exitCode !== null) {
                finished = command
                break
            }
        } else if (stream === "error") {
            const message = typeof data === "object" ? data.message : data
            throw new Error(message || "The sandbox stopped while the command was running")
        } else if (typeof data === "string") {
            ;(stream === "stderr" ? stderr : stdout).append(data)
        }
    }

    const out = stdout.finish()
    const err = stderr.finish()
    return {
        finished,
        output: {
            stdout: out.value,
            stderr: err.value,
            outputTruncated: out.truncated || err.truncated
        }
    }
}

const toResult = (
    command: CommandRecord,
    output: Omit<SandboxCommandResult, "exitCode" | "durationMs">
): SandboxCommandResult => ({
    exitCode: command.exitCode ?? -1,
    durationMs: command.durationMs,
    ...output
})

const sendCommand = async (
    sessionId: string,
    { command, args, cwd, env, timeoutMs, maxOutputChars, signal }: SandboxCommand
): Promise<SandboxCommandResult> => {
    const commandsPath = `/v2/sandboxes/sessions/${sessionId}/cmd`
    const response = await request("POST", commandsPath, {
        body: {
            command,
            args,
            cwd,
            env: env ?? {},
            sudo: false,
            wait: true,
            logs: true,
            timeout: timeoutMs
        },
        signal,
        repeatable: false
    })

    let commandId: string | undefined
    try {
        const { finished, output } = await collectCommand(
            readRecords(response),
            maxOutputChars,
            (id) => {
                commandId = id
            }
        )
        if (finished) return toResult(finished, output)
    } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof DroppedStreamError)) throw error
    }
    if (!commandId) throw new DroppedStreamError("Lost the connection before the command started")

    const commandPath = `${commandsPath}/${commandId}`
    let output: Awaited<ReturnType<typeof collectCommand>>["output"] | undefined
    try {
        // The log replays from the start and stays open until the command ends.
        const logs = await request("GET", `${commandPath}/logs`, { signal })
        output = (await collectCommand(readRecords(logs), maxOutputChars)).output
    } catch {
        signal?.throwIfAborted()
    }
    const finished = await request("GET", commandPath, { query: { wait: "true" }, signal }).catch(
        (error) => {
            signal?.throwIfAborted()
            // A bare 410 here would read as a refusal, and the command would be sent again.
            throw new DroppedStreamError("Lost the connection while the command ran", {
                cause: error
            })
        }
    )
    return toResult(
        (await finished.json()).command,
        output ?? { stdout: "", stderr: "", outputTruncated: false, outputUnavailable: true }
    )
}

/**
 * Runs a command and waits for it. The command is only ever sent once: if the connection drops after
 * it started, this follows the same command to its end, because running it again could repeat
 * whatever it did.
 */
export const runSandboxCommand = async (
    sessionId: string,
    command: SandboxCommand
): Promise<SandboxCommandResult> => {
    // The sandbox enforces the time limit itself, so a crashed one goes silent instead of replying.
    const deadline = AbortSignal.timeout(command.timeoutMs + COMMAND_REPLY_GRACE_MS)
    const { signal } = command
    try {
        return await sendCommand(sessionId, {
            ...command,
            signal: signal ? AbortSignal.any([signal, deadline]) : deadline
        })
    } catch (error) {
        if (deadline.aborted && !signal?.aborted) {
            throw new SilentSandboxError("The sandbox stopped answering")
        }
        throw error
    }
}

const isAsleepError = (error: unknown) =>
    error instanceof SandboxApiError &&
    ((error.status === 410 && error.code !== "snapshot_not_found") ||
        (error.status === 422 &&
            (error.code === "sandbox_stopping" || error.code === "sandbox_snapshotting")))

/**
 * Runs a command on a sandbox that may have gone to sleep, waking it if so. Vercel refuses a command
 * sent to a sleeping sandbox, so the command still runs only once.
 */
export const runCommandAwake = async (sandbox: SandboxHandle, command: SandboxCommand) => {
    try {
        return await runSandboxCommand(sandbox.sessionId, command)
    } catch (error) {
        if (!isAsleepError(error)) throw error
        Object.assign(sandbox, await getSandbox(sandbox.name, { wake: true }))
        return await runSandboxCommand(sandbox.sessionId, command)
    }
}

const toHandle = async (response: Response): Promise<SandboxHandle> => {
    const { sandbox, session } = await response.json()
    return {
        name: sandbox.name,
        sessionId: session.id,
        status: session.status,
        createdAt: sandbox.createdAt,
        tags: sandbox.tags
    }
}

const toApiNetworkPolicy = (policy: SandboxNetworkPolicy) =>
    policy === "allow-all" ? { mode: policy } : policy

export const createSandbox = async ({
    timeoutMs,
    networkPolicy = "allow-all",
    drives,
    ...options
}: {
    name?: string
    image?: string
    timeoutMs: number
    persistent: boolean
    networkPolicy?: SandboxNetworkPolicy
    tags: Record<string, string>
    /** Drive names by the path each is mounted at. */
    drives?: Record<string, string>
    snapshotExpiration?: number
    keepLastSnapshots?: { count: number; expiration: number }
}): Promise<SandboxHandle> =>
    await toHandle(
        await request("POST", "/v3/sandboxes", {
            body: {
                ...options,
                projectId: requireCredentials().projectId,
                ports: [],
                resources: { vcpus: 1 },
                timeout: timeoutMs,
                networkPolicy: toApiNetworkPolicy(networkPolicy),
                mounts:
                    drives &&
                    Object.fromEntries(
                        Object.entries(drives).map(([path, drive]) => [
                            path,
                            { drive, mode: "read-write" }
                        ])
                    )
            },
            repeatable: false
        })
    )

/** Starts a new sandbox from another's last saved disk. The original stays asleep. */
export const forkSandbox = async (
    source: string,
    {
        timeoutMs,
        persistent,
        tags
    }: { timeoutMs: number; persistent: boolean; tags: Record<string, string> }
): Promise<SandboxHandle> =>
    await toHandle(
        await request("POST", `/v2/sandboxes/${encodeURIComponent(source)}/fork`, {
            query: { projectId: requireCredentials().projectId },
            body: { timeout: timeoutMs, persistent, tags },
            repeatable: false
        })
    )

/** Looks a sandbox up. It only wakes if asked, because waking starts the meter. */
export const getSandbox = async (
    name: string,
    { wake }: { wake: boolean }
): Promise<SandboxHandle> =>
    await toHandle(
        await request("GET", `/v2/sandboxes/${encodeURIComponent(name)}`, {
            query: { projectId: requireCredentials().projectId, resume: String(wake) }
        })
    )

export const updateSandboxTags = async (name: string, tags: Record<string, string>) => {
    await request("PATCH", `/v2/sandboxes/${encodeURIComponent(name)}`, {
        query: { projectId: requireCredentials().projectId },
        body: { tags }
    })
}

/** Applies a network policy to the running session, if there is one, and to every later one. */
export const updateSandboxNetworkPolicy = async (
    { name, sessionId, status }: SandboxHandle,
    networkPolicy: SandboxNetworkPolicy
) => {
    const policy = toApiNetworkPolicy(networkPolicy)
    if (status === "running" || status === "pending") {
        await request("POST", `/v2/sandboxes/sessions/${sessionId}/network-policy`, {
            body: policy
        })
    }
    await request("PATCH", `/v2/sandboxes/${encodeURIComponent(name)}`, {
        query: { projectId: requireCredentials().projectId },
        body: { networkPolicy: policy }
    })
}

/** Reads a file into one buffer of its listed size, and refuses one that has changed since. */
export const readSandboxFile = async (
    sessionId: string,
    path: string,
    size: number
): Promise<Uint8Array<ArrayBuffer>> => {
    const response = await request("POST", `/v2/sandboxes/sessions/${sessionId}/fs/read`, {
        body: { path }
    })
    const bytes = new Uint8Array(size)
    let offset = 0
    const reader = response.body?.getReader()
    while (reader) {
        const { done, value } = await reader.read()
        if (done) break
        if (offset + value.byteLength <= size) bytes.set(value, offset)
        offset += value.byteLength
        if (offset > size) {
            await reader.cancel().catch(() => undefined)
            break
        }
    }
    if (offset !== size) throw new Error("The file changed while it was being exported")
    return bytes
}

/** Waits for the sandbox to stop. A persistent one also saves a snapshot of its disk. */
export const stopSandboxSession = async (
    sessionId: string,
    signal?: AbortSignal
): Promise<{ snapshot?: { sizeBytes: number } }> => {
    const response = await request("POST", `/v2/sandboxes/sessions/${sessionId}/stop`, { signal })
    return await response.json()
}

const listAll = async function* <T>(
    path: string,
    field: string,
    query: Record<string, string>
): AsyncGenerator<T> {
    let cursor: string | undefined
    do {
        const response = await request("GET", path, {
            query: { project: requireCredentials().projectId, ...query, cursor }
        })
        const page = await response.json()
        yield* page[field] as T[]
        cursor = page.pagination.next ?? undefined
    } while (cursor)
}

/** Newest first. */
export const listSandboxSessions = (name: string) =>
    listAll<SandboxSession>("/v2/sandboxes/sessions", "sessions", { name, sortOrder: "desc" })

/** Oldest first. Vercel can only filter by one tag. */
export const listSandboxesByTag = (tag: string, value: string) =>
    listAll<ListedSandbox>("/v2/sandboxes", "sandboxes", {
        tags: `${tag}:${value}`,
        sortBy: "createdAt",
        sortOrder: "asc",
        limit: String(LIST_PAGE_SIZE)
    })

/** Deletes a sandbox along with any snapshots only it used. */
export const deleteSandbox = async (name: string) => {
    await request("DELETE", `/v2/sandboxes/${encodeURIComponent(name)}`, {
        query: { projectId: requireCredentials().projectId, deleteOrphanSnapshots: "true" }
    })
}

const drivePath = (name: string) => `/v2/sandboxes/drives/${encodeURIComponent(name)}`

/** A Drive's size is fixed, and asking for an existing one at another size is an error. */
export const createDriveIfMissing = async (name: string, maxSizeBytes: number) => {
    await request("POST", drivePath(name), {
        body: { projectId: requireCredentials().projectId, maxSizeBytes }
    })
}

export const deleteDrive = async (name: string) => {
    await request("DELETE", drivePath(name), {
        query: { projectId: requireCredentials().projectId }
    })
}
