import { createReadStream, statSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

const anydocWasmDevRoute = "/vendor/anydoc/anydoc_wasm_bg.wasm"
const anydocWasmPath = path.resolve(
    import.meta.dirname,
    "../node_modules/@firecrawl/anydoc-wasm/anydoc_wasm_bg.wasm"
)

export function anydocWasmDevAsset(): Plugin {
    return {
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
}
