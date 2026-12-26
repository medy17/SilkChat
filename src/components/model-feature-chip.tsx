import { getAbilityIcon, getAbilityLabel } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import { Globe, Image } from "lucide-react"
import type * as React from "react"

export const getAbilityTooltip = (ability: string) => {
    switch (ability) {
        case "web_search":
            return "Web Search"
        case "image_generation":
            return "Image Generation"
        default:
            return getAbilityLabel(ability as Parameters<typeof getAbilityLabel>[0])
    }
}

export const renderAbilityIcon = (ability: string, className: string) => {
    if (ability === "image_generation") {
        return <Image className={className} />
    }

    if (ability === "web_search") {
        return <Globe className={className} />
    }

    const AbilityIcon = getAbilityIcon(ability as Parameters<typeof getAbilityIcon>[0])
    return <AbilityIcon className={className} />
}

export const FEATURE_COLORS: Record<string, string> = {
    vision: "var(--chart-2, var(--primary))",
    reasoning: "var(--chart-3, var(--primary))",
    effort_control: "var(--chart-4, var(--primary))",
    function_calling: "var(--chart-1, var(--primary))",
    native_pdf: "var(--chart-5, var(--primary))",
    image_generation: "var(--chart-2, var(--primary))",
    web_search: "var(--chart-4, var(--primary))"
}

/** The chips on a model's details: the shape, and the tint taken from `--feature-color`. */
export const CHIP_CLASS = "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm"
export const CHIP_TINT_CLASS =
    "border-[color-mix(in_oklab,var(--feature-color)_28%,transparent)] bg-[color-mix(in_oklab,var(--feature-color)_12%,transparent)] text-[color-mix(in_oklab,var(--feature-color)_72%,var(--foreground))]"

export const TintedChip = ({
    color,
    icon,
    title,
    children
}: {
    color: string
    icon: React.ReactNode
    title?: string
    children: React.ReactNode
}) => (
    <div
        title={title}
        className={cn(CHIP_CLASS, CHIP_TINT_CLASS)}
        style={{ "--feature-color": color } as React.CSSProperties}
    >
        {icon}
        <span>{children}</span>
    </div>
)
