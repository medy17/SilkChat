import path from "node:path"
import { pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"
import dotenv from "dotenv"
import { createColors } from "picocolors"
import { LOCAL_IMAGE_OPTIMIZER_HEALTH_PATH } from "../src/lib/local-image-optimizer.ts"
import { addViteAllowedHost, getCloudDevTunnelConfig } from "./lib/cloud-dev-tunnel.ts"
import { type RootEnvLocalGuard, createRootEnvLocalGuard } from "./lib/root-env-local.ts"

export const CLOUD_DEV_FAL_R2_WORKER = "silkchat-fal-r2-ingest-cloud-dev"

export type DevHotkeyAction =
    | "syncBackend"
    | "restartFrontend"
    | "restartOptimizer"
    | "purgeOptimizerCache"
    | "restartTunnel"
    | "restartServices"
    | "quit"

export interface DevHotkey {
    readonly key: string
    readonly action: DevHotkeyAction
    readonly description: string
}

export const DEV_HOTKEYS: ReadonlyArray<DevHotkey> = [
    { key: "b", action: "syncBackend", description: "Sync Backend" },
    { key: "f", action: "restartFrontend", description: "Restart Frontend" },
    { key: "i", action: "restartOptimizer", description: "Restart Optimiser" },
    { key: "c", action: "purgeOptimizerCache", description: "Bust Optimiser Cache" },
    { key: "t", action: "restartTunnel", description: "Restart Tunnel" },
    { key: "r", action: "restartServices", description: "Restart All" },
    { key: "q", action: "quit", description: "Quit" }
]

export const getHotkeyAction = (input: string): DevHotkeyAction | null => {
    const key = input.toLowerCase()
    return DEV_HOTKEYS.find((hotkey) => hotkey.key === key)?.action ?? null
}

export const getHotkeyHelpLines = (columns = 80): string[] => {
    const availableColumns = Math.max(24, columns)
    const items = DEV_HOTKEYS.map(({ key, description }) => `[${key}] ${description}`)
    const lines: string[] = []

    for (const item of items) {
        const currentLine = lines.at(-1)
        if (!currentLine || currentLine.length + item.length + 3 > availableColumns) {
            lines.push(item)
        } else {
            lines[lines.length - 1] = `${currentLine}   ${item}`
        }
    }

    return lines
}

export interface WaitForHttpReadyOptions {
    timeoutMs?: number
    intervalMs?: number
    fetchImpl?: (url: string) => Promise<Pick<Response, "ok" | "status">>
}

export const waitForHttpReady = async (
    url: string,
    { timeoutMs = 10_000, intervalMs = 50, fetchImpl = fetch }: WaitForHttpReadyOptions = {}
): Promise<void> => {
    const deadline = performance.now() + timeoutMs
    let lastError: unknown

    while (performance.now() < deadline) {
        try {
            const response = await fetchImpl(url)
            if (response.ok) return
            lastError = new Error(`readiness endpoint returned ${response.status}`)
        } catch (error) {
            lastError = error
        }

        await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }

    throw new Error(
        `Timed out waiting for ${url}${lastError instanceof Error ? `: ${lastError.message}` : ""}`
    )
}

type LogLevel = "error" | "warn" | "debug" | null
type LogStream = "stdout" | "stderr"

const colourServiceTag = (service: string, level: LogLevel): string => {
    const colours = createColors(true)
    const colourService =
        (
            {
                frontend: colours.cyan,
                optimiser: colours.magenta,
                worker: colours.yellow,
                tunnel: colours.green,
                backend: colours.blue
            } as Record<string, (text: string) => string>
        )[service] ?? colours.white
    const colourLevel =
        level === "error"
            ? colours.red
            : level === "warn"
              ? colours.yellow
              : level === "debug"
                ? colours.gray
                : null

    return `[${colourService(service)}${level && colourLevel ? `:${colourLevel(level)}` : ""}]`
}

const classifyBackendLogLevel = (message: string): LogLevel => {
    const trimmed = stripVTControlCharacters(message).trimStart()
    if (!trimmed) return null
    if (
        /^(?:✖|×|✘)\s/.test(trimmed) ||
        /^(?:\[ERROR\]|(?:[A-Z][A-Za-z]*Error|Error):|Error\s|(?:ERROR|ERR)(?::|\s)|esbuild error:|Missing CLOUD_DEV_CONVEX_DEPLOYMENT\b|Bundling .+ resulted in \d+ esbuild errors\.|One of the bundling errors occurred\b|Hit an error\b|Schema validation failed\b)/.test(
            trimmed
        )
    ) {
        return "error"
    }
    if (
        /^(?:⚠\s|▲\s*\[WARNING\]|\[WARNING\]|Warning:|(?:WARNING|WARN)(?::|\s)|esbuild warning:)/.test(
            trimmed
        )
    ) {
        return "warn"
    }
    if (/^\[verbose\]\s/.test(trimmed)) {
        return "debug"
    }
    return null
}

export const formatServiceLogLine = (
    service: string,
    line: string,
    stream: LogStream = "stdout",
    colour = false
): string => {
    let message = line.replace(/\r$/, "")
    let level: LogLevel = stream === "stderr" ? "error" : null

    if (service === "tunnel") {
        const cloudflaredLine = message.match(/^\S+\s+(INF|WRN|ERR|DBG)\s+(.*)$/)
        if (cloudflaredLine) {
            const [, cloudflaredLevel, cloudflaredMessage] = cloudflaredLine
            message = cloudflaredMessage
            level =
                cloudflaredLevel === "ERR"
                    ? "error"
                    : cloudflaredLevel === "WRN"
                      ? "warn"
                      : cloudflaredLevel === "DBG"
                        ? "debug"
                        : null
        }
    }

    message = message
        .replace(/^\[local-image-optimizer\]\s*/, "")
        .replace(/^\[cloud:dev:push\]\s*/, "")

    if (service === "backend") {
        level = classifyBackendLogLevel(message)
    }

    const levelSuffix = level ? `:${level}` : ""
    const tag = `[${service}${levelSuffix}]`
    return `${colour ? colourServiceTag(service, level) : tag}${message ? ` ${message}` : ""}`
}

export const createLineCollector = (onLine: (line: string) => void) => {
    let pending = ""
    const decoder = new TextDecoder()

    return {
        push(chunk: string | Uint8Array): void {
            pending += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true })
            const lines = pending.split(/\r?\n/)
            pending = lines.pop() ?? ""
            for (const line of lines) {
                onLine(line)
            }
        },
        flush(): void {
            pending += decoder.decode()
            if (!pending) return
            onLine(pending)
            pending = ""
        }
    }
}

