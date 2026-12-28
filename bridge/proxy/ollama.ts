import { isSame } from "./auth"

// SilkChat discovers models and streams native chat. Even a valid key must never
// grant model management (pull, push, create, copy or delete) on this machine.
const routes = new Set(["GET /api/tags", "POST /api/show", "POST /api/chat"])

export function createOllamaProxy(key: string, port: number) {
    return async (request: Request) => {
        if (!key || !isSame(request.headers.get("Authorization") ?? "", `Bearer ${key}`)) {
            return new Response("Unauthorized", { status: 401 })
        }
        const { pathname } = new URL(request.url)
        if (!routes.has(`${request.method} ${pathname}`)) {
            return new Response("Not found", { status: 404 })
        }

        try {
            // Build new headers. Host comes from the loopback URL and neither the
            // bearer key nor any other credentials reach Ollama.
            const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
                method: request.method,
                body: request.method === "POST" ? await request.arrayBuffer() : undefined,
                headers: { "Content-Type": "application/json" },
                signal: request.signal,
                redirect: "error"
            })
            return new Response(response.body, {
                status: response.status,
                headers: {
                    "Content-Type": response.headers.get("Content-Type") ?? "application/json",
                    "Cache-Control": "no-store, no-transform",
                    "X-Content-Type-Options": "nosniff"
                }
            })
        } catch {
            return Response.json({ error: "Ollama isn't answering" }, { status: 502 })
        }
    }
}
