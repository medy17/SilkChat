import path from "node:path"
import dotenv from "dotenv"
import { createRootEnvLocalGuard } from "./lib/root-env-local.ts"

dotenv.config({
    path: [
        path.resolve(process.cwd(), "envs", ".env.cloud-dev"),
        path.resolve(process.cwd(), "envs", ".env.local")
    ],
    override: false,
    quiet: true
})

const deployment = process.env.CLOUD_DEV_CONVEX_DEPLOYMENT

if (!deployment?.trim()) {
    console.error(
        [
            "Missing CLOUD_DEV_CONVEX_DEPLOYMENT.",
            "Create a cloud dev deployment, then set it in envs/.env.cloud-dev, for example:",
            'CLOUD_DEV_CONVEX_DEPLOYMENT="dev:your-cloud-dev-deployment"'
        ].join("\n")
    )
    process.exit(1)
}

const envLocalGuard = createRootEnvLocalGuard()

const restoreEnvLocal = (): void => {
    const outcome = envLocalGuard.restore()
    if (outcome === "restored") {
        console.log("[cloud:dev:push] Restored original .env.local after cloud dev push.")
    } else if (outcome === "removed") {
        console.log("[cloud:dev:push] Removed .env.local created by Convex CLI.")
    }
}

const child = Bun.spawn(
    ["bunx", "convex", "dev", "--once", "--codegen", "disable", "--typecheck", "disable"],
    {
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        env: {
            ...process.env,
            CONVEX_DEPLOYMENT: deployment.trim()
        }
    }
)

const forwardSignal = (signal: NodeJS.Signals): void => {
    if (child.exitCode === null) child.kill(signal)
}

process.on("SIGINT", () => forwardSignal("SIGINT"))
process.on("SIGTERM", () => forwardSignal("SIGTERM"))
process.on("exit", restoreEnvLocal)

try {
    process.exitCode = await child.exited
} catch (error) {
    console.error(error)
    process.exitCode = 1
} finally {
    restoreEnvLocal()
}