export interface StoppableChild {
    readonly exitCode: number | null
    readonly exited: Promise<number>
    kill(signal?: NodeJS.Signals | number): void
}

export const stopChild = async (child: StoppableChild, timeoutMs = 3000): Promise<void> => {
    if (child.exitCode !== null) return

    child.kill("SIGTERM")
    let timeout: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
        child.exited,
        new Promise<void>((resolve) => {
            timeout = setTimeout(() => {
                if (child.exitCode === null) child.kill("SIGKILL")
                resolve()
            }, timeoutMs)
        })
    ])
    clearTimeout(timeout)
}

const getRequiredEnv = (name: string): string => {
    const value = process.env[name]?.trim()
    if (!value) {
        throw new Error(`Missing ${name}. Add it to envs/.env.cloud-dev.`)
    }
    return value
}

const formatErrorMessage = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)

class TerminalDock {
    private output: NodeJS.WriteStream
    private interactive: boolean
    private renderedLineCount = 0

    constructor(output: NodeJS.WriteStream, interactive: boolean) {
        this.output = output
        this.interactive = interactive
    }

    clear(): void {
        if (!this.interactive || this.renderedLineCount === 0) return
        this.output.write(`\u001B[${this.renderedLineCount}A\r\u001B[0J`)
        this.renderedLineCount = 0
    }

    render(): void {
        if (!this.interactive) return
        const lines = getHotkeyHelpLines(this.output.columns ?? 80)
        this.output.write(`\u001B[2m${lines.join("\n")}\u001B[22m\n`)
        this.renderedLineCount = lines.length
    }

    log(message: string): void {
        this.clear()
        this.output.write(`${message}\n`)
        this.render()
    }

    refresh(): void {
        this.clear()
        this.render()
    }

    close(): void {
        this.clear()
        this.interactive = false
    }
}

type PipedChild = SilkChatBunSubprocess<"pipe", "pipe">

interface ServiceDefinition {
    command: string
    args: string[]
    env: Record<string, string | undefined>
}

