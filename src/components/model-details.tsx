import {
    FEATURE_COLORS,
    TintedChip,
    getAbilityTooltip,
    renderAbilityIcon
} from "@/components/model-feature-chip"
import { SPOTLIGHT_CARD_CLASS } from "@/components/renderers/spotlight-frame"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/convex/_generated/api"
import { type SharedModel, getOpenRouterProviderModelId } from "@/convex/lib/models"
import { BENCHMARK_SOURCE, type ModelBenchmarkCard } from "@/lib/model-benchmarks"
import { getModelProviderId, getProviderSectionLabel } from "@/lib/model-picker-data"
import {
    type DisplayModel,
    getModelDescription,
    getProviderDisplayName,
    isImageGenerationCapableModel,
    type useAvailableModels
} from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import { useQuery } from "convex/react"
import {
    Bot,
    Building2,
    CalendarPlus,
    ExternalLink,
    GraduationCap,
    History,
    type LucideIcon,
    Server,
    Terminal
} from "lucide-react"
import type * as React from "react"

// Scores are stored per OpenRouter model, so only models served through OpenRouter have
// them: built-ins by their OpenRouter adapter, custom models by the slug they were added
// with.
export const getBenchmarkSlug = (model: DisplayModel): string | null => {
    if (!("isCustom" in model && model.isCustom)) {
        return getOpenRouterProviderModelId(model as SharedModel) ?? null
    }

    return model.providerId === "openrouter" && model.modelId && model.mode !== "image"
        ? model.modelId
        : null
}

const getAbilityDisplayRank = (ability: string) => {
    switch (ability) {
        case "vision":
            return 0
        case "reasoning":
            return 1
        case "function_calling":
            return 2
        case "native_pdf":
            return 4
        default:
            return 3
    }
}

export const getModelAbilities = (model: DisplayModel) => {
    const abilities = isImageGenerationCapableModel(model)
        ? ["image_generation", ...model.abilities]
        : model.abilities.filter((ability) => ability !== "effort_control")

    return abilities
        .map((ability, index) => ({ ability, index }))
        .sort(
            (left, right) =>
                getAbilityDisplayRank(left.ability) - getAbilityDisplayRank(right.ability) ||
                left.index - right.index
        )
        .map(({ ability }) => ability)
}

export const FeatureBadge = ({ ability }: { ability: string }) => (
    <TintedChip
        color={FEATURE_COLORS[ability] ?? "var(--primary)"}
        icon={renderAbilityIcon(ability, "size-4")}
    >
        {getAbilityTooltip(ability)}
    </TintedChip>
)

const monthYearFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC"
})

const formatMonthYear = (isoDate?: string) => {
    if (!isoDate) return null
    const date = new Date(isoDate)
    return Number.isNaN(date.getTime()) ? null : monthYearFormat.format(date)
}

type CurrentProviders = ReturnType<typeof useAvailableModels>["currentProviders"]

// Who made and serves a model, and its dates. A missing date is null.
export const getModelFacts = (model: DisplayModel, currentProviders: CurrentProviders) => {
    const isCustom = "isCustom" in model && model.isCustom
    const sharedModel = !isCustom ? (model as SharedModel) : null
    const provider = getProviderSectionLabel(getModelProviderId(model), currentProviders)

    return {
        developer:
            sharedModel?.developer?.trim() ||
            (isCustom ? getProviderDisplayName(model.providerId, currentProviders) : provider),
        provider,
        knowledgeCutoff: formatMonthYear(sharedModel?.knowledgeCutoff),
        addedOn: formatMonthYear(sharedModel?.addedOn)
    }
}

export type ModelDetail = {
    key: string
    icon: LucideIcon
    title: string
    prefix?: string
    value: string
}

