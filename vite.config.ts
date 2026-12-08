import { randomUUID } from "node:crypto"
import { createReadStream, readFileSync, statSync } from "node:fs"
import path from "node:path"
import posthog from "@posthog/rollup-plugin"
import babel from "@rolldown/plugin-babel"
import tailwindcss from "@tailwindcss/vite"
// vite.config.ts
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import { nitro } from "nitro/vite"
import { type PluginOption, defineConfig, loadEnv } from "vite"
import analyzer from "vite-bundle-analyzer"
import svgr from "vite-plugin-svgr"
import {
    LOCAL_IMAGE_OPTIMIZER_DEFAULT_PORT,
    LOCAL_IMAGE_OPTIMIZER_ROUTE_PREFIX
} from "./src/lib/local-image-optimizer.ts"
import { silkAppRuntime } from "./scripts/silk-app-runtime-plugin.ts"
import { thirdPartyLicenses } from "./scripts/third-party-licenses-plugin.ts"
import { withTransformCache } from "./scripts/vite-transform-cache.ts"

const projectRoot = import.meta.dirname
const sandpackSsrStub = path.resolve(projectRoot, "./src/lib/sandpack-react-ssr-stub.tsx")
const sandpackNodeStub = "\0sandpack-node-stub"
const anydocWasmDevRoute = "/vendor/anydoc/anydoc_wasm_bg.wasm"
const anydocWasmPath = path.resolve(
    projectRoot,
    "./node_modules/@firecrawl/anydoc-wasm/anydoc_wasm_bg.wasm"
)

