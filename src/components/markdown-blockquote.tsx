import type { CalloutType } from "@/lib/reply-markdown-plugins"
import {
    Info,
    Lightbulb,
    type LucideIcon,
    MessageSquareWarning,
    OctagonAlert,
    TriangleAlert
} from "lucide-react"
import type React from "react"
import type { ExtraProps } from "streamdown"

const CALLOUTS: Record<CalloutType, { label: string; icon: LucideIcon; color: string }> = {
    note: { label: "Note", icon: Info, color: "var(--link)" },
    tip: { label: "Tip", icon: Lightbulb, color: "var(--callout-tip)" },
    important: {
        label: "Important",
        icon: MessageSquareWarning,
        color: "var(--callout-important)"
    },
    warning: { label: "Warning", icon: TriangleAlert, color: "var(--warning)" },
    caution: { label: "Caution", icon: OctagonAlert, color: "var(--destructive)" }
}

/** A quote, or a GitHub callout when the quote started with [!NOTE] and the like. */
export const MarkdownBlockquote = ({
    children,
    node: _node,
    "data-callout": type,
    ...props
}: React.JSX.IntrinsicElements["blockquote"] & ExtraProps & { "data-callout"?: CalloutType }) => {
    const callout = type ? CALLOUTS[type] : undefined

    return (
        <blockquote
            {...props}
            className="my-4 border-s-4 ps-4"
            data-streamdown="blockquote"
            data-callout={type}
            style={
                callout ? ({ "--callout-color": callout.color } as React.CSSProperties) : undefined
            }
        >
            {callout && (
                <div className="mb-1 flex items-center gap-2 font-semibold">
                    <callout.icon
                        aria-hidden
                        className="size-4 shrink-0 text-[var(--callout-color)]"
                    />
                    {callout.label}
                </div>
            )}
            {children}
        </blockquote>
    )
}