// Provider only appears when it differs from the developer: OpenRouter for open-weight
// models. Missing dates are left out rather than shown as placeholders.
const getModelDetails = ({
    developer,
    provider,
    knowledgeCutoff,
    addedOn
}: ReturnType<typeof getModelFacts>): ModelDetail[] => [
    { key: "developer", icon: Building2, title: "Developer", value: developer },
    ...(provider !== developer
        ? [{ key: "provider", icon: Server, title: "Provider", value: provider }]
        : []),
    ...(knowledgeCutoff
        ? [
              {
                  key: "cutoff",
                  icon: History,
                  title: "Knowledge Cutoff",
                  prefix: "Cutoff",
                  value: knowledgeCutoff
              }
          ]
        : []),
    ...(addedOn
        ? [{ key: "added", icon: CalendarPlus, title: "Added", prefix: "Added", value: addedOn }]
        : [])
]

const DetailChip = ({ detail }: { detail: ModelDetail }) => (
    <TintedChip
        color="var(--muted-foreground)"
        icon={<detail.icon className="size-4" />}
        title={detail.title}
    >
        {detail.prefix && <span className="opacity-70">{detail.prefix} </span>}
        {detail.value}
    </TintedChip>
)

// Scores for a model, loaded once `enabled`. A model that isn't on OpenRouter has none.
export const useModelBenchmarks = (model: DisplayModel, enabled = true) => {
    const slug = getBenchmarkSlug(model)
    const benchmarks = useQuery(
        api.model_provider_metadata.getOpenRouterModelBenchmarks,
        slug && enabled ? { providerModelId: slug } : "skip"
    )
    return { benchmarks: benchmarks ?? null, isLoading: slug !== null && benchmarks === undefined }
}

export const BenchmarkSourceLink = () => (
    <a
        href={BENCHMARK_SOURCE.url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
    >
        via {BENCHMARK_SOURCE.label}
        <ExternalLink className="size-3" />
    </a>
)

export const BENCHMARK_CATEGORY_COLORS: Record<ModelBenchmarkCard["key"], string> = {
    intelligence: "var(--chart-2)",
    coding: "var(--chart-1)",
    agentic: "var(--chart-3)"
}

// The ring takes its color from `--benchmark-color`. A score off the 0–100 scale (an Elo) is
// shown without one.
export const BenchmarkRing = ({
    value,
    label,
    className
}: {
    value: number
    label: string
    className?: string
}) => {
    const radius = 26
    const circumference = 2 * Math.PI * radius

    if (value < 0 || value > 100) {
        return (
            <div
                className={cn(
                    "flex size-14 shrink-0 items-center justify-center font-semibold text-[var(--benchmark-color)] text-sm",
                    className
                )}
            >
                {label}
            </div>
        )
    }

    return (
        <div
            className={cn(
                "relative size-14 shrink-0 text-[0.725rem] text-[var(--benchmark-color)] transition-colors",
                className
            )}
        >
            <svg className="size-full -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                <circle
                    cx="32"
                    cy="32"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.12"
                    strokeWidth="5"
                />
                <circle
                    cx="32"
                    cy="32"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="5"
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - value / 100)}
                    className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center font-semibold">
                {label}
            </div>
        </div>
    )
}

export const BENCHMARK_ICONS: Record<ModelBenchmarkCard["key"], LucideIcon> = {
    intelligence: GraduationCap,
    coding: Terminal,
    agentic: Bot
}

// One row of the benchmark card: the headline score, what it measures and who measured
// it, and the single benchmark listed beside it, or under it in a column.
const BenchmarkRow = ({ card }: { card: ModelBenchmarkCard }) => {
    const Icon = BENCHMARK_ICONS[card.key]

    return (
        <div
            className="flex @2xl:flex-wrap @2xl:content-start items-center gap-x-3 gap-y-1"
            style={
                { "--benchmark-color": BENCHMARK_CATEGORY_COLORS[card.key] } as React.CSSProperties
            }
        >
            <BenchmarkRing value={card.value} label={card.displayValue} />
            <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-medium text-sm">
                    <Icon className="size-4 shrink-0 text-[var(--benchmark-color)]" />
                    {card.title}
                </p>
                <p className="mt-0.5 text-muted-foreground text-xs">{card.subtitle}</p>
            </div>
            {card.breakdownLabel && (
                <div className="@2xl:flex min-w-0 @2xl:basis-full @2xl:items-baseline @2xl:gap-1.5 @2xl:pl-17 text-right">
                    <p className="font-medium text-[var(--benchmark-color)] text-sm">
                        {card.breakdownValue}
                    </p>
                    <p className="@2xl:mt-0 mt-0.5 text-muted-foreground text-xs">
                        {card.breakdownLabel}
                    </p>
                </div>
            )}
        </div>
    )
}

