import type { BridgeApi, Report, Settings } from "./bridge"

/** A made-up Bridge for working on the window in a browser. Nothing is saved or started. */
export const createPreview = (): BridgeApi => {
    let settings: Settings = {
        startup: false,
        ollama: { enabled: false, port: 11434, tunnel: "", webhookOrigin: "" },
        comfyui: { enabled: false, port: 8188, tunnel: "", webhookOrigin: "" }
    }
    const startedAt = { ollama: 0, comfyui: 0 }
    const report = (id: "ollama" | "comfyui"): Report => {
        if (!settings[id].enabled) return { state: "off", message: "Off" }
        return Date.now() - startedAt[id] < 3000
            ? { state: "starting", message: "Connecting to Cloudflare..." }
            : { state: "online", message: "Connected" }
    }

    return {
        load: async () => settings,
        save: async (next) => {
            for (const id of ["ollama", "comfyui"] as const) {
                if (next[id].enabled && !settings[id].enabled) startedAt[id] = Date.now()
            }
            settings = next
        },
        status: async () => [report("ollama"), report("comfyui")],
        browse: async () => "C:\\Users\\You\\.cloudflared\\config.yml",
        key: async (name) => `sk-${name.toLowerCase()}-preview`
    }
}
