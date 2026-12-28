import { Code, ExternalLink } from "@/components/settings/guide-parts"
import { SettingsHopLink } from "@/components/settings/settings-hop"
import type { ReactNode } from "react"

// Built and released by .github/workflows/bridge.yml.
export const BRIDGE_DOWNLOAD_URL =
    "https://github.com/medy17/SilkChat/releases/latest/download/SilkChatBridge.exe"

const TUNNEL_GUIDE_URL =
    "https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/"

function SetupTabLink({ tab, children }: { tab: "providers" | "models"; children: ReactNode }) {
    return (
        <SettingsHopLink
            to="/settings/ai-setup"
            search={{ tab }}
            className="underline underline-offset-4"
        >
            {children}
        </SettingsHopLink>
    )
}

/** How to put a provider online with SilkChat Bridge. Its source is in `bridge/`. */
export function BridgeSteps({
    name,
    port,
    turnOnNote,
    addModels
}: {
    name: "Ollama" | "ComfyUI"
    // Where Bridge listens for this provider, from bridge/proxy/worker.ts.
    port: number
    // Anything else Bridge asks for before Turn On.
    turnOnNote?: ReactNode
    addModels: string
}) {
    return (
        <div className="space-y-2">
            <ol className="list-decimal space-y-2 pl-5">
                <li>
                    <a href={BRIDGE_DOWNLOAD_URL} className="underline underline-offset-4">
                        Download SilkChat Bridge
                    </a>{" "}
                    on the PC that runs {name}, and open it. If Windows warns you about it, choose
                    More info, then Run anyway.
                </li>
                <li>
                    <ExternalLink href={TUNNEL_GUIDE_URL}>
                        Create a tunnel in Cloudflare
                    </ExternalLink>{" "}
                    and copy the install command it gives you. Tunnels are free, but you need a
                    domain on Cloudflare.
                </li>
                <li>
                    In Bridge, switch on {name}, paste the command into Tunnel Token, and choose
                    Turn On.
                    {turnOnNote}
                </li>
                <li>
                    Back in Cloudflare, add a published application to the tunnel. Pick an address
                    such as <Code>{`${name.toLowerCase()}.example.com`}</Code>, and enter{" "}
                    <Code>{`http://127.0.0.1:${port}`}</Code> as the service URL.
                </li>
                <li>
                    In Bridge, choose Copy Key. Then switch on {name} in{" "}
                    <SetupTabLink tab="providers">Providers</SetupTabLink> and enter your address
                    and the key.
                </li>
                <li>
                    In <SetupTabLink tab="models">Models</SetupTabLink>, {addModels}
                </li>
            </ol>
            <p>
                Bridge has to be running, but you can close its window. It stays in the system tray,
                next to the clock. To have it start with Windows, switch on Start at Sign-In.
            </p>
        </div>
    )
}
