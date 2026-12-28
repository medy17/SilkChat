import { BRIDGE_DOWNLOAD_URL, BridgeSteps } from "@/components/settings/bridge-steps"
import { Code, Snippet } from "@/components/settings/guide-parts"
import { SettingsPageBackLink } from "@/components/settings/settings-back-button"
import { SettingsFaq, type SettingsFaqItem } from "@/components/settings/settings-faq"
import { SettingsLayout } from "@/components/settings/settings-layout"
import { Button } from "@/components/ui/button"
import { browserEnv } from "@/lib/browser-env"
import { createFileRoute } from "@tanstack/react-router"
import { Download } from "lucide-react"
import { useSyncExternalStore } from "react"

export const Route = createFileRoute("/settings/comfyui-guide")({
    component: ComfyUIGuidePage
})

// The Bridge people download already knows the server behind this site.
const OFFICIAL_HOSTS = ["silkchat.dev", "www.silkchat.dev"]

const subscribe = () => () => {}

function ReturnAddressNote() {
    const isOfficial = useSyncExternalStore(
        subscribe,
        () => OFFICIAL_HOSTS.includes(window.location.hostname),
        () => true
    )
    if (isOfficial) return null
    const origin = new URL(browserEnv("VITE_CONVEX_SITE_URL")).origin

    return (
        <>
            {" "}
            This SilkChat runs on its own server, so also open More Options and enter this Return
            Address:
            <div className="mt-2">
                <Snippet>{origin}</Snippet>
            </div>
        </>
    )
}

const QUESTIONS: SettingsFaqItem[] = [
    {
        id: "setup",
        question: "How do I set it up?",
        answer: (
            <BridgeSteps
                name="ComfyUI"
                port={11436}
                turnOnNote={<ReturnAddressNote />}
                addModels="open ComfyUI, choose Add Model, and pick one of your workflows."
            />
        )
    },
    {
        id: "bridge",
        question: "What is SilkChat Bridge?",
        answer: (
            <p>
                A small app for the computer that runs ComfyUI. It checks the key on every request,
                and it runs the tunnel that gives your computer an address SilkChat can reach.
            </p>
        )
    },
    {
        id: "pro",
        question: "Do I need Pro?",
        answer: <p>Yes, making images needs Pro. Your own models don't use any credits.</p>
    },
    {
        id: "workflows",
        question: "Which workflows can I use?",
        answer: (
            <p>
                Any workflow saved in ComfyUI that takes a prompt and saves an image. Run it there
                once first, so you know it works. When you add a model, workflows SilkChat can't use
                are grayed out with the reason.
            </p>
        )
    },
    {
        id: "safety",
        question: "Is it safe?",
        answer: (
            <p>
                Only requests with your key get through, and they can only run the workflows you've
                saved. They can't change your workflows or open the ComfyUI editor. Treat the key
                like a password, since anyone who has it and your address can use your graphics
                card.
            </p>
        )
    },
    {
        id: "platforms",
        question: "Does it work on Mac or Linux?",
        answer: <p>It works on Windows and on Macs with macOS 13 or later, but not on Linux yet.</p>
    },
    {
        id: "broken",
        question: "Why isn't it connecting?",
        answer: (
            <ul className="list-disc space-y-1 pl-5">
                <li>Open Bridge and check that ComfyUI says Connected.</li>
                <li>
                    If you made the tunnel yourself, check that its service URL in Cloudflare is{" "}
                    <Code>http://127.0.0.1:11436</Code>.
                </li>
                <li>
                    Enter only the address in SilkChat, such as{" "}
                    <Code>https://comfyui.example.com</Code>, with nothing after it.
                </li>
                <li>Copy the key from Bridge again, in case part of it is missing.</li>
                <li>If an image never arrives, check that your computer didn't go to sleep.</li>
            </ul>
        )
    }
]

function ComfyUIGuidePage() {
    return (
        <SettingsLayout
            back={
                <SettingsPageBackLink
                    label="Providers"
                    to="/settings/ai-setup"
                    search={{ tab: "providers" }}
                />
            }
            title="ComfyUI Guide"
            description="Make images in SilkScreen with your own ComfyUI workflows."
            action={
                <Button asChild variant="outline" size="sm">
                    <a href={BRIDGE_DOWNLOAD_URL}>
                        <Download />
                        Download for Windows
                    </a>
                </Button>
            }
        >
            <div className="space-y-4">
                <p className="max-w-2xl text-muted-foreground text-sm">
                    ComfyUI only listens to apps on your own computer, so it has no sign-in or keys.
                    SilkChat connects from the internet, and anyone who finds an open ComfyUI could
                    run anything they like on your graphics card. That&apos;s why SilkChat Bridge
                    sits in front of it and checks a key.
                </p>
                <SettingsFaq items={QUESTIONS} />
            </div>
        </SettingsLayout>
    )
}
