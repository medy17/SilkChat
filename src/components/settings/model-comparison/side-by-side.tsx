import {
    BENCHMARK_CATEGORY_COLORS,
    BENCHMARK_ICONS,
    BenchmarkRing,
    BenchmarkSourceLink,
    getModelAbilities,
    getModelFacts,
    useModelBenchmarks
} from "@/components/model-details"
import {
    CHIP_CLASS,
    CHIP_TINT_CLASS,
    FEATURE_COLORS,
    getAbilityTooltip,
    renderAbilityIcon
} from "@/components/model-feature-chip"
import { SPOTLIGHT_CARD_CLASS } from "@/components/renderers/spotlight-frame"
import { Skeleton } from "@/components/ui/skeleton"
import { type BenchmarkComparison, compareBenchmarks } from "@/lib/model-benchmarks"
import { type DisplayModel, getModelShortDescription } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import type { CSSProperties, ReactNode } from "react"
import { type CurrentProviders, MODEL_LIMITS, ReasoningLevels } from "./facts"

type Side = "left" | "right"
type Pair<T> = readonly [T, T]

const BENCHMARK_ROW_CLASS =
    "grid grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)] sm:gap-6"

// One fact about both models: its name down the middle, each model's answer beside it. On
// phones the name goes above, so the answers keep half the screen each.
function Row({ label, children }: { label: ReactNode; children: Pair<ReactNode> }) {
    return (
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)] sm:items-center">
            <div className="col-span-2 text-center font-medium text-sm sm:order-2 sm:col-span-1">
                {label}
            </div>
            <div className="min-w-0 text-right sm:order-1">{children[0]}</div>
            <div className="min-w-0 sm:order-3">{children[1]}</div>
        </div>
    )
}

// The better score keeps the benchmark's color and the other goes grey. Scores that read the
// same both keep it.
function Benchmarks({ models }: { models: Pair<DisplayModel> }) {
    const left = useModelBenchmarks(models[0])
    const right = useModelBenchmarks(models[1])
    const isLoading = left.isLoading || right.isLoading
    const rows = compareBenchmarks(left.benchmarks, right.benchmarks)

    const ring = ({ scores }: BenchmarkComparison, side: 0 | 1) => {
        const own = scores[side]
        const other = scores[1 - side]
        const alignment = side === 0 ? "justify-self-end" : "justify-self-start"
        if (!own) {
            return <p className={cn("text-muted-foreground text-xs", alignment)}>Not scored</p>
        }
        return (
            <div
                className={alignment}
                style={
                    other && own.displayValue !== other.displayValue && own.value < other.value
                        ? ({ "--benchmark-color": "var(--muted-foreground)" } as CSSProperties)
                        : undefined
                }
            >
                <BenchmarkRing
                    value={own.value}
                    label={own.displayValue}
                    className={cn("size-16", own.value > 100 ? "text-lg" : "text-xs")}
                />
            </div>
        )
    }

    return (
        <section>
            <div className="flex flex-wrap items-baseline justify-center gap-x-2">
                <h4 className="font-semibold text-base">Benchmark Performance</h4>
                {rows.length > 0 && <BenchmarkSourceLink />}
            </div>
            <div className={cn("mt-3 space-y-4 p-4 sm:p-5", SPOTLIGHT_CARD_CLASS)}>
                {isLoading ? (
                    ["intelligence", "coding", "agentic"].map((key) => (
                        <div key={key} className={BENCHMARK_ROW_CLASS}>
                            <Skeleton className="size-16 justify-self-end rounded-full" />
                            <div className="flex flex-col items-center gap-2">
                                <Skeleton className="h-4 w-20 rounded-[var(--radius-sm)]" />
                                <Skeleton className="h-3 w-24 rounded-[var(--radius-sm)]" />
                            </div>
                            <Skeleton className="size-16 rounded-full" />
                        </div>
                    ))
                ) : rows.length === 0 ? (
                    <p className="text-center text-muted-foreground text-sm">
                        Benchmarks unavailable for these models
                    </p>
                ) : (
                    rows.map((row) => {
                        const Icon = BENCHMARK_ICONS[row.key]
                        return (
                            <div
                                key={`${row.key}-${row.label}`}
                                className={cn(BENCHMARK_ROW_CLASS, "min-h-16")}
                                style={
                                    {
                                        "--benchmark-color": BENCHMARK_CATEGORY_COLORS[row.key]
                                    } as CSSProperties
                                }
                            >
                                {ring(row, 0)}
                                <div className="text-center">
                                    <Icon className="mx-auto size-4 text-[var(--benchmark-color)]" />
                                    <p className="mt-1 font-medium text-sm">{row.title}</p>
                                    <p className="text-muted-foreground text-xs">{row.label}</p>
                                </div>
                                {ring(row, 1)}
                            </div>
                        )
                    })
                )}
            </div>
        </section>
    )
}

