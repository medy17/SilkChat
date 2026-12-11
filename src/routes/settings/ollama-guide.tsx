import { SettingsHopLink } from "@/components/settings/settings-hop"
import { CopyStateIcon, CopyStateLabel } from "@/components/copy-state-icon"
import { SettingsFaq, type SettingsFaqItem } from "@/components/settings/settings-faq"
import { SettingsPageBackLink } from "@/components/settings/settings-back-button"
import { SettingsLayout } from "@/components/settings/settings-layout"
import { ClaudeIcon, OpenAIIcon } from "@/components/brand-icons"
import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { copyToClipboard } from "@/lib/utils"
import { createFileRoute } from "@tanstack/react-router"
import { ChevronDown, Copy } from "lucide-react"
import { type ReactNode, useState } from "react"

export const Route = createFileRoute("/settings/ollama-guide")({
    component: OllamaGuidePage
})

function Snippet({ children }: { children: string }) {
    const [copied, setCopied] = useState(false)

    const handleCopy = async () => {
        await copyToClipboard(children)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
    }

    return (
        <div className="relative">
            <pre className="overflow-x-auto rounded-md bg-muted p-3 pr-11 font-mono text-foreground text-xs">
                {children}
            </pre>
            <Button
                variant="ghost"
                size="icon"
                aria-label={copied ? "Copied" : "Copy"}
                className="absolute top-1.5 right-1.5 size-7 text-muted-foreground hover:text-foreground"
                onClick={() => void handleCopy()}
            >
                <CopyStateIcon copied={copied} className="size-3.5" />
            </Button>
        </div>
    )
}

function Code({ children }: { children: ReactNode }) {
    // Styled like inline code in chat messages.
    return (
        <code className="rounded-md border border-primary/20 bg-primary/10 px-1 py-0.5 font-medium font-mono text-foreground/80 text-xs">
            {children}
        </code>
    )
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            {children}
        </a>
    )
}

const CADDYFILE = `{
	admin off
	persist_config off
}

http://:11435 {
	bind 127.0.0.1

	@authorized header Authorization "Bearer YOUR_KEY"
	handle @authorized {
		reverse_proxy 127.0.0.1:11434 {
			header_up Host 127.0.0.1:11434
			header_up -Authorization
			flush_interval -1
		}
	}

	handle {
		respond "Unauthorized" 401
	}
}`

const TUNNEL_CONFIG = `tunnel: YOUR_TUNNEL_ID
credentials-file: /path/to/YOUR_TUNNEL_ID.json

ingress:
  - hostname: ollama.example.com
    service: http://127.0.0.1:11435
  - service: http_status:404`

// Handed to the user's coding agent, which runs on the machine that hosts Ollama.
const AGENT_PROMPT = `Help me put my Ollama server online safely so SilkChat can use it. Work through this with me step by step, explain what each step does, and ask before installing software, creating services, or changing system settings. If you can't run commands on my machine, give me each command to run and ask me for its output.

## What SilkChat needs
- SilkChat connects from its own cloud servers, not from my browser, so the server needs a public HTTPS address. A private network such as a Tailscale tailnet on its own won't work.
- SilkChat uses Ollama's native API at the server root (/api/chat, /api/tags, /api/show), so the address must reach Ollama with no path prefix.
- SilkChat sends the key as the header \`Authorization: Bearer <key>\`.
- Ollama has no sign-in of its own, so a proxy in front of it must reject every request without the key.

## Ask me first
Before changing anything, check what's already in place (OS, whether Ollama is installed and answering on http://127.0.0.1:11434/api/version, whether Caddy or cloudflared is installed), then ask me:
1. Which setup I want:
   - Caddy alone: Caddy serves my domain directly and gets an HTTPS certificate itself. Needs a public IP, a domain pointed at it, and ports 80 and 443 forwarded to this machine.
   - Caddy plus a tunnel: Caddy listens only locally and a tunnel (Cloudflare Tunnel by default; ask if I prefer another) gives it a public HTTPS address. Needs no open ports, but the domain must be on Cloudflare for Cloudflare Tunnel.
2. The hostname to use, such as ollama.example.com.
3. Where to keep the Caddyfile, the key file, and the tunnel config.
4. Whether Caddy and the tunnel should run as services that start with the machine, or only when I start them.

## Rules
- Keep Ollama listening on 127.0.0.1:11434. Don't set OLLAMA_HOST to 0.0.0.0, and never forward or tunnel port 11434 itself.
- Generate a random key of at least 32 bytes (for example \`openssl rand -hex 32\`) and store it in a file only my user can read.
- The proxy must only forward requests whose Authorization header exactly matches \`Bearer <key>\`, and answer everything else with 401.
- When forwarding, set the Host header to 127.0.0.1:11434 (Ollama rejects other hosts with 403 while it listens locally), remove the Authorization header, and turn off response buffering so replies stream.

## Reference Caddyfile (Caddy plus a tunnel)
Point the tunnel at http://127.0.0.1:11435.

\`\`\`
${CADDYFILE}
\`\`\`

For Caddy alone, replace \`http://:11435\` with the hostname (for example \`ollama.example.com\`) and remove the \`bind\` line, so Caddy serves HTTPS on ports 80 and 443 itself.

## Check it works
1. \`curl https://<hostname>/api/tags\` returns 401.
2. \`curl -H "Authorization: Bearer <key>" https://<hostname>/api/tags\` returns my models as JSON.
3. If I chose services, they're running and set to start automatically.

## When you're done
Tell me the server URL (https://<hostname>, no path) and where the key is saved, so I can paste both into SilkChat under Settings, AI Setup, Providers, Ollama.`

