import type { Infer } from "convex/values"
import type {
    ModelProviderMetadata,
    SharedModelMetadataOverlayEntry
} from "../schema/model_provider_metadata"
import type { ModelRoutingMetadata } from "../schema/model_routing"
import { compactRoutingMetadata } from "./model_routing_metadata"

export type ModelProviderMetadataValue = Infer<typeof ModelProviderMetadata>
export type SharedModelMetadataOverlay = Infer<typeof SharedModelMetadataOverlayEntry>

const stripRoutingTimestamps = (routing: ModelRoutingMetadata | undefined) => {
    if (!routing) return undefined

    const stripped: Record<string, unknown> = {}
    for (const [mode, summary] of Object.entries(routing)) {
        if (!summary) continue
        const { fetchedAt: _fetchedAt, ...rest } = summary
        stripped[mode] = rest
    }
    return stripped
}

const stripMetadataTimestamps = (row: Record<string, unknown>) => {
    const {
        _id: _systemId,
        _creationTime: _systemCreationTime,
        fetchedAt: _fetchedAt,
        routing,
        benchmarks,
        ...rest
    } = row

    const normalized: Record<string, unknown> = { ...rest }
    if (routing && typeof routing === "object") {
        normalized.routing = stripRoutingTimestamps(routing as ModelRoutingMetadata)
    }
    if (benchmarks && typeof benchmarks === "object") {
        const { asOf: _asOf, ...benchmarkScores } = benchmarks as Record<string, unknown>
        normalized.benchmarks = benchmarkScores
    }
    return normalized
}

const stripOverlayTimestamps = (entry: SharedModelMetadataOverlay) => {
    const { fetchedAt: _fetchedAt, routing, ...rest } = entry
    return {
        ...rest,
        ...(routing ? { routing: stripRoutingTimestamps(routing) } : {})
    }
}

const deepEqualIgnoringUndefined = (left: unknown, right: unknown): boolean => {
    if (Object.is(left, right)) return true
    if (typeof left !== typeof right || left === null || right === null) return false

    if (Array.isArray(left) || Array.isArray(right)) {
        if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
            return false
        }
        for (let index = 0; index < left.length; index++) {
            if (!deepEqualIgnoringUndefined(left[index], right[index])) return false
        }
        return true
    }

    if (typeof left === "object") {
        const leftObj = left as Record<string, unknown>
        const rightObj = right as Record<string, unknown>
        const leftKeys = Object.keys(leftObj).filter((key) => leftObj[key] !== undefined)
        const rightKeys = Object.keys(rightObj).filter((key) => rightObj[key] !== undefined)
        if (leftKeys.length !== rightKeys.length) return false
        for (const key of leftKeys) {
            if (!(key in rightObj) || rightObj[key] === undefined) return false
            if (!deepEqualIgnoringUndefined(leftObj[key], rightObj[key])) return false
        }
        return true
    }

    return false
}

/**
 * Compares two `modelProviderMetadata` rows while ignoring sync-only timestamps
 * (`fetchedAt`, `routing.*.fetchedAt`, `benchmarks.asOf`). Any real field change —
 * including clearing `removedAt` or compacting legacy `routing.*.endpoints` — returns false.
 */
export const areModelProviderMetadataRowsEqual = (
    existing: Record<string, unknown>,
    candidate: Record<string, unknown>
): boolean =>
    deepEqualIgnoringUndefined(
        stripMetadataTimestamps(existing),
        stripMetadataTimestamps(candidate)
    )

export const toSharedModelMetadataOverlayEntry = (
    row: Pick<
        ModelProviderMetadataValue,
        | "contextLength"
        | "maxCompletionTokens"
        | "knowledgeCutoff"
        | "inputUsdPer1MTokens"
        | "outputUsdPer1MTokens"
        | "routing"
        | "fetchedAt"
    >
): SharedModelMetadataOverlay => {
    const routing = compactRoutingMetadata(row.routing)
    return {
        ...(row.contextLength !== undefined ? { contextLength: row.contextLength } : {}),
        ...(row.maxCompletionTokens !== undefined
            ? { maxCompletionTokens: row.maxCompletionTokens }
            : {}),
        ...(row.knowledgeCutoff !== undefined ? { knowledgeCutoff: row.knowledgeCutoff } : {}),
        ...(row.inputUsdPer1MTokens !== undefined
            ? { inputUsdPer1MTokens: row.inputUsdPer1MTokens }
            : {}),
        ...(row.outputUsdPer1MTokens !== undefined
            ? { outputUsdPer1MTokens: row.outputUsdPer1MTokens }
            : {}),
        ...(routing !== undefined ? { routing } : {}),
        fetchedAt: row.fetchedAt
    }
}

export const areSharedModelMetadataMapsEqual = (
    existingModels: Record<string, SharedModelMetadataOverlay>,
    nextModels: Record<string, SharedModelMetadataOverlay>
): boolean => {
    const existingKeys = Object.keys(existingModels)
    const nextKeys = Object.keys(nextModels)
    if (existingKeys.length !== nextKeys.length) return false

    for (const key of existingKeys) {
        const nextEntry = nextModels[key]
        if (!nextEntry) return false
        if (
            !deepEqualIgnoringUndefined(
                stripOverlayTimestamps(existingModels[key]),
                stripOverlayTimestamps(nextEntry)
            )
        ) {
            return false
        }
    }

    return true
}