// A bar growing outward from the middle, as long as its share of the larger value.
function LimitBar({
    value,
    share,
    side,
    isBetter
}: {
    value: string
    share: number
    side: Side
    isBetter: boolean
}) {
    return (
        <div>
            <p
                className={cn(
                    "font-semibold tabular-nums",
                    isBetter ? "text-foreground" : "text-muted-foreground"
                )}
            >
                {value}
            </p>
            <div className="mt-1.5 h-2 overflow-hidden rounded-[var(--radius-sm)] bg-muted">
                <div
                    className={cn(
                        "h-full rounded-[var(--radius-sm)] transition-transform duration-500 ease-out",
                        isBetter ? "bg-primary" : "bg-muted-foreground/40"
                    )}
                    style={{
                        transform: `translateX(${(side === "left" ? 1 : -1) * (1 - share) * 100}%)`
                    }}
                />
            </div>
        </div>
    )
}

function Limits({ models }: { models: Pair<DisplayModel> }) {
    return (
        <section className="space-y-5">
            {MODEL_LIMITS.map(({ key, label, unit, lowerIsBetter, read, format }) => {
                const values = [read(models[0]), read(models[1])] as const
                const largest = Math.max(values[0] ?? 0, values[1] ?? 0)
                const bar = (own: number | undefined, other: number | undefined, side: Side) => {
                    // 1,000,000 and 1,048,576 both read as "1M", so neither is the better one.
                    const isEven =
                        own !== undefined && other !== undefined && format(own) === format(other)
                    return (
                        <LimitBar
                            value={own === undefined ? "Unknown" : format(own)}
                            share={isEven ? 1 : own && largest ? own / largest : 0}
                            side={side}
                            isBetter={
                                isEven ||
                                (own !== undefined &&
                                    (other === undefined ||
                                        (lowerIsBetter ? own < other : own > other)))
                            }
                        />
                    )
                }
                return (
                    <Row
                        key={key}
                        label={
                            <>
                                {label}
                                {unit && (
                                    <span className="block font-normal text-muted-foreground text-xs">
                                        {unit}
                                    </span>
                                )}
                            </>
                        }
                    >
                        {[bar(values[0], values[1], "left"), bar(values[1], values[0], "right")]}
                    </Row>
                )
            })}
        </section>
    )
}

// Every feature either model has, so one that's missing leaves a visible gap.
function Features({ models }: { models: Pair<DisplayModel> }) {
    const abilities = models.map(getModelAbilities)
    const all = [...new Set(abilities.flat())]
    if (all.length === 0) return null

    const chips = (own: string[], side: Side) => (
        <div className={cn("flex flex-wrap gap-2", side === "left" && "justify-end")}>
            {all.map((ability) => {
                const has = own.includes(ability)
                return (
                    <span
                        key={ability}
                        className={cn(
                            CHIP_CLASS,
                            has
                                ? CHIP_TINT_CLASS
                                : "border-[color-mix(in_oklab,var(--muted-foreground)_40%,transparent)] border-dashed text-muted-foreground line-through opacity-60"
                        )}
                        style={{ "--feature-color": FEATURE_COLORS[ability] } as CSSProperties}
                    >
                        {renderAbilityIcon(ability, "size-4 max-sm:hidden")}
                        {!has && <span className="sr-only">No </span>}
                        {getAbilityTooltip(ability)}
                    </span>
                )
            })}
        </div>
    )

    return <Row label="Features">{[chips(abilities[0], "left"), chips(abilities[1], "right")]}</Row>
}

export function SideBySide({
    models,
    currentProviders
}: {
    models: Pair<DisplayModel>
    currentProviders: CurrentProviders
}) {
    const facts = models.map((model) => getModelFacts(model, currentProviders))
    const details = (
        [
            ["Developer", "developer"],
            ["Provider", "provider"],
            ["Knowledge Cutoff", "knowledgeCutoff"],
            ["Added", "addedOn"]
        ] as const
    ).filter(([, key]) => facts.some((fact) => fact[key]))

    return (
        <div className="space-y-8">
            <div className="grid grid-cols-2 gap-x-6 text-muted-foreground text-sm leading-6 sm:gap-x-14">
                {models.map((model) => (
                    <p key={model.id}>{getModelShortDescription(model)}</p>
                ))}
            </div>
            <Benchmarks models={models} />
            <Limits models={models} />
            <Features models={models} />
            {models.some((model) => model.abilities.includes("reasoning")) && (
                <Row label="Reasoning Levels">
                    {[
                        <ReasoningLevels key="left" model={models[0]} className="justify-end" />,
                        <ReasoningLevels key="right" model={models[1]} />
                    ]}
                </Row>
            )}
            <section className="space-y-4">
                {details.map(([label, key]) => (
                    <Row key={key} label={label}>
                        {[
                            <p key="left" className="text-muted-foreground text-sm">
                                {facts[0][key] ?? "Unknown"}
                            </p>,
                            <p key="right" className="text-muted-foreground text-sm">
                                {facts[1][key] ?? "Unknown"}
                            </p>
                        ]}
                    </Row>
                ))}
            </section>
        </div>
    )
}
