import { Code, ExternalLink, Snippet } from "@/components/settings/guide-parts"
import { SettingsHopLink } from "@/components/settings/settings-hop"
import type { ReactNode } from "react"

// Built and released by .github/workflows/bridge.yml.
export const BRIDGE_DOWNLOAD_URL =
    "https://github.com/medy17/SilkChat/releases/latest/download/SilkChatBridge.exe"

// Browsers can't download the Mac version in a way that macOS will open. See bridge/README.md.
const MAC_INSTALL_COMMAND =
    "curl -fsSL https://github.com/medy17/SilkChat/releases/latest/download/install-mac.sh | sh"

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
    // Anything else Bridge asks for before Connect Cloudflare.
    turnOnNote?: ReactNode
    addModels: string
}) {
    return (
        <div className="space-y-2">
            <ol className="list-decimal space-y-2 pl-5">
                <li>
                    Get SilkChat Bridge on the computer that runs {name}.
                    <ul className="mt-2 list-disc space-y-2 pl-5">
                        <li>
                            On Windows,{" "}
                            <a href={BRIDGE_DOWNLOAD_URL} className="underline underline-offset-4">
                                download it
                            </a>{" "}
                            and open it. If Windows warns you about it, choose More info, then Run
                            anyway.
                        </li>
                        <li>
                            On a Mac, open Terminal, paste this, and press Return:
                            <div className="mt-2">
                                <Snippet>{MAC_INSTALL_COMMAND}</Snippet>
                            </div>
                        </li>
                    </ul>
                </li>
                <li>
                    In Bridge, switch on {name}.{turnOnNote}
                </li>
                <li>
                    Choose Connect Cloudflare. Sign in and pick a domain in your browser, and Bridge
                    creates an address for {name} there. It's free, but you need a domain on
                    Cloudflare.
                </li>
                <li>
                    When Bridge says Connected, choose Add to SilkChat. It copies your key and opens{" "}
                    <SetupTabLink tab="providers">Providers</SetupTabLink> with the address filled
                    in, so you only have to paste the key. You can also enter both yourself.
                </li>
                <li>
                    In <SetupTabLink tab="models">Models</SetupTabLink>, {addModels}
                </li>
            </ol>
            <p>
                Bridge has to be running, but you can close its window. It stays next to the clock
                on Windows, and in the menu bar on a Mac. To have it start with your computer,
                switch on Start at Sign-In.
            </p>
            <p>
                Rather make the tunnel yourself?{" "}
                <ExternalLink href={TUNNEL_GUIDE_URL}>Create one in Cloudflare</ExternalLink> with{" "}
                <Code>{`http://127.0.0.1:${port}`}</Code> as its service URL, then paste its install
                command into Tunnel Token under More Options in Bridge.
            </p>
            <p>
                Bridge deletes its copy of your Cloudflare sign-in once the tunnel is made, but
                Cloudflare keeps the API token behind it. To remove that too, open My Profile, then
                API Tokens in Cloudflare, and delete the newest Cloudflare Tunnel API Token. Your
                tunnel keeps working.
            </p>
        </div>
    )
}
