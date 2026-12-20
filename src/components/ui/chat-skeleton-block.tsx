import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/** The chat's loading shimmer. Placeholders elsewhere in the chat use it to match. */
export function ChatSkeletonBlock({ className }: { className: string }) {
    return (
        <Skeleton
            className={cn(
                "animate-[shimmer_1.15s_infinite_linear] bg-[linear-gradient(to_right,var(--muted)_25%,var(--accent)_50%,var(--muted)_75%)] bg-size-[200%_100%]",
                className
            )}
        />
    )
}