export const runCloudDevApp = (): void => {
    dotenv.config({
        path: [
            path.resolve(process.cwd(), "envs", ".env.cloud-dev"),
            path.resolve(process.cwd(), "envs", ".env.local")
        ],
        override: false,
        quiet: true
    })

    const localImageOptimizerPort = process.env.LOCAL_IMAGE_OPTIMIZER_PORT || "43177"
    const viteCliPath = path.resolve(process.cwd(), "node_modules", "vite", "bin", "vite.js")
    const backendSyncPath = path.resolve(process.cwd(), "scripts", "push-cloud-dev.ts")
    const tunnelConfig = getCloudDevTunnelConfig(process.env)
    const childBaseEnv: Record<string, string | undefined> = Object.fromEntries(
        Object.entries(process.env).filter(
            ([name]) => name !== "CLOUDFLARE_TUNNEL_TOKEN" && name !== "TUNNEL_TOKEN"
        )
    )

    const viteEnv: Record<string, string | undefined> = {
        ...childBaseEnv,
        SILKCHAT_DEV_RUNNER: "1",
        VITE_CONVEX_URL: getRequiredEnv("CLOUD_DEV_CONVEX_URL"),
        VITE_CONVEX_API_URL: getRequiredEnv("CLOUD_DEV_CONVEX_API_URL"),
        VITE_CONVEX_SITE_URL: getRequiredEnv("CLOUD_DEV_CONVEX_SITE_URL"),
        VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED: "1",
        LOCAL_IMAGE_OPTIMIZER_PORT: localImageOptimizerPort,
        ...(tunnelConfig
            ? {
                  __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: addViteAllowedHost(
                      childBaseEnv,
                      tunnelConfig.hostname
                  )
              }
            : {})
    }

    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)
    const dock = new TerminalDock(process.stdout, interactive)
    const services = new Map<string, PipedChild>()
    const children = new Set<PipedChild>()
    let shuttingDown = false
    let backendSyncRunning = false
    let activeBackendEnvGuard: RootEnvLocalGuard | null = null

    const restoreBackendEnvLocal = (): void => {
        const guard = activeBackendEnvGuard
        if (!guard) return
        activeBackendEnvGuard = null
        try {
            const outcome = guard.restore()
            if (outcome === "restored") {
                dock.log("[runner] Restored original .env.local after backend sync.")
            } else if (outcome === "removed") {
                dock.log("[runner] Removed .env.local created by Convex CLI.")
            }
        } catch (error) {
            dock.log(`[runner:error] Failed to restore .env.local: ${formatErrorMessage(error)}`)
        }
    }

    const writeServiceLine = (service: string, stream: LogStream, line: string): void => {
        dock.log(formatServiceLogLine(service, line, stream, interactive))
    }

    const attachOutput = (child: PipedChild, service: string): void => {
        const streams: ReadonlyArray<LogStream> = ["stdout", "stderr"]
        for (const stream of streams) {
            const output = child[stream]
            if (!output || typeof output.getReader !== "function") continue
            const collector = createLineCollector((line) => writeServiceLine(service, stream, line))
            void (async () => {
                const reader = output.getReader()
                for (;;) {
                    const { value, done } = await reader.read()
                    if (done) break
                    collector.push(value)
                }
                collector.flush()
            })()
        }
    }

    const serviceDefinitions: Record<string, ServiceDefinition> = {
        worker: {
            command: "bunx",
            args: ["wrangler", "tail", CLOUD_DEV_FAL_R2_WORKER],
            env: childBaseEnv
        },
        optimiser: {
            command: "bun",
            args: ["scripts/local-image-optimizer.ts"],
            env: viteEnv
        },
        frontend: {
            command: "bun",
            args: [viteCliPath, "dev", "--port", "3000", ...process.argv.slice(2)],
            env: viteEnv
        },
        ...(tunnelConfig
            ? {
                  tunnel: {
                      command: "cloudflared",
                      args: ["tunnel", "--no-autoupdate", "run"],
                      env: {
                          ...childBaseEnv,
                          TUNNEL_TOKEN: tunnelConfig.token
                      }
                  }
              }
            : {})
    }

    const startService = (service: string): void => {
        if (shuttingDown || services.has(service)) return
        const definition = serviceDefinitions[service]
        if (!definition) {
            dock.log(
                `[runner] ${service === "tunnel" ? "Tunnel is not configured." : `Unknown service: ${service}`}`
            )
            return
        }

        let child: PipedChild
        try {
            child = Bun.spawn([definition.command, ...definition.args], {
                stdin: "ignore",
                stdout: "pipe",
                stderr: "pipe",
                env: definition.env,
                onExit(exitedChild, code, signalCode, error) {
                    children.delete(exitedChild)
                    if (services.get(service) !== exitedChild) return
                    services.delete(service)
                    if (shuttingDown) return
                    if (error) {
                        dock.log(`[runner:error] ${service} stopped: ${error.message}`)
                        return
                    }
                    const prefix = code === 0 && !signalCode ? "[runner]" : "[runner:error]"
                    dock.log(
                        `${prefix} ${service} stopped${signalCode ? ` (${signalCode})` : code === 0 ? "" : ` with code ${code ?? 1}`}.`
                    )
                }
            })
        } catch (error) {
            dock.log(`[runner:error] ${service} could not start: ${formatErrorMessage(error)}`)
            return
        }
        services.set(service, child)
        children.add(child)
        attachOutput(child, service)

        dock.log(`[runner] ${service} started.`)
    }

    const restartService = async (service: string): Promise<void> => {
        const child = services.get(service)
        if (child) {
            services.delete(service)
            dock.log(`[runner] Restarting ${service}.`)
            await stopChild(child)
        }
        startService(service)
    }

    const restartServices = async (): Promise<void> => {
        await Promise.all(Object.keys(serviceDefinitions).map((service) => restartService(service)))
    }

    const syncBackend = (): void => {
        if (backendSyncRunning) {
            dock.log("[runner] Backend sync is already running.")
            return
        }

        backendSyncRunning = true
        activeBackendEnvGuard = createRootEnvLocalGuard()
        let child: PipedChild
        try {
            child = Bun.spawn(["bun", "--no-orphans", backendSyncPath], {
                stdin: "ignore",
                stdout: "pipe",
                stderr: "pipe",
                env: process.env,
                onExit(exitedChild, code, _signalCode, error) {
                    children.delete(exitedChild)
                    backendSyncRunning = false
                    if (shuttingDown) return
                    restoreBackendEnvLocal()
                    if (error) {
                        dock.log(`[runner:error] Backend sync failed: ${error.message}`)
                        return
                    }
                    dock.log(
                        code === 0
                            ? "[runner] Backend sync complete."
                            : `[runner:error] Backend sync exited with code ${code ?? 1}.`
                    )
                }
            })
        } catch (error) {
            backendSyncRunning = false
            restoreBackendEnvLocal()
            dock.log(`[runner:error] Backend sync failed to start: ${formatErrorMessage(error)}`)
            return
        }
        children.add(child)
        attachOutput(child, "backend")
        dock.log("[runner] Syncing backend.")
    }

    const purgeOptimizerCache = async (): Promise<void> => {
        try {
            const response = await fetch(
                `http://127.0.0.1:${localImageOptimizerPort}/_silkchat/image/__cache`,
                { method: "DELETE" }
            )
            if (!response.ok) {
                throw new Error(`optimizer returned ${response.status}`)
            }
            const result = (await response.json()) as { removed?: unknown }
            const removed = typeof result.removed === "number" ? result.removed : 0
            dock.log(`[runner] Optimiser cache cleared (${removed} removed).`)
        } catch (error) {
            dock.log(`[runner:error] Optimiser cache purge failed: ${formatErrorMessage(error)}`)
        }
    }

    const shutdown = async (exitCode = 0): Promise<void> => {
        if (shuttingDown) return
        shuttingDown = true
        dock.close()
        if (interactive && process.stdin.isRaw) {
            process.stdin.setRawMode(false)
        }
        process.stdin.pause()

        await Promise.all([...children].map((child) => stopChild(child)))
        restoreBackendEnvLocal()
        process.exit(exitCode)
    }

    const actions: Record<DevHotkeyAction, () => void | Promise<void>> = {
        syncBackend,
        restartFrontend: () => restartService("frontend"),
        restartOptimizer: () => restartService("optimiser"),
        purgeOptimizerCache,
        restartTunnel: () => restartService("tunnel"),
        restartServices,
        quit: () => shutdown(0)
    }

    process.on("SIGINT", () => void shutdown(0))
    process.on("SIGTERM", () => void shutdown(0))

    for (const service of Object.keys(serviceDefinitions)) {
        if (service !== "frontend") startService(service)
    }

    void (async () => {
        const optimizerHealthUrl = `http://127.0.0.1:${localImageOptimizerPort}${LOCAL_IMAGE_OPTIMIZER_HEALTH_PATH}`
        try {
            await waitForHttpReady(optimizerHealthUrl)
            dock.log("[runner] optimiser ready.")
        } catch (error) {
            dock.log(`[runner:error] ${formatErrorMessage(error)}`)
        }
        startService("frontend")
    })()

    if (tunnelConfig) {
        dock.log(`[runner] Public URL: ${tunnelConfig.publicUrl}`)
    }

    if (interactive) {
        process.stdin.setRawMode(true)
        process.stdin.setEncoding("utf8")
        process.stdin.resume()
        process.stdin.on("data", (input: string) => {
            for (const key of input) {
                if (key === "\u0003") {
                    void shutdown(0)
                    continue
                }
                const action = getHotkeyAction(key)
                if (action) {
                    void actions[action]()
                }
            }
        })
        process.stdout.on("resize", () => dock.refresh())
        dock.refresh()
    } else {
        console.log("[runner] Hotkeys are available in an interactive terminal.")
    }
}

const entrypoint = process.argv[1]
if (entrypoint && pathToFileURL(path.resolve(entrypoint)).href === import.meta.url) {
    runCloudDevApp()
}
