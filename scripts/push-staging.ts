import path from "node:path"
import dotenv from "dotenv"
import { createRootEnvLocalGuard } from "./lib/root-env-local.ts"

dotenv.config({
    path: [path.resolve(process.cwd(), "envs", ".env.staging")],
    override: false,
    quiet: true
})

const deployment = process.env.STAGING_CONVEX_DEPLOYMENT

if (!deployment?.trim()) {
    console.error(
        [
            "Missing STAGING_CONVEX_DEPLOYMENT.",
            "Set it in envs/.env.staging, for example:",
            'STAGING_CONVEX_DEPLOYMENT="dev:knowing-falcon-519"'
        ].join("\n")
    )
    process.exit(1)
}

const convexEnv: Record<string, string | undefined> = {
    ...process.env,
    CONVEX_DEPLOYMENT: deployment.trim()
}

const envLocalGuard = createRootEnvLocalGuard()

const restoreEnvLocal = (): void => {
    const outcome = envLocalGuard.restore()
    if (outcome === "restored") {
        console.log("[staging:push] Restored original .env.local after staging push.")
    } else if (outcome === "removed") {
        console.log("[staging:push] Removed .env.local created by Convex CLI.")
    }
}

const child = Bun.spawn(
    ["bunx", "convex", "dev", "--once", "--codegen", "disable", "--typecheck", "disable"],
    {
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        env: convexEnv
    }
)

const forwardSignal = (signal: NodeJS.Signals): void => {
    if (child.exitCode === null) child.kill(signal)
}

process.on("SIGINT", () => forwardSignal("SIGINT"))
process.on("SIGTERM", () => forwardSignal("SIGTERM"))
process.on("exit", restoreEnvLocal)

let code: number
try {
    code = await child.exited
} catch (error) {
    console.error(error)
    process.exit(1)
} finally {
    restoreEnvLocal()
}

if (code !== 0) process.exit(code)

console.log("[staging:push] Syncing OpenRouter model metadata...")
const syncChild = Bun.spawn(
    [
        "bunx",
        "convex",
        "run",
        "model_provider_metadata_node:syncOpenRouterModelMetadata",
        "{}",
        "--codegen",
        "disable",
        "--typecheck",
        "disable"
    ],
    {
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        env: convexEnv
    }
)
process.exitCode = await syncChild.exited
