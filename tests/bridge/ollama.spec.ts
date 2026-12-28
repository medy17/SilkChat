import { afterEach, describe, expect, it, vi } from "vitest"
import { createOllamaProxy } from "../../bridge/proxy/ollama"

const proxy = createOllamaProxy("ollama-key", 11434)
const request = (route: string, method: string, authorization = "Bearer ollama-key") =>
    new Request(`https://ollama.example.com${route}`, {
        method,
        headers: { authorization, cookie: "private=true" },
        body: method === "POST" ? JSON.stringify({ model: "local" }) : undefined
    })

describe("Ollama bridge", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("rejects other credentials and blocks management routes before contacting Ollama", async () => {
        const upstream = vi.fn()
        vi.stubGlobal("fetch", upstream)
        for (const header of ["", "Bearer comfy-key", "ollama-key"]) {
            expect((await proxy(request("/api/tags", "GET", header))).status).toBe(401)
        }
        for (const path of ["/api/delete", "/api/pull", "/api/push", "/api/tags", "/api/create"]) {
            expect((await proxy(request(path, "POST"))).status).toBe(404)
        }
        expect(upstream).not.toHaveBeenCalled()
    })

    it("streams before completion and strips credentials, query strings and cookies", async () => {
        const stream = new TransformStream<Uint8Array, Uint8Array>()
        const writer = stream.writable.getWriter()
        vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
            expect(url).toBe("http://127.0.0.1:11434/api/chat")
            expect(options.redirect).toBe("error")
            expect(new Headers(options.headers).get("authorization")).toBeNull()
            expect(new Headers(options.headers).get("cookie")).toBeNull()
            expect(await new Response(options.body).json()).toEqual({ model: "local" })
            return new Response(stream.readable, {
                headers: { "content-type": "application/x-ndjson" }
            })
        })
        const response = await proxy(request("/api/chat?secret=private", "POST"))
        expect(response.headers.get("content-type")).toBe("application/x-ndjson")
        const reader = response.body?.getReader()
        const first = new TextEncoder().encode('{"done":false}\n')
        const pending = writer.write(first)
        expect((await reader?.read())?.value).toEqual(first)
        await pending
        await writer.close()
    })

    it("preserves discovery errors and reports an unavailable server", async () => {
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(Response.json({ models: [] }))
                .mockResolvedValueOnce(new Response("missing", { status: 404 }))
                .mockRejectedValueOnce(new Error("connection refused"))
        )
        expect(await (await proxy(request("/api/tags", "GET"))).json()).toEqual({ models: [] })
        expect((await proxy(request("/api/show", "POST"))).status).toBe(404)
        expect((await proxy(request("/api/chat", "POST"))).status).toBe(502)
    })
})
