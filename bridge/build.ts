// Builds SilkChat Bridge, or part of it:
//   bun run bridge:dev     the window in a browser, with a stand-in for the desktop side
//   bun run bridge:test    the Rust tests
//   bun run bridge:build   the .exe, in bridge/dist
import { execFileSync } from "node:child_process"
import { copyFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { type InlineConfig, build, createServer } from "vite"
import svgr from "vite-plugin-svgr"
import { thirdPartyLicenses } from "../vite_plugins/third-party-licenses-plugin"
import { listNativeLicenses } from "./licenses"

const root = import.meta.dirname
const dist = resolve(root, "dist")
const native = resolve(root, "src-tauri")

// The proxy is bundled first, so the Licenses page can list its packages too.
let workerFiles: string[] = []
const licenses = thirdPartyLicenses({
    root: resolve(root, ".."),
    listOtherFiles: () => workerFiles,
    copied: ["Geist", "intern3.chat", "Lobe Icons", "shadcn/ui"],
    listOtherSources: () => listNativeLicenses(native)
})

// SilkChat's own server, which reports of finished ComfyUI images go to. Only official builds have
// it. settings.rs reads the same variable.
const hasReturnAddress = Boolean(process.env.BRIDGE_RETURN_ADDRESS?.trim())

const ui: InlineConfig = {
    root: resolve(root, "ui"),
    configFile: false,
    envDir: false,
    define: { "import.meta.env.HAS_RETURN_ADDRESS": hasReturnAddress },
    publicDir: false,
    cacheDir: resolve(root, "../node_modules/.vite-bridge"),
    resolve: { alias: { "@": resolve(root, "../src") } },
    plugins: [react(), tailwindcss(), svgr({ include: "**/*.svg" }), licenses.app],
    build: { outDir: resolve(dist, "ui"), emptyOutDir: true }
}

// The executable embeds both, so they come before anything that runs cargo.
const buildAssets = async () => {
    const worker = await Bun.build({
        entrypoints: [resolve(root, "proxy/worker.ts")],
        target: "bun",
        minify: true,
        metafile: true
    })
    if (!worker.success) throw new AggregateError(worker.logs, "Proxy build failed")
    await Bun.write(resolve(dist, "worker.js"), await worker.outputs[0].text())
    workerFiles = Object.keys(worker.metafile?.inputs ?? {}).map((file) => resolve(file))
    await build(ui)
}

const cargo = (...args: string[]) =>
    execFileSync("cargo", [...args, "--release", "--locked"], { cwd: native, stdio: "inherit" })

const mode = process.argv[2] ?? "build"
if (mode === "dev") {
    const server = await createServer({
        ...ui,
        server: { port: 3100, open: true, fs: { allow: [resolve(root, "..")] } }
    })
    await server.listen()
    server.printUrls()
} else if (mode === "test") {
    await buildAssets()
    cargo("test")
} else if (mode === "build") {
    await buildAssets()
    cargo("build")
    copyFileSync(
        resolve(native, "target/release/silkchat-bridge.exe"),
        resolve(dist, "SilkChatBridge.exe")
    )
} else {
    throw new Error(`Unknown mode: ${mode}. Use dev, test or build.`)
}
