import { existsSync } from "node:fs"
import path from "node:path"
import dotenv from "dotenv"

const envFile = path.resolve(process.cwd(), "envs", ".env.convex.prod")

if (!existsSync(envFile)) {
    console.error(
        [
            "Missing envs/.env.convex.prod.",
            "Create it with the production deployment selector, for example:",
            'CONVEX_DEPLOYMENT="prod:fearless-bobcat-351"'
        ].join("\n")
    )
    process.exit(1)
}

dotenv.config({ path: envFile, override: true, quiet: true })

const deployment = process.env.CONVEX_DEPLOYMENT
if (!deployment?.trim()) {
    console.error(`Missing CONVEX_DEPLOYMENT in ${envFile}.`)
    process.exit(1)
}

const run = async (args: string[]): Promise<void> => {
    const child = Bun.spawn(["bunx", ...args], {
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        env: {
            ...process.env,
            CONVEX_DEPLOYMENT: deployment.trim()
        }
    })
    const code = await child.exited
    if (code !== 0) {
        throw new Error(`bunx ${args.join(" ")} failed with exit code ${code}`)
    }
}

try {
    await run([
        "convex",
        "deploy",
        "--env-file",
        envFile,
        "--codegen",
        "disable",
        "--typecheck",
        "disable",
        ...process.argv.slice(2)
    ])

    console.log("[prod:push] Syncing OpenRouter model metadata...")
    await run([
        "convex",
        "run",
        "model_provider_metadata_node:syncOpenRouterModelMetadata",
        "{}",
        "--codegen",
        "disable",
        "--typecheck",
        "disable"
    ])
} catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
}
