import { cn } from "@/lib/utils"
import { Check, Copy, type LucideIcon } from "lucide-react"

const transition = "transition-all duration-200 motion-reduce:transition-none"

// Fades the label to "Copied" with the icon. Both sit in one grid cell, so the button keeps
// the width of the longer one instead of shrinking.
export function CopyStateLabel({ copied, label }: { copied: boolean; label: string }) {
    return (
        <span className="grid">
            <span
                className={cn("col-start-1 row-start-1", transition, copied && "opacity-0")}
                aria-hidden={copied}
            >
                {label}
            </span>
            <span
                className={cn("col-start-1 row-start-1", transition, !copied && "opacity-0")}
                aria-hidden={!copied}
            >
                Copied
            </span>
        </span>
    )
}

// The copy icon cross-fades into a check while `copied` is set, as in the message footer.
export function CopyStateIcon({
    copied,
    icon: Icon = Copy,
    className = "size-4"
}: {
    copied: boolean
    icon?: LucideIcon
    className?: string
}) {
    return (
        <span className="relative inline-flex shrink-0">
            <Icon
                className={cn(
                    className,
                    transition,
                    copied ? "scale-75 opacity-0" : "scale-100 opacity-100"
                )}
            />
            <Check
                className={cn(
                    className,
                    transition,
                    "absolute inset-0",
                    copied ? "scale-100 opacity-100" : "scale-75 opacity-0"
                )}
            />
        </span>
    )
}
