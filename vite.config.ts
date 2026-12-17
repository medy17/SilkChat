import { randomUUID } from "node:crypto"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import react from "@vitejs/plugin-react"
import { nitro } from "nitro/vite"
import { defineConfig, loadEnv } from "vite"
import analyzer from "vite-bundle-analyzer"
import svgr from "vite-plugin-svgr"
import { silkAppRuntime } from "./vite_plugins/silk-app-runtime-plugin.ts"
import { thirdPartyLicenses } from "./vite_plugins/third-party-licenses-plugin.ts"
import { LOCAL_IMAGE_OPTIMIZER_DEFAULT_PORT } from "./src/lib/local-image-optimizer.ts"
import { anydocWasmDevAsset } from "./vite_plugins/anydoc-wasm-dev-asset.ts"
import { devTunnelNoStore } from "./vite_plugins/dev-tunnel-no-store.ts"
import { localImageOptimizerProxy } from "./vite_plugins/local-image-optimizer-proxy.ts"
import { posthogSourcemaps } from "./vite_plugins/posthog-sourcemaps.ts"
import { reactCompiler } from "./vite_plugins/react-compiler.ts"
import { sandpackStubs } from "./vite_plugins/sandpack-stubs.ts"
import { readWatchIgnore } from "./vite_plugins/watch-ignore.ts"

const projectRoot = import.meta.dirname

export default defineConfig(({ command, mode }) => {
    const env = loadEnv(mode, process.cwd(), "")
    const localImageOptimizerEnabled =
        (
            process.env.VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED ?? env.VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED
        )?.trim() === "1"
    const localImageOptimizerPort =
        (process.env.LOCAL_IMAGE_OPTIMIZER_PORT || "").trim() ||
        String(LOCAL_IMAGE_OPTIMIZER_DEFAULT_PORT)

    const licenses = thirdPartyLicenses()

    const watchIgnored = [
        ...readWatchIgnore(projectRoot),
        path.resolve(projectRoot, ".env.local").replaceAll("\\", "/"),
        "**/.convex/**"
    ]

    return {
        // The cloud dev runner injects envs/.env.cloud-dev and envs/.env.local via process.env.
        // Disabling Vite's root envDir stops Convex CLI's temporary .env.local writes during
        // backend syncs from restarting or killing the frontend dev server.
        envDir: process.env.SILKCHAT_DEV_RUNNER === "1" ? false : undefined,
        resolve: {
            alias: {
                "@/convex": path.resolve(projectRoot, "./convex"),
                "@": path.resolve(projectRoot, "./src"),
                "@tanstack/react-start/server": path.resolve(
                    projectRoot,
                    "./src/lib/tanstack-react-start-server-shim.ts"
                ),
                "micromark-extension-math": "micromark-extension-llm-math"
            },
            dedupe: ["katex"],
            tsconfigPaths: true
        },
        server: {
            watch: { ignored: watchIgnored }
        },
        plugins: [
            devTunnelNoStore(),
            silkAppRuntime(),
            licenses.app,
            anydocWasmDevAsset(),
            localImageOptimizerEnabled &&
                localImageOptimizerProxy({ port: localImageOptimizerPort }),
            posthogSourcemaps(env),
            (process.env.ANALYZE && analyzer()) || null,
            sandpackStubs(),
            tanstackStart({
                spa: {
                    enabled: true
                }
            }),
            react(),
            reactCompiler({ command, mode }),
            tailwindcss(),
            svgr({ include: "**/*.svg" }),
            nitro()
        ],
        worker: {
            plugins: () => [licenses.worker()]
        },
        environments: {
            ssr: {
                // Server only; see src/lib/build-id.ts.
                define: {
                    __BUILD_ID__: JSON.stringify(command === "build" ? randomUUID() : "dev")
                },
                build: {
                    rollupOptions: {
                        input: "./src/server.ts"
                    }
                }
            }
        }
    }
})
