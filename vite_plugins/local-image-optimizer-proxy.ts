import type { Plugin } from "vite"
import { LOCAL_IMAGE_OPTIMIZER_ROUTE_PREFIX } from "../src/lib/local-image-optimizer.ts"

// NOTE: the local image optimizer is intentionally NOT registered via
// `server.proxy`. TanStack Start's dev SSR middleware runs ahead of Vite's
// proxy middleware for document requests (`Accept: text/html`), so a browser
// navigation to the local optimizer route gets a slash-collapsing 307 followed by
// the SPA 404 shell instead of reaching the optimizer. This plugin is
// `enforce: "pre"` and therefore intercepts before the SSR handler for every `Accept` type.
export function localImageOptimizerProxy({ port }: { port: string }): Plugin {
    return {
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
                            const response = await fetch(`http://127.0.0.1:${port}${req.url}`, {
                                method: req.method ?? "GET",
                                headers
                            })
                            const body = Buffer.from(await response.arrayBuffer())
                            if (res.destroyed || res.writableEnded) return

                            res.statusCode = response.status
                            response.headers.forEach((value, name) => res.setHeader(name, value))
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
    }
}
