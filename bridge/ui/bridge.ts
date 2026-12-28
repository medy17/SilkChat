export type Provider = {
    enabled: boolean
    port: number
    // Where ComfyUI's finished images are reported, or empty for SilkChat's own server. The
    // window calls it the return address.
    webhookOrigin: string
    // A Cloudflare tunnel token, the path of a cloudflared config file, or empty when the
    // tunnel is run elsewhere.
    tunnel: string
    // Where the tunnel is reached, when Bridge created it. Without the https://.
    address: string
}

export type Settings = {
    ollama: Provider
    comfyui: Provider
    startup: boolean
}

export type Report = {
    state: "off" | "starting" | "online" | "problem"
    message: string
}

export type BridgeApi = {
    load: () => Promise<Settings>
    save: (settings: Settings) => Promise<void>
    // Ollama, then ComfyUI.
    status: () => Promise<[Report, Report]>
    browse: () => Promise<string | null>
    key: (name: string) => Promise<string>
    // Opens Cloudflare in the browser, and resolves once the provider is on with its own tunnel.
    // Rejects with CANCELED when it's canceled, or replaced by another sign-in.
    connect: (name: string, config: Provider) => Promise<void>
    cancelConnect: () => Promise<void>
    // Opens SilkChat with the provider's address filled in. The key goes through the clipboard,
    // since links end up in the browser's history.
    addToSilkChat: (name: string) => Promise<void>
}

export const CANCELED = "Canceled"

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

declare global {
    interface Window {
        __TAURI__?: { core: { invoke: Invoke } }
    }
}

/** The commands in src-tauri/src/main.rs, or stand-ins when `bridge:dev` runs in a browser. */
export const connect = async (): Promise<BridgeApi> => {
    const tauri = window.__TAURI__
    if (!tauri) {
        if (import.meta.env.DEV) return (await import("./preview")).createPreview()
        throw new Error("Not running in SilkChat Bridge")
    }
    const { invoke } = tauri.core
    return {
        load: () => invoke("settings"),
        save: (settings) => invoke("save", settings),
        status: () => invoke("status"),
        browse: () => invoke("browse"),
        key: (name) => invoke("provider_key", { name }),
        connect: (name, config) => invoke("connect_cloudflare", { name, config }),
        cancelConnect: () => invoke("cancel_cloudflare"),
        addToSilkChat: (name) => invoke("add_to_silkchat", { name })
    }
}