const openChat = (baseUrl: string) =>
    window.open(`${baseUrl}${encodeURIComponent(AGENT_PROMPT)}`, "_blank", "noopener,noreferrer")

// Split button: copy the prompt, or hand it straight to a chat app.
function AgentPromptButton() {
    const [copied, setCopied] = useState(false)

    const handleCopy = async () => {
        await copyToClipboard(AGENT_PROMPT)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
    }

    return (
        <div className="flex">
            <Button
                variant="outline"
                size="sm"
                className="rounded-r-none border-r-0"
                onClick={() => void handleCopy()}
            >
                <CopyStateIcon copied={copied} />
                <CopyStateLabel copied={copied} label="Copy Prompt" />
            </Button>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="outline"
                        size="sm"
                        className="rounded-l-none px-2"
                        aria-label="More Ways to Use the Prompt"
                    >
                        <ChevronDown className="size-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void handleCopy()}>
                        <Copy className="size-4" />
                        Copy Prompt for Agents
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openChat("https://chatgpt.com/?q=")}>
                        <OpenAIIcon className="size-4" />
                        Ask ChatGPT
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openChat("https://claude.ai/new?q=")}>
                        <ClaudeIcon className="size-4" />
                        Ask Claude
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}

const QUESTIONS: SettingsFaqItem[] = [
    {
        id: "setup",
        question: "What's the recommended setup?",
        answer: (
            <ol className="list-decimal space-y-1 pl-5">
                <li>
                    Ollama runs on your computer and only listens locally, as it does by default.
                </li>
                <li>A small proxy in front of it turns away any request without your key.</li>
                <li>
                    A tunnel gives the proxy a public HTTPS address, so you don't open any ports on
                    your router.
                </li>
            </ol>
        )
    },
    {
        id: "key",
        question: "How do I make a key?",
        answer: (
            <div className="space-y-2">
                <p>Any long random string works. To make one, run this in a terminal:</p>
                <Snippet>openssl rand -hex 32</Snippet>
                <p>
                    Keep it somewhere safe. You'll put it in the proxy's config and in the API Key
                    field on the Ollama card.
                </p>
            </div>
        )
    },
    {
        id: "proxy",
        question: "How do I set up the proxy?",
        answer: (
            <div className="space-y-2">
                <p>
                    Install{" "}
                    <ExternalLink href="https://caddyserver.com/docs/install">Caddy</ExternalLink>,
                    then save this as a file named <Code>Caddyfile</Code>, with your key in place of{" "}
                    <Code>YOUR_KEY</Code>:
                </p>
                <Snippet>{CADDYFILE}</Snippet>
                <p>
                    Start it with <Code>caddy run</Code> in the same folder. It listens on port
                    11435, passes requests with your key to Ollama, and answers everything else with
                    an error. Run it as a service so it starts with your computer.
                </p>
            </div>
        )
    },
    {
        id: "tunnel",
        question: "How do I put it online?",
        answer: (
            <div className="space-y-2">
                <p>
                    With{" "}
                    <ExternalLink href="https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/">
                        Cloudflare Tunnel
                    </ExternalLink>{" "}
                    and a domain on Cloudflare:
                </p>
                <ol className="list-decimal space-y-1 pl-5">
                    <li>
                        Install <Code>cloudflared</Code> and run{" "}
                        <Code>cloudflared tunnel login</Code>.
                    </li>
                    <li>
                        Create a tunnel with <Code>cloudflared tunnel create ollama</Code>.
                    </li>
                    <li>
                        Point a hostname at it with{" "}
                        <Code>cloudflared tunnel route dns ollama ollama.example.com</Code>.
                    </li>
                    <li>Save this config, filling in your tunnel's ID and hostname:</li>
                </ol>
                <Snippet>{TUNNEL_CONFIG}</Snippet>
                <p>
                    Start it with <Code>cloudflared tunnel --config config.yml run</Code>, or
                    install it as a service. The tunnel points at the proxy, never straight at
                    Ollama.
                </p>
            </div>
        )
    },
    {
        id: "connect",
        question: "How do I connect it to SilkChat?",
        answer: (
            <ol className="list-decimal space-y-1 pl-5">
                <li>
                    Open{" "}
                    <SettingsHopLink
                        to="/settings/ai-setup"
                        search={{ tab: "providers" }}
                        className="underline underline-offset-4"
                    >
                        Providers
                    </SettingsHopLink>{" "}
                    and switch on Ollama.
                </li>
                <li>
                    Enter your tunnel's address, such as <Code>https://ollama.example.com</Code>.
                </li>
                <li>Paste your key into API Key and choose Turn on.</li>
                <li>Add the models you want from the Models tab.</li>
            </ol>
        )
    },
    {
        id: "check",
        question: "How do I check it's locked?",
        answer: (
            <div className="space-y-2">
                <p>From any computer, this should fail with Unauthorized:</p>
                <Snippet>curl https://ollama.example.com/api/tags</Snippet>
                <p>And this should list your models:</p>
                <Snippet>{`curl -H "Authorization: Bearer YOUR_KEY" https://ollama.example.com/api/tags`}</Snippet>
            </div>
        )
    },
    {
        id: "other",
        question: "Can I use a different proxy or tunnel?",
        answer: (
            <p>
                Yes. Any proxy works if it checks for <Code>Authorization: Bearer YOUR_KEY</Code>,
                which is what SilkChat sends, and any tunnel or host works if it gives a public
                HTTPS address. A private network like a Tailscale tailnet on its own won't work,
                because SilkChat can't reach it.
            </p>
        )
    },
    {
        id: "broken",
        question: "Why isn't my server connecting?",
        answer: (
            <ul className="list-disc space-y-1 pl-5">
                <li>Check that Ollama, the proxy, and the tunnel are all running.</li>
                <li>Use the server's root address, without a path such as /api.</li>
                <li>
                    Check that the key in SilkChat matches the one in your proxy config exactly.
                </li>
                <li>
                    A 403 error usually means the proxy isn't setting the Host header, so Ollama
                    turns the request away.
                </li>
            </ul>
        )
    }
]

function OllamaGuidePage() {
    return (
        <SettingsLayout
            back={
                <SettingsPageBackLink
                    label="Providers"
                    to="/settings/ai-setup"
                    search={{ tab: "providers" }}
                />
            }
            title="Ollama Guide"
            description="How to put your Ollama server online safely, or have your coding agent set it up."
            action={<AgentPromptButton />}
        >
            <div className="space-y-4">
                <p className="max-w-2xl text-muted-foreground text-sm">
                    Ollama is built to run on your own computer, where it only listens to apps on
                    the same machine. Anything that can reach it is already on your computer, so it
                    has no sign-in or keys. SilkChat connects from the internet, though, so your
                    server has to be online, and then anyone who finds the URL could run models on
                    your hardware, download new ones until your disk fills, or delete the ones you
                    have. That&apos;s why we recommend a small proxy that checks a key in front of
                    Ollama: it adds the lock Ollama leaves out, without changing Ollama itself.
                </p>
                <SettingsFaq items={QUESTIONS} />
            </div>
        </SettingsLayout>
    )
}