// Stacked rows in the picker's narrow flyout, equal columns across a page.
const BENCHMARK_GRID_CLASS = "grid gap-4 @2xl:auto-cols-fr @2xl:grid-flow-col @2xl:gap-6"

// `cards` is undefined until the scores have loaded.
export const BenchmarkSection = ({ cards }: { cards?: ModelBenchmarkCard[] }) => {
    if (!cards) {
        return (
            <div className={cn("@container p-4", SPOTLIGHT_CARD_CLASS)}>
                <div className={BENCHMARK_GRID_CLASS}>
                    {(["intelligence", "coding", "agentic"] as const).map((key) => (
                        <div key={key} className="flex items-center gap-3">
                            <Skeleton className="size-14 shrink-0 rounded-full" />
                            <div className="flex-1 space-y-2">
                                <Skeleton className="h-4 w-24 rounded-[var(--radius-sm)]" />
                                <Skeleton className="h-3 w-28 rounded-[var(--radius-sm)]" />
                            </div>
                            <div className="flex @2xl:hidden flex-col items-end gap-2">
                                <Skeleton className="h-4 w-12 rounded-[var(--radius-sm)]" />
                                <Skeleton className="h-3 w-24 rounded-[var(--radius-sm)]" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        )
    }

    if (cards.length === 0) {
        return (
            <div className={cn("p-4 text-muted-foreground text-sm", SPOTLIGHT_CARD_CLASS)}>
                Benchmarks unavailable for this model
            </div>
        )
    }

    return (
        <div className={cn("@container p-4", SPOTLIGHT_CARD_CLASS)}>
            <div className={BENCHMARK_GRID_CLASS}>
                {cards.map((card) => (
                    <BenchmarkRow key={card.key} card={card} />
                ))}
            </div>
        </div>
    )
}

// What the model picker's details flyout and a model's page in settings both show. The page has
// room for a few more details and the reasoning levels.
export const ModelDetailSections = ({
    model,
    currentProviders,
    showBenchmarks,
    benchmarkCards,
    extraDetails = [],
    reasoningLevels
}: {
    model: DisplayModel
    currentProviders: CurrentProviders
    showBenchmarks: boolean
    benchmarkCards?: ModelBenchmarkCard[]
    extraDetails?: ModelDetail[]
    reasoningLevels?: React.ReactNode
}) => {
    const abilities = getModelAbilities(model)
    const details = [...getModelDetails(getModelFacts(model, currentProviders)), ...extraDetails]

    return (
        <>
            <section>
                <h4 className="font-semibold text-base">Description</h4>
                <p className="mt-2 text-muted-foreground text-sm leading-7">
                    {getModelDescription(model)}
                </p>
            </section>

            {abilities.length > 0 && (
                <section>
                    <h4 className="font-semibold text-base">Features</h4>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {abilities.map((ability) => (
                            <FeatureBadge key={ability} ability={ability} />
                        ))}
                    </div>
                </section>
            )}

            {reasoningLevels && (
                <section>
                    <h4 className="font-semibold text-base">Reasoning Levels</h4>
                    <div className="mt-3">{reasoningLevels}</div>
                </section>
            )}

            <section>
                <h4 className="font-semibold text-base">Details</h4>
                <div className="mt-3 flex flex-wrap gap-2">
                    {details.map((detail) => (
                        <DetailChip key={detail.key} detail={detail} />
                    ))}
                </div>
            </section>

            {showBenchmarks && (
                <section>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <h4 className="font-semibold text-base">Benchmark Performance</h4>
                        {benchmarkCards && benchmarkCards.length > 0 && <BenchmarkSourceLink />}
                    </div>
                    <div className="mt-3">
                        <BenchmarkSection cards={benchmarkCards} />
                    </div>
                </section>
            )}
        </>
    )
}
