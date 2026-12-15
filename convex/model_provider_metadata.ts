import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import { action, internalMutation, internalQuery, query } from "./_generated/server"
import { getUserIdentity } from "./lib/identity"
import {
    OLLAMA_PROVIDER_ID,
    type OllamaModelEntry,
    fetchOllamaModels,
    isOllamaRequestError
} from "./lib/ollama"
import {
    areModelProviderMetadataRowsEqual,
    areSharedModelMetadataMapsEqual,
    type SharedModelMetadataOverlay,
    toSharedModelMetadataOverlayEntry
} from "./lib/model_provider_metadata_diff"
import { MODELS_SHARED, getOpenRouterProviderModelId } from "./lib/models"
import { compactRoutingMetadata } from "./lib/model_routing_metadata"
import { toOpenRouterCatalogEntries } from "./lib/openrouter_catalog"
import { ModelProviderMetadata } from "./schema/model_provider_metadata"

export const getOpenRouterModelMetadataInternal = internalQuery({
    args: {
        providerModelIds: v.array(v.string())
    },
    handler: async (ctx, args) => {
        const uniqueIds = Array.from(new Set(args.providerModelIds.filter(Boolean)))
        const result: Record<string, unknown> = {}
        await Promise.all(
            uniqueIds.map(async (providerModelId) => {
                const metadata = await ctx.db
                    .query("modelProviderMetadata")
                    .withIndex("byProviderModel", (q) =>
                        q.eq("provider", "openrouter").eq("providerModelId", providerModelId)
                    )
                    .first()

                if (metadata) {
                    result[providerModelId] = metadata
                }
            })
        )

        return result
    }
})

export const upsertOpenRouterModelMetadataInternal = internalMutation({
    args: {
        models: v.array(ModelProviderMetadata)
    },
    handler: async (ctx, args) => {
        let upserted = 0
        for (const model of args.models) {
            const compactModel = {
                ...model,
                ...(model.routing ? { routing: compactRoutingMetadata(model.routing) } : {})
            }
            const existing = await ctx.db
                .query("modelProviderMetadata")
                .withIndex("byProviderModel", (q) =>
                    q.eq("provider", "openrouter").eq("providerModelId", model.providerModelId)
                )
                .first()

            if (existing) {
                const routing =
                    existing.routing || compactModel.routing
                        ? compactRoutingMetadata({ ...existing.routing, ...compactModel.routing })
                        : undefined
                const nextRow = {
                    ...compactModel,
                    ...(routing ? { routing } : {}),
                    // A count that couldn't be fetched this time keeps the last known one.
                    providerCount: compactModel.providerCount ?? existing.providerCount,
                    // Likewise for scores when the benchmarks feed couldn't be read.
                    ...(compactModel.benchmarks || existing.benchmarks
                        ? { benchmarks: compactModel.benchmarks ?? existing.benchmarks }
                        : {})
                }
                if (areModelProviderMetadataRowsEqual(existing, nextRow)) {
                    continue
                }
                await ctx.db.replace(existing._id, nextRow)
                upserted += 1
            } else {
                await ctx.db.insert("modelProviderMetadata", compactModel)
                upserted += 1
            }
        }

        return {
            upserted
        }
    }
})

// Builds the single-document overlay snapshot for built-in shared models once per sync,
// skipping writes when no overlay fields changed so open clients aren't re-invalidated.
export const syncSharedOpenRouterMetadataSnapshotInternal = internalMutation({
    args: {
        updatedAt: v.number()
    },
    handler: async (ctx, args) => {
        const providerModelIds = Array.from(
            new Set(
                MODELS_SHARED.map(getOpenRouterProviderModelId).filter((id): id is string =>
                    Boolean(id)
                )
            )
        )
        const rows = await Promise.all(
            providerModelIds.map(async (providerModelId) => {
                const row = await ctx.db
                    .query("modelProviderMetadata")
                    .withIndex("byProviderModel", (q) =>
                        q.eq("provider", "openrouter").eq("providerModelId", providerModelId)
                    )
                    .first()
                return row
                    ? ([providerModelId, toSharedModelMetadataOverlayEntry(row)] as const)
                    : null
            })
        )

        const nextModels: Record<string, SharedModelMetadataOverlay> = {}
        for (const entry of rows) {
            if (!entry) continue
            nextModels[entry[0]] = entry[1]
        }

        const existing = await ctx.db
            .query("sharedModelMetadataSnapshots")
            .withIndex("byProvider", (q) => q.eq("provider", "openrouter"))
            .first()

        if (existing && areSharedModelMetadataMapsEqual(existing.models, nextModels)) {
            return { updated: false, count: Object.keys(nextModels).length }
        }

        const nextSnapshot = {
            provider: "openrouter" as const,
            models: nextModels,
            updatedAt: args.updatedAt
        }
        if (existing) {
            await ctx.db.replace(existing._id, nextSnapshot)
        } else {
            await ctx.db.insert("sharedModelMetadataSnapshots", nextSnapshot)
        }

        return { updated: true, count: Object.keys(nextModels).length }
    }
})

// Benchmark scores for one OpenRouter model, for the model picker's detail panel.
export const getOpenRouterModelBenchmarks = query({
    args: { providerModelId: v.string() },
    handler: async (ctx, args) => {
        const metadata = await ctx.db
            .query("modelProviderMetadata")
            .withIndex("byProviderModel", (q) =>
                q.eq("provider", "openrouter").eq("providerModelId", args.providerModelId)
            )
            .first()

        return metadata?.benchmarks ?? null
    }
})

// Marks rows for models missing from the latest full catalog. Runs after the upserts, which
// replace present rows and so clear any earlier removedAt.
export const markRemovedOpenRouterModelsInternal = internalMutation({
    args: {
        presentModelIds: v.array(v.string()),
        removedAt: v.number()
    },
    handler: async (ctx, args) => {
        const present = new Set(args.presentModelIds)
        const rows = await ctx.db
            .query("modelProviderMetadata")
            .withIndex("byProviderModel", (q) => q.eq("provider", "openrouter"))
            .collect()

        let marked = 0
        for (const row of rows) {
            if (present.has(row.providerModelId) || row.removedAt) continue
            await ctx.db.patch(row._id, { removedAt: args.removedAt })
            marked += 1
        }

        return { marked }
    }
})

// Slim OpenRouter catalog for prefilling custom models in Settings. The sync stores
// every catalog entry, not just built-ins.
export const listOpenRouterCatalog = query({
    args: {},
    handler: async (ctx) => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) return []

        const rows = await ctx.db
            .query("modelProviderMetadata")
            .withIndex("byProviderModel", (q) => q.eq("provider", "openrouter"))
            .collect()

        return toOpenRouterCatalogEntries(rows)
    }
})

// The models on the user's Ollama server, for the model picker to fill in their defaults.
export const listOllamaModels = action({
    args: {},
    handler: async (ctx): Promise<OllamaModelEntry[]> => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) throw new ConvexError("Sign in to list Ollama models")

        const registry = await ctx.runQuery(internal.settings.getUserRegistryInternal, {
            userId: user.id
        })
        const provider = registry.providers[OLLAMA_PROVIDER_ID]
        if (!provider?.endpoint || provider.apiMode !== "ollama") {
            throw new ConvexError("Connect your Ollama server first")
        }

        try {
            return await fetchOllamaModels(provider.endpoint, provider.key || undefined)
        } catch (error) {
            if (isOllamaRequestError(error)) throw new ConvexError(error.message)
            throw error
        }
    }
})
