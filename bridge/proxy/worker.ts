import { readFileSync } from "node:fs"
import { MAX_BODY_BYTES, createComfyProxy } from "./comfyui/proxy"
import { createOllamaProxy } from "./ollama"

// One listener per enabled provider. The tray app passes credentials once over
// a private pipe and waits for the bind to succeed before starting cloudflared.
const { provider, key, port, webhookOrigin } = JSON.parse(readFileSync(0, "utf8"))
if (!key || !Number.isInteger(port) || port < 1 || port > 65535 || [11435, 11436].includes(port)) {
    throw new Error("Invalid bridge settings")
}
const hostname = "127.0.0.1"
if (provider === "Ollama") {
    Bun.serve({
        hostname,
        port: 11435,
        maxRequestBodySize: 100 * 1024 * 1024,
        idleTimeout: 0,
        fetch: createOllamaProxy(key, port)
    })
} else if (provider === "ComfyUI" && webhookOrigin) {
    const proxy = createComfyProxy(
        { key, webhookOrigin, comfyUrl: `http://127.0.0.1:${port}` },
        { jobsFile: "jobs.json" }
    )
    Bun.serve({
        hostname,
        port: 11436,
        maxRequestBodySize: MAX_BODY_BYTES,
        idleTimeout: 120,
        fetch: proxy.handle
    })
    setInterval(() => void proxy.tick(), 1000)
} else {
    throw new Error("Invalid provider or missing webhook origin")
}
console.log("READY")
