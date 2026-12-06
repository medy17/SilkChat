import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import dotenv from "dotenv"

type ConvexEnvTarget = "prod" | "staging" | "cloud-dev"

const targetArg = process.argv[2]
const envFile = path.resolve(process.cwd(), "envs", ".env.convex")
const targetEnvFileByTarget: Record<ConvexEnvTarget, string> = {
    prod: path.resolve(process.cwd(), "envs", ".env.convex.production"),
    staging: path.resolve(process.cwd(), "envs", ".env.convex.staging"),
    "cloud-dev": path.resolve(process.cwd(), "envs", ".env.convex.cloud-dev")
}
const prodDeployFile = path.resolve(process.cwd(), "envs", ".env.convex.prod")
const cloudDevFile = path.resolve(process.cwd(), "envs", ".env.cloud-dev")
const stagingFile = path.resolve(process.cwd(), "envs", ".env.staging")

dotenv.config({
    path: [cloudDevFile, stagingFile],
    override: false,
    quiet: true
})

const isConvexEnvTarget = (value: string | undefined): value is ConvexEnvTarget =>
    value === "prod" || value === "staging" || value === "cloud-dev"

const readDeploymentFromFile = (filePath: string): string | undefined => {
    if (!existsSync(filePath)) return undefined
    const match = readFileSync(filePath, "utf8").match(/^CONVEX_DEPLOYMENT=(.+)$/m)
    return match?.[1]?.split("#")[0]?.trim()?.replace(/^"|"$/g, "")
}

const toDeploymentName = (deployment: string | undefined): string | undefined =>
    deployment?.replace(/^(prod|dev):/, "")

const writeMergedEnvFile = (
    baseFile: string,
    overrideFile: string | undefined
): { mergedFile: string; tempDir: string } => {
    const baseContent = readFileSync(baseFile, "utf8")
    const overrideContent =
        overrideFile && existsSync(overrideFile) ? readFileSync(overrideFile, "utf8") : ""
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "silkchat-convex-env-"))
    const mergedFile = path.join(tempDir, ".env")
    writeFileSync(
        mergedFile,
        `${[baseContent.trimEnd(), overrideContent.trim()].filter(Boolean).join("\n\n")}\n`,
        "utf8"
    )
    return { mergedFile, tempDir }
}

const deploymentByTarget: Record<ConvexEnvTarget, string | undefined> = {
    prod: toDeploymentName(readDeploymentFromFile(prodDeployFile)),
    staging: toDeploymentName(process.env.STAGING_CONVEX_DEPLOYMENT),
    "cloud-dev": toDeploymentName(process.env.CLOUD_DEV_CONVEX_DEPLOYMENT)
}

const deployment = isConvexEnvTarget(targetArg) ? deploymentByTarget[targetArg] : undefined

if (!existsSync(envFile)) {
    console.error("Missing envs/.env.convex.")
    process.exit(1)
}

if (!isConvexEnvTarget(targetArg) || !deployment?.trim()) {
    console.error(
        [
            "Missing Convex deployment target.",
            "Usage: bun scripts/push-convex-env.ts <prod|staging|cloud-dev>",
            "For staging, set STAGING_CONVEX_DEPLOYMENT in envs/.env.staging.",
            "For cloud-dev, set CLOUD_DEV_CONVEX_DEPLOYMENT in envs/.env.cloud-dev."
        ].join("\n")
    )
    process.exit(1)
}

const targetEnvFile = targetEnvFileByTarget[targetArg]
const { mergedFile, tempDir } = writeMergedEnvFile(envFile, targetEnvFile)

const child = Bun.spawn(
    [
        "bunx",
        "convex",
        "env",
        "set",
        "--deployment",
        deployment.trim(),
        "--from-file",
        mergedFile,
        "--force"
    ],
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

const code = await child.exited
try {
    process.exitCode = code
} finally {
    rmSync(tempDir, { recursive: true, force: true })
}
