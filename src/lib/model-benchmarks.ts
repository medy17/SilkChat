import type { ModelBenchmarks } from "@/convex/lib/openrouter_benchmarks"

export type ModelBenchmarkCard = {
    key: "intelligence" | "coding" | "agentic"
    title: string
    value: number
    displayValue: string
    subtitle: string
    breakdownLabel?: string
    breakdownValue?: string
}

// Every score comes through OpenRouter's benchmarks feed, which asks for the original
// source to be named alongside it.
export const BENCHMARK_SOURCE = {
    label: "OpenRouter",
    url: "https://openrouter.ai/rankings"
}

type Score = { label: string; value: number; displayValue: string }

const percent = (label: string, value: number | undefined): Score | undefined =>
    value === undefined ? undefined : { label, value, displayValue: `${value.toFixed(1)}%` }

const accuracy = (label: string, value: number | undefined) =>
    percent(label, value === undefined ? undefined : value * 100)

const elo = (label: string, value: number | undefined): Score | undefined =>
    value === undefined ? undefined : { label, value, displayValue: `${Math.round(value)}` }

type BenchmarkSlot = {
    key: ModelBenchmarkCard["key"]
    title: string
    index: Score | undefined
    benchmark: Score | undefined
}

const buildBenchmarkSlots = (benchmarks: ModelBenchmarks | null): BenchmarkSlot[] => {
    if (!benchmarks) return []

    return [
        {
            key: "intelligence",
            title: "Intelligence",
            index: percent("Artificial Analysis", benchmarks.intelligenceIndex),
            benchmark: accuracy("GPQA Diamond", benchmarks.gpqaDiamond)
        },
        {
            key: "coding",
            title: "Coding",
            index: percent("Artificial Analysis", benchmarks.codingIndex),
            benchmark: elo("Design Arena Code Elo", benchmarks.codeElo)
        },
        {
            key: "agentic",
            title: "Agentic",
            index: percent("Artificial Analysis", benchmarks.agenticIndex),
            benchmark: accuracy("τ²-Bench Airline", benchmarks.tauBenchAirline)
        }
    ]
}

// Each slot leads with its Artificial Analysis index and lists a single benchmark under
// it. A model without the index leads with that benchmark instead.
export const buildBenchmarkCards = (benchmarks: ModelBenchmarks | null): ModelBenchmarkCard[] =>
    buildBenchmarkSlots(benchmarks).flatMap(({ key, title, index, benchmark }) => {
        const headline = index ?? benchmark
        if (!headline) return []

        return [
            {
                key,
                title,
                value: headline.value,
                displayValue: headline.displayValue,
                subtitle: headline.label,
                ...(index && benchmark
                    ? { breakdownLabel: benchmark.label, breakdownValue: benchmark.displayValue }
                    : {})
            }
        ]
    })

export type BenchmarkComparison = {
    key: ModelBenchmarkCard["key"]
    title: string
    label: string
    scores: [Score | undefined, Score | undefined]
}

// Two models' scores, one row per test so a row never sets different tests against each other.
// A test only one model has taken is listed when the pair has none in common for that slot.
export const compareBenchmarks = (
    left: ModelBenchmarks | null,
    right: ModelBenchmarks | null
): BenchmarkComparison[] => {
    const leftSlots = buildBenchmarkSlots(left)
    const rightSlots = buildBenchmarkSlots(right)

    return (["intelligence", "coding", "agentic"] as const).flatMap((key) => {
        const a = leftSlots.find((slot) => slot.key === key)
        const b = rightSlots.find((slot) => slot.key === key)
        const rows = (["index", "benchmark"] as const).flatMap((test) => {
            const scores: BenchmarkComparison["scores"] = [a?.[test], b?.[test]]
            const score = scores[0] ?? scores[1]
            const title = (a ?? b)?.title
            return score && title ? [{ key, title, label: score.label, scores }] : []
        })
        const shared = rows.filter(({ scores }) => scores[0] && scores[1])
        return shared.length > 0 ? shared : rows
    })
}
