import { CompareIcon } from "@/components/brand-icons"
import { ModelCostIndicator } from "@/components/model-cost-indicator"
import {
    type ModelDetail,
    ModelDetailSections,
    getBenchmarkSlug,
    useModelBenchmarks
} from "@/components/model-details"
import { getProviderSectionIcon } from "@/components/model-picker-icons"
import {
    type CurrentProviders,
    ReasoningLevels,
    formatTokenLimit
} from "@/components/settings/model-comparison/facts"
import { SectionBackButton } from "@/components/settings/settings-section"
import { Button } from "@/components/ui/button"
import { type SharedModel, isChatModel } from "@/convex/lib/models"
import { buildBenchmarkCards } from "@/lib/model-benchmarks"
import { formatTokenPrices } from "@/lib/model-cost"
import { getModelSectionId } from "@/lib/model-picker-data"
import { getModelShortDescription } from "@/lib/models-providers-shared"
import { Link } from "@tanstack/react-router"
import { BookOpen, DollarSign, MessageSquareText } from "lucide-react"
import type { ReactNode } from "react"

// A built-in model's own page, opened from its row: the picker's details flyout with its limits,
// prices and reasoning levels added.
export function ModelDetailView({
    model,
    currentProviders,
    favoriteButton,
    backLabel,
    onBack
}: {
    model: SharedModel
    currentProviders: CurrentProviders
    favoriteButton?: ReactNode
    backLabel: string
    onBack: () => void
}) {
    const { benchmarks, isLoading } = useModelBenchmarks(model)
    const { contextLength, maxTokens, inputUsdPer1MTokens, outputUsdPer1MTokens } = model
    const extraDetails: ModelDetail[] = []
    if (contextLength !== undefined) {
        extraDetails.push({
            key: "context",
            icon: BookOpen,
            title: "Context Window",
            prefix: "Context",
            value: formatTokenLimit(contextLength)
        })
    }
    if (maxTokens !== undefined) {
        extraDetails.push({
            key: "output",
            icon: MessageSquareText,
            title: "Max Output",
            prefix: "Max Output",
            value: formatTokenLimit(maxTokens)
        })
    }
    if (inputUsdPer1MTokens !== undefined && outputUsdPer1MTokens !== undefined) {
        extraDetails.push({
            key: "price",
            icon: DollarSign,
            title: "Price",
            value: formatTokenPrices(inputUsdPer1MTokens, outputUsdPer1MTokens)
        })
    }

    return (
        <div className="space-y-6">
            <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                    <SectionBackButton label={backLabel} onClick={onBack} />
                    <div className="flex items-center gap-1">
                        {isChatModel(model) && (
                            <Button asChild variant="outline" size="sm">
                                <Link
                                    to="/settings/ai-setup"
                                    search={{ tab: "compare", a: model.id }}
                                >
                                    <CompareIcon />
                                    Compare
                                </Link>
                            </Button>
                        )}
                        {favoriteButton}
                    </div>
                </div>
                <div className="flex items-center gap-4">
                    <span className="flex shrink-0">
                        {getProviderSectionIcon(getModelSectionId(model), [model], "size-12")}
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2">
                            <h3 className="font-semibold text-lg">{model.name}</h3>
                            <ModelCostIndicator model={model} />
                        </div>
                        <p className="mt-0.5 text-muted-foreground text-sm">
                            {getModelShortDescription(model)}
                        </p>
                    </div>
                </div>
            </div>
            <ModelDetailSections
                model={model}
                currentProviders={currentProviders}
                showBenchmarks={getBenchmarkSlug(model) !== null}
                benchmarkCards={isLoading ? undefined : buildBenchmarkCards(benchmarks)}
                extraDetails={extraDetails}
                reasoningLevels={
                    model.abilities.includes("reasoning") && <ReasoningLevels model={model} />
                }
            />
        </div>
    )
}
