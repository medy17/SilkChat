// Builds the frontend for the Android app and syncs it into the Capacitor project.
//
//   bun run android:build            # against cloud dev, API calls go to the dev tunnel
//   bun run android:build prod       # against production, reads envs/.env.android.prod
//
// The app bundles the SPA shell TanStack Start prerenders (`_shell.html`) plus the client
// assets. The `/api/*` routes stay on the deployed site (VITE_APP_ORIGIN).
import { cpSync, existsSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import dotenv from "dotenv"

const root = process.cwd()
const target = process.argv[2] ?? "cloud-dev"
const outputDir = path.resolve(root, ".output", "public")
const webDir = path.resolve(root, "android-web")

const fail = (message) => {
    console.error(`[android:build] ${message}`)
    process.exit(1)
}

const loadTargetEnv = () => {
    if (target === "cloud-dev") {
        const env = {}
        dotenv.config({
            path: [
                path.resolve(root, "envs", ".env.cloud-dev"),
                path.resolve(root, "envs", ".env.local")
            ],
            processEnv: env,
            quiet: true
        })
        return {
            ...env,
            VITE_CONVEX_URL: env.CLOUD_DEV_CONVEX_URL,
            VITE_CONVEX_API_URL: env.CLOUD_DEV_CONVEX_API_URL,
            VITE_CONVEX_SITE_URL: env.CLOUD_DEV_CONVEX_SITE_URL,
            VITE_APP_ORIGIN: env.VITE_APP_ORIGIN || env.DEV_PUBLIC_URL,
            VITE_GOOGLE_WEB_CLIENT_ID: env.VITE_GOOGLE_WEB_CLIENT_ID || env.GOOGLE_CLIENT_ID
        }
    }
    if (target === "prod") {
        const file = path.resolve(root, "envs", ".env.android.prod")
        if (!existsSync(file))
            fail(`Missing ${path.relative(root, file)} (see docs/ANDROID_APP.md)`)
        const env = {}
        dotenv.config({ path: file, processEnv: env, quiet: true })
        return env
    }
    return fail(`Unknown target "${target}". Use cloud-dev or prod.`)
}

const targetEnv = loadTargetEnv()
for (const name of [
    "VITE_CONVEX_URL",
    "VITE_CONVEX_API_URL",
    "VITE_CONVEX_SITE_URL",
    "VITE_APP_ORIGIN",
    "VITE_GOOGLE_WEB_CLIENT_ID",
    "VITE_R2_PUBLIC_BASE_URL"
]) {
    if (!targetEnv[name]?.trim()) fail(`${name} is not set for ${target}`)
}

// Only browser-exposed values go into the build; server secrets from the env files stay out.
const viteEnv = Object.fromEntries(
    Object.entries(targetEnv).filter(([name, value]) => name.startsWith("VITE_") && value?.trim())
)
delete viteEnv.VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED
delete viteEnv.VITE_GOOGLE_ADS_ID

const buildEnv = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("VITE_"))
)
Object.assign(buildEnv, viteEnv, { VITE_NATIVE_APP: "1", NITRO_PRESET: "node-server" })

const run = async (command) => {
    console.log(`[android:build] ${command.join(" ")}`)
    const child = Bun.spawn(command, {
        cwd: root,
        env: buildEnv,
        stdout: "inherit",
        stderr: "inherit"
    })
    const code = await child.exited
    if (code !== 0) fail(`${command.join(" ")} exited with ${code}`)
}

await run(["bun", "run", "build"])

const shell = path.join(outputDir, "_shell.html")
if (!existsSync(shell)) fail(`The build produced no SPA shell at ${path.relative(root, shell)}`)

rmSync(webDir, { recursive: true, force: true })
cpSync(outputDir, webDir, { recursive: true })
renameSync(path.join(webDir, "_shell.html"), path.join(webDir, "index.html"))
// Link-preview images are only fetched by crawlers from the site itself.
for (const unused of ["og", "opengraph.jpg", "opengraph_highres.jpg"]) {
    rmSync(path.join(webDir, unused), { recursive: true, force: true })
}
console.log(`[android:build] Copied ${target} build to ${path.relative(root, webDir)}/`)

await run(["bunx", "cap", "sync", "android"])
