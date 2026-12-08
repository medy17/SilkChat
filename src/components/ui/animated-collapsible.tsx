import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

export function AnimatedCollapsible({
    open,
    children,
    className,
    contentClassName
}: {
    open: boolean
    children: ReactNode
    className?: string
    contentClassName?: string
}) {
    return (
        <div
            aria-hidden={!open}
            className={cn(
                "grid transition-[grid-template-rows] duration-150 ease-out",
                // Streamdown skips rendering off-screen code blocks (content-visibility: auto).
                // One waking up mid-animation can leave Chromium with a stale scroll range, so
                // the chat stops scrolling to content that is there.
                "[&_[data-streamdown=code-block]]:[content-visibility:visible]!",
                className
            )}
            style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
        >
            <div className="min-h-0 overflow-hidden">
                <div className={contentClassName}>{children}</div>
            </div>
        </div>
    )
}
