import { v } from "convex/values"
import { ModelRoutingMetadata } from "./model_routing"

export const ModelProviderMetadata = v.object({
    provider: v.literal("openrouter"),
    providerModelId: v.string(),
    // Catalog details used to prefill custom OpenRouter models in Settings.
    name: v.optional(v.string()),
    // OpenRouter's description preview; its API only serves a truncated version.
    description: v.optional(v.string()),
    inputModalities: v.optional(v.array(v.string())),
    outputModalities: v.optional(v.array(v.string())),
    supportedParameters: v.optional(v.array(v.string())),
    // Set on "~vendor/...-latest" aliases, whose target model changes over time.
    aliasOf: v.optional(v.string()),
    // OpenRouter's announced removal date, when one is scheduled.
    expirationDate: v.optional(v.string()),
    // Endpoints currently serving the model; 0 for aliases, routers, and abandoned models.
    providerCount: v.optional(v.number()),
    // When the model left OpenRouter's catalog. Rows are kept so custom models that point
    // at it can say why they stopped working; a model that returns clears this.
    removedAt: v.optional(v.number()),
    reasoning: v.optional(
        v.object({
            mandatory: v.optional(v.boolean()),
            supportedEfforts: v.optional(v.array(v.string())),
            defaultEffort: v.optional(v.string())
        })
    ),
    contextLength: v.optional(v.number()),
    maxCompletionTokens: v.optional(v.number()),
    knowledgeCutoff: v.optional(v.string()),
    inputUsdPer1MTokens: v.optional(v.number()),
    outputUsdPer1MTokens: v.optional(v.number()),
    pricingProvider: v.optional(v.string()),
    routing: v.optional(ModelRoutingMetadata),
    // Scores from OpenRouter's benchmarks feed; see lib/openrouter_benchmarks.
    benchmarks: v.optional(
        v.object({
            intelligenceIndex: v.optional(v.number()),
            codingIndex: v.optional(v.number()),
            agenticIndex: v.optional(v.number()),
            gpqaDiamond: v.optional(v.number()),
            tauBenchAirline: v.optional(v.number()),
            codeElo: v.optional(v.number()),
            asOf: v.number()
        })
    ),
    fetchedAt: v.number(),
    source: v.literal("openrouter")
})

// Compact overlay subset of ModelProviderMetadata used by getSharedModels and getUserRegistry.
export const SharedModelMetadataOverlayEntry = v.object({
    contextLength: v.optional(v.number()),
    maxCompletionTokens: v.optional(v.number()),
    knowledgeCutoff: v.optional(v.string()),
    inputUsdPer1MTokens: v.optional(v.number()),
    outputUsdPer1MTokens: v.optional(v.number()),
    routing: v.optional(ModelRoutingMetadata),
    fetchedAt: v.number()
})

// Single-document snapshot of overlay metadata for built-in shared models so chat turns and
// getSharedModels don't read 100+ full catalog rows or re-run across sync batches.
export const SharedModelMetadataSnapshot = v.object({
    provider: v.literal("openrouter"),
    models: v.record(v.string(), SharedModelMetadataOverlayEntry),
    updatedAt: v.number()
})
