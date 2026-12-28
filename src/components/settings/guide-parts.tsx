import { CopyStateIcon } from "@/components/copy-state-icon"
import { Button } from "@/components/ui/button"
import { copyToClipboard } from "@/lib/utils"
import { type ReactNode, useState } from "react"

export function Snippet({ children }: { children: string }) {
    const [copied, setCopied] = useState(false)

    const handleCopy = async () => {
        await copyToClipboard(children)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
    }

    return (
        <div className="relative rounded-md bg-muted pr-11">
            <pre className="overflow-x-auto py-3 pl-3 font-mono text-foreground text-xs">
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

export function Code({ children }: { children: ReactNode }) {
    // Styled like inline code in chat messages.
    return (
        <code className="rounded-md border border-primary/20 bg-primary/10 px-1 py-0.5 font-medium font-mono text-foreground/80 text-xs">
            {children}
        </code>
    )
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            {children}
        </a>
    )
}