export default defineConfig(({ command, mode }) => {
    const env = loadEnv(mode, process.cwd(), "")
    const posthogSourceMapPlugin =
        env.POSTHOG_API_KEY?.trim() && env.POSTHOG_PROJECT_ID?.trim()
            ? posthog({
                  personalApiKey: env.POSTHOG_API_KEY.trim(),
                  projectId: env.POSTHOG_PROJECT_ID.trim(),
                  host: env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
                  sourcemaps: {
                      enabled: true,
                      releaseName: "silkchat-web",
                      releaseVersion:
                          env.APP_RELEASE?.trim() || env.VERCEL_GIT_COMMIT_SHA?.trim() || "unknown",
                      deleteAfterUpload: true
                  }
              })
            : null
    const localImageOptimizerEnabled =
        (
            process.env.VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED ?? env.VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED
        )?.trim() === "1"
    const localImageOptimizerPort =
        (process.env.LOCAL_IMAGE_OPTIMIZER_PORT || "").trim() ||
        String(LOCAL_IMAGE_OPTIMIZER_DEFAULT_PORT)
    // NOTE: the local image optimizer is intentionally NOT registered via
    // `server.proxy`. TanStack Start's dev SSR middleware runs ahead of Vite's
    // proxy middleware for document requests (`Accept: text/html`), so a browser
    // navigation to the local optimizer route gets a slash-collapsing 307 followed by
    // the SPA 404 shell instead of reaching the optimizer. It is served by the
    // `local-image-optimizer-proxy` plugin below, which is `enforce: "pre"` and
    // therefore intercepts before the SSR handler for every `Accept` type.
    const localImageOptimizerPlugin: PluginOption =
        localImageOptimizerEnabled &&
        ({
            name: "local-image-optimizer-proxy",
            enforce: "pre",
            configureServer(server) {
                const routePrefix = `${LOCAL_IMAGE_OPTIMIZER_ROUTE_PREFIX}/`
                server.middlewares.use((req, res, next) => {
                    if (!req.url?.startsWith(routePrefix)) {
                        next()
                        return
                    }

                    const headers = new Headers()
                    for (const [name, value] of Object.entries(req.headers)) {
                        if (
                            value === undefined ||
                            ["connection", "content-length", "host", "transfer-encoding"].includes(
                                name.toLowerCase()
                            )
                        ) {
                            continue
                        }

                        if (Array.isArray(value)) {
                            for (const item of value) headers.append(name, item)
                        } else {
                            headers.set(name, value)
                        }
                    }

                    void (async () => {
                        let lastError: unknown

                        // Optimizer routes are idempotent GET and DELETE requests, so one retry
                        // can absorb a transient connection reset during local process startup.
                        for (let attempt = 0; attempt < 2; attempt += 1) {
                            try {
                                const response = await fetch(
                                    `http://127.0.0.1:${localImageOptimizerPort}${req.url}`,
                                    {
                                        method: req.method ?? "GET",
                                        headers
                                    }
                                )
                                const body = Buffer.from(await response.arrayBuffer())
                                if (res.destroyed || res.writableEnded) return

                                res.statusCode = response.status
                                response.headers.forEach((value, name) =>
                                    res.setHeader(name, value)
                                )
                                res.end(body)
                                return
                            } catch (error) {
                                lastError = error
                            }
                        }

                        server.config.logger.warn(
                            `[local-image-optimizer-proxy] ${req.method ?? "GET"} ${req.url} failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`
                        )
                        if (!res.destroyed && !res.writableEnded) {
                            res.statusCode = 502
                            res.setHeader("content-type", "application/json")
                            res.end(JSON.stringify({ error: "Local image optimizer unavailable" }))
                        }
                    })().catch((error) => {
                        if (!res.destroyed && !res.writableEnded) {
                            server.config.logger.warn(
                                `[local-image-optimizer-proxy] ${req.method ?? "GET"} ${req.url} failed: ${error instanceof Error ? error.message : String(error)}`
                            )
                            res.statusCode = 502
                            res.end()
                        }
                    })
                })
            }
        } satisfies PluginOption)

    const anydocWasmDevPlugin: PluginOption = {
        name: "anydoc-wasm-dev-asset",
        apply: "serve",
        enforce: "pre",
        configureServer(server) {
            server.middlewares.use(anydocWasmDevRoute, (req, res, next) => {
                if (req.method !== "GET" && req.method !== "HEAD") {
                    next()
                    return
                }

                const { size } = statSync(anydocWasmPath)
                res.statusCode = 200
                res.setHeader("content-type", "application/wasm")
                res.setHeader("content-length", String(size))
                res.setHeader("cache-control", "no-cache")

                if (req.method === "HEAD") {
                    res.end()
                    return
                }

                createReadStream(anydocWasmPath).pipe(res)
            })
        }
    }

    // Chokidar opens one fs.watch handle per file on Windows, synchronously, and a cold start
    // blocks on all of them before the first page renders. Local folders full of non-source
    // files (video frames, browser profiles, build output) can cost tens of seconds, so the
    // gitignored .vite-watch-ignore lists them: one folder name or glob per line, # comments.
    const readWatchIgnore = () => {
        let lines: string[] = []
        try {
            lines = readFileSync(path.resolve(projectRoot, ".vite-watch-ignore"), "utf8").split(
                /\r?\n/
            )
        } catch {}
        return lines
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith("#"))
            .map((entry) =>
                entry.includes("*") ? entry : `**/${entry.replace(/^\/|\/$/g, "")}/**`
            )
    }

    // The React Compiler pass is the slowest part of a cold dev start, so dev keeps its
    // output on disk between restarts. A compiler toolchain update or a config change
    // starts a fresh cache.
    const reactCompilerPlugin = babel({ presets: [reactCompilerPreset()] })
    const readProjectFile = (file: string) => readFileSync(path.resolve(projectRoot, file), "utf8")
    const cachedReactCompilerPlugin =
        command === "serve"
            ? withTransformCache(reactCompilerPlugin, {
                  dir: path.resolve(projectRoot, "node_modules/.cache/react-compiler"),
                  salt: [
                      mode,
                      ...[
                          "babel-plugin-react-compiler",
                          "@babel/core",
                          "@rolldown/plugin-babel",
                          "@vitejs/plugin-react"
                      ].map(
                          (name) =>
                              `${name}@${JSON.parse(readProjectFile(`node_modules/${name}/package.json`)).version}`
                      ),
                      readProjectFile("vite.config.ts"),
                      readProjectFile("scripts/vite-transform-cache.ts")
                  ].join("\n")
              })
            : reactCompilerPlugin

    const licenses = thirdPartyLicenses()

    const watchIgnored = [
        ...readWatchIgnore(),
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
            silkAppRuntime(),
            licenses.app,
            anydocWasmDevPlugin,
            localImageOptimizerPlugin,
            posthogSourceMapPlugin,
            (process.env.ANALYZE && analyzer()) || null,
            {
                name: "ssr-sandpack-stub",
                enforce: "pre",
                resolveId(id, _importer, options) {
                    if (options?.ssr && id === "@codesandbox/sandpack-react") {
                        return sandpackSsrStub
                    }
                }
            },
            {
                // Sandpack's Node client brings in Nodebox, whose license rules out commercial
                // use. Previews only use the "react" template, which never loads that client.
                name: "sandpack-node-stub",
                enforce: "pre",
                resolveId(id, importer) {
                    if (
                        id === "./clients/node/index.mjs" &&
                        importer?.includes("sandpack-client")
                    ) {
                        return sandpackNodeStub
                    }
                },
                load(id) {
                    if (id === sandpackNodeStub) return "export const SandpackNode = undefined"
                }
            },
            tanstackStart({
                spa: {
                    enabled: true
                }
            }),
            react(),
            cachedReactCompilerPlugin,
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
