import type { ReasoningEffort } from "@/lib/model-store"
import { getReasoningEffortIcon } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"

export const REASONING_LEVEL_LABELS: Record<ReasoningEffort, string> = {
    off: "Off",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra High",
    max: "Max"
}
// How much of the ring each level fills, so the levels read as a scale.
const REASONING_FILL: Record<ReasoningEffort, number> = {
    off: 0,
    minimal: 0.1,
    low: 0.2,
    medium: 0.5,
    high: 0.8,
    xhigh: 0.95,
    max: 1
}
const RADIUS = 26
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

// One reasoning level drawn like a benchmark ring, in the current text color.
export function ReasoningRing({
    level,
    filled,
    isDefault,
    className
}: {
    level: ReasoningEffort
    filled: boolean
    isDefault: boolean
    className?: string
}) {
    const Icon = getReasoningEffortIcon(level)

    return (
        <span className={cn("relative flex size-14 items-center justify-center", className)}>
            <svg
                className="absolute inset-0 size-full -rotate-90"
                viewBox="0 0 64 64"
                aria-hidden="true"
            >
                <circle
                    cx="32"
                    cy="32"
                    r={RADIUS}
                    fill="currentColor"
                    fillOpacity={isDefault ? 0.2 : 0}
                    className="transition-[fill-opacity] duration-200"
                    stroke="currentColor"
                    strokeOpacity={filled && REASONING_FILL[level] > 0 ? 0.2 : 0.4}
                    strokeWidth="5"
                />
                {filled && REASONING_FILL[level] > 0 && (
                    <circle
                        cx="32"
                        cy="32"
                        r={RADIUS}
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="5"
                        strokeDasharray={CIRCUMFERENCE}
                        strokeDashoffset={CIRCUMFERENCE * (1 - REASONING_FILL[level])}
                    />
                )}
            </svg>
            <Icon className="size-[36%]" />
        </span>
    )
}
