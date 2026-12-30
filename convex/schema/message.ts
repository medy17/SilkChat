import { v } from "convex/values"
import { MessagePart } from "./parts"
import { ABILITIES } from "@/lib/tool-abilities"
import { VisualSelection } from "./visuals"

export const GenerationConfig = v.object({
    modelId: v.string(),
    reasoningEffort: v.union(
        v.literal("off"),
        v.literal("minimal"),
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("xhigh"),
        v.literal("max")
    ),
    enabledTools: v.array(v.union(...ABILITIES.map((id) => v.literal(id)))),
    autoSelectTools: v.boolean(),
    toolCallLimitPerTurn: v.optional(v.number()),
    resolvedToolCallLimitPerTurn: v.optional(v.number()),
    resolvedTools: v.optional(v.array(v.union(...ABILITIES.map((id) => v.literal(id)))))
})

export const ImportedMessageMetadata = v.object({
    visualSelections: v.optional(v.array(VisualSelection)),
    visualStatus: v.optional(
        v.union(v.literal("pending"), v.literal("ready"), v.literal("failed"))
    ),
    modelId: v.optional(v.string()),
    modelName: v.optional(v.string()),
    displayProvider: v.optional(v.string()),
    runtimeProvider: v.optional(v.string()),
    reasoningEffort: v.optional(
        v.union(
            v.literal("off"),
            v.literal("minimal"),
            v.literal("low"),
            v.literal("medium"),
            v.literal("high"),
            v.literal("xhigh"),
            v.literal("max")
        )
    ),
    promptTokens: v.optional(v.number()),
    completionTokens: v.optional(v.number()),
    reasoningTokens: v.optional(v.number()),
    totalTokens: v.optional(v.number()),
    estimatedCostUsd: v.optional(v.number()),
    estimatedPromptCostUsd: v.optional(v.number()),
    estimatedCompletionCostUsd: v.optional(v.number()),
    serverDurationMs: v.optional(v.number()),
    timeToFirstVisibleMs: v.optional(v.number()),
    creditProviderSource: v.optional(
        v.union(
            v.literal("internal"),
            v.literal("byok"),
            v.literal("openrouter"),
            v.literal("custom"),
            v.literal("unknown")
        )
    ),
    creditBucket: v.optional(v.union(v.literal("basic"), v.literal("pro"), v.literal("none"))),
    creditFeature: v.optional(v.union(v.literal("chat"), v.literal("image"), v.literal("tool"))),
    creditUnits: v.optional(v.number()),
    creditCounted: v.optional(v.boolean())
})

// Only the server records these. Each outcome stays with the first turn that saw it.
export const CardUpdate = v.object({
    cardId: v.string(),
    kind: v.union(v.literal("silkscreen"), v.literal("memory"), v.literal("computer")),
    status: v.string(),
    error: v.optional(v.string()),
    completedAt: v.optional(v.string()),
    memoryId: v.optional(v.string()),
    submittedSettings: v.optional(
        v.object({
            modelId: v.string(),
            aspectRatio: v.string(),
            resolution: v.optional(v.string()),
            variants: v.number(),
            transparentBackground: v.boolean()
        })
    ),
    jobIds: v.optional(v.array(v.string())),
    generatedImageIds: v.optional(v.array(v.string())),
    variants: v.optional(
        v.array(
            v.object({
                variantIndex: v.number(),
                status: v.string(),
                error: v.optional(v.string())
            })
        )
    ),
    assets: v.optional(
        v.array(
            v.object({
                generatedImageId: v.id("generatedImages"),
                storageKey: v.string(),
                variantIndex: v.optional(v.number()),
                referenceId: v.string()
            })
        )
    )
})

export const MessageMetadata = v.object({
    cardUpdates: v.optional(v.array(CardUpdate)),
    ...ImportedMessageMetadata.fields,
    generationConfig: v.optional(GenerationConfig),
    // See ContextAnchor in convex/lib/context_limits.ts.
    contextAnchor: v.optional(
        v.object({ inputTokens: v.number(), systemTokens: v.optional(v.number()) })
    ),
    contextRouting: v.optional(
        v.object({
            mode: v.literal("byok_fallback"),
            reason: v.union(v.literal("message"), v.literal("thread")),
            limitType: v.literal("hosted"),
            estimatedTokens: v.number(),
            limitTokens: v.number()
        })
    )
})

export const HTTPAIMessage = v.object({
    messageId: v.optional(v.string()),
    role: v.union(
        v.literal("user"),
        v.literal("assistant"),
        v.literal("system")
        // v.literal("data")
    ),
    content: v.optional(v.string()),
    parts: v.array(MessagePart)
})

export const AIMessage = v.object({
    messageId: v.string(),
    role: v.union(
        v.literal("user"),
        v.literal("assistant"),
        v.literal("system")
        // v.literal("data")
    ),
    parts: v.array(MessagePart),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: MessageMetadata
})

export const Message = v.object({
    generationStreamId: v.optional(v.id("streams")),
    threadId: v.id("threads"),
    messageId: v.string(),
    role: v.union(v.literal("user"), v.literal("assistant"), v.literal("system")),
    parts: v.array(MessagePart),
    createdAt: v.number(),
    updatedAt: v.number(),
    metadata: MessageMetadata
})
