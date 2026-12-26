import { FEATURE_COLORS } from "@/components/model-feature-chip"
import { REASONING_LEVEL_LABELS, ReasoningRing } from "@/components/reasoning-ring"
import type { SharedModel } from "@/convex/lib/models"
import { getDefaultReasoningEffortForModel } from "@/convex/lib/models/reasoning"
import { formatPrice } from "@/lib/model-cost"
import {
    type DisplayModel,
    getAllowedReasoningEffortsForModel,
    type useAvailableModels
} from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import type { CSSProperties } from "react"

export type CurrentProviders = ReturnType<typeof useAvailableModels>["currentProviders"]

const compactTokens = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1
})

export const formatTokenLimit = (value: number) => compactTokens.format(value)

// Prices are only known for built-in models.
const readPrice = (key: "inputUsdPer1MTokens" | "outputUsdPer1MTokens") => (model: DisplayModel) =>
    key in model ? (model as SharedModel)[key] : undefined

export const MODEL_LIMITS = [
    {
        key: "context",
        label: "Context Window",
        unit: undefined,
        lowerIsBetter: false,
        read: (model: DisplayModel) => model.contextLength,
        format: formatTokenLimit
    },
    {
        key: "output",
        label: "Max Output",
        unit: undefined,
        lowerIsBetter: false,
        read: (model: DisplayModel) => model.maxTokens,
        format: formatTokenLimit
    },
    {
        key: "input-price",
        label: "Input Price",
        unit: "Per 1M tokens",
        lowerIsBetter: true,
        read: readPrice("inputUsdPer1MTokens"),
        format: formatPrice
    },
    {
        key: "output-price",
        label: "Output Price",
        unit: "Per 1M tokens",
        lowerIsBetter: true,
        read: readPrice("outputUsdPer1MTokens"),
        format: formatPrice
    }
]

// The levels a model's reasoning can be set to. One that only switches on and off, or is
// always on, says so: a ring for its single level would read as a setting.
export function ReasoningLevels({ model, className }: { model: DisplayModel; className?: string }) {
    if (!model.abilities.includes("reasoning")) {
        return <p className="text-muted-foreground text-sm">No reasoning</p>
    }

    const levels = getAllowedReasoningEffortsForModel(model as SharedModel)
    const defaultLevel = getDefaultReasoningEffortForModel(model as SharedModel)
    if (levels.filter((level) => level !== "off").length < 2) {
        return (
            <p className="text-muted-foreground text-sm">
                {levels.includes("off") ? "On or off" : "Always on"}
            </p>
        )
    }

    return (
        <div
            className={cn("flex flex-wrap gap-x-3 gap-y-2", className)}
            style={{ "--feature-color": FEATURE_COLORS.reasoning } as CSSProperties}
        >
            {levels.map((level) => (
                <div key={level} className="flex w-14 flex-col items-center gap-1.5 text-center">
                    <ReasoningRing
                        level={level}
                        filled
                        isDefault={level === defaultLevel}
                        className="size-12 text-[var(--feature-color)]"
                    />
                    <span className="font-medium text-xs">{REASONING_LEVEL_LABELS[level]}</span>
                    {level === defaultLevel && (
                        <span className="-mt-1 text-muted-foreground text-xs">Default</span>
                    )}
                </div>
            ))}
        </div>
    )
}
