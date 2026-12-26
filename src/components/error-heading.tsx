import { useCapAlignedIcon } from "@/hooks/use-cap-aligned-icon"
import type { LucideIcon } from "lucide-react"

/** An error card's title, led by an icon hung from the title's cap height. */
export function ErrorHeading({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
    const {
        iconRef,
        textRef: titleRef,
        marginTop: iconTop
    } = useCapAlignedIcon<HTMLHeadingElement>(Icon)

    return (
        <div className="flex items-start gap-2">
            <Icon
                ref={iconRef}
                className="size-4 shrink-0 text-destructive"
                style={{ marginTop: iconTop }}
            />
            <h3
                ref={titleRef}
                className="min-w-0 flex-1 font-semibold text-base leading-6 tracking-tight"
            >
                {title}
            </h3>
        </div>
    )
}
