import type { Plugin } from "vite"

type HeaderPair = [unknown, unknown]

const CACHE_HEADERS = ["cache-control", "cloudflare-cdn-cache-control"]
const isCacheHeader = (name: unknown) =>
    typeof name === "string" && CACHE_HEADERS.includes(name.toLowerCase())

// writeHead takes headers as an object or a flat [name, value, name, value, ...] list.
const toPairs = (headers: object): HeaderPair[] => {
    if (!Array.isArray(headers)) return Object.entries(headers)
    const pairs: HeaderPair[] = []
    for (let i = 0; i < headers.length; i += 2) pairs.push([headers[i], headers[i + 1]])
    return pairs
}

// Returns a copy in the same shape, so the caller's object is never mutated.
const withoutCacheHeaders = (headers: object) => {
    const kept = toPairs(headers).filter(([name]) => !isCacheHeader(name))
    if (!Array.isArray(headers)) return Object.fromEntries(kept)
    return kept.flat()
}

// Cloudflare caches Vite's `no-cache` responses at the edge when dev runs through a tunnel,
// and rewrites them to a 4-hour browser max-age. Phones then keep applying an old
// globals.css against new markup (dead scrolling, missing rules) because a reload doesn't
// revalidate stylesheets. Mark tunnelled responses no-store so neither the edge nor the
// browser keeps them. Immutable responses (versioned deps, optimized images) keep caching.
// Register it first with enforce: "pre" so its middleware wraps every other one.
export function devTunnelNoStore(): Plugin {
    return {
        name: "dev-tunnel-no-store",
        apply: "serve",
        enforce: "pre",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (!req.headers["cf-connecting-ip"]) {
                    next()
                    return
                }

                const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => typeof res
                res.writeHead = ((...args: unknown[]) => {
                    // writeHead(status, [message], headers) overrides setHeader values, so
                    // check both.
                    const headersIndex = args.findIndex(
                        (arg, index) => index > 0 && typeof arg === "object" && arg !== null
                    )
                    const inline = headersIndex > 0 ? (args[headersIndex] as object) : undefined
                    const inlineCacheControl = inline
                        ? toPairs(inline).find(
                              ([name]) =>
                                  typeof name === "string" && name.toLowerCase() === "cache-control"
                          )?.[1]
                        : undefined
                    const cacheControl = String(
                        inlineCacheControl ?? res.getHeader("cache-control") ?? ""
                    ).toLowerCase()

                    if (!cacheControl.includes("immutable")) {
                        if (inline) args[headersIndex] = withoutCacheHeaders(inline)
                        res.setHeader("cache-control", "no-store")
                        res.setHeader("cloudflare-cdn-cache-control", "no-store")
                    }
                    return writeHead(...args)
                }) as typeof res.writeHead
                next()
            })
        }
    }
}
