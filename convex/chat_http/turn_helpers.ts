import { isReferentialVisualSelection } from "../../src/lib/visual-selections"
import { ChatError } from "@/lib/errors"
import type { ReasoningEffort } from "@/lib/model-store"
import type { OpenRouterProviderOptions } from "@openrouter/ai-sdk-provider"
import type { Infer } from "convex/values"
import { internal } from "../_generated/api"
import type { Id } from "../_generated/dataModel"
import type { ActionCtx } from "../_generated/server"
import { r2 } from "../attachments"
import {
    type PreparedImageReference,
    getReferenceSourceForKey
} from "../lib/image_generation/shared"
import type { getOpenRouterRouting } from "../lib/model_routing"
import { type CoreProvider, MODELS_SHARED, type SharedModel } from "../lib/models"
import {
    getAllowedReasoningEffortsForModel as getSharedAllowedReasoningEffortsForModel,
    getNearestReasoningEffort,
    resolveReasoningEffortForModel
} from "../lib/models/reasoning"
import { type ChatSkill, getChatSkillFileKey } from "../lib/thread_skills"
import type { AbilityId, ResolvedToolAvailabilityMap, ToolFundingSource } from "../lib/toolkit"
import { isConfirmationCard } from "../lib/confirmation_cards"
import { PREPARE_IMAGE_GENERATION_TOOL_NAME } from "../lib/tools/image_generation"
import type { Message } from "../schema/message"
import type { ReadSkillFile } from "./skills/custom"

export type StoredMessage = Infer<typeof Message>

export type ContextRoutingMetadata = {
    mode: "byok_fallback"
    reason: "message" | "thread"
    limitType: "hosted"
    estimatedTokens: number
    limitTokens: number
}

export type OpenRouterRequestProviderOptions = OpenRouterProviderOptions & {
    provider?: {
        only?: string[]
        allow_fallbacks?: boolean
        require_parameters: boolean
    }
    session_id?: string
    verbosity?: "low" | "medium" | "high"
    plugins?: Array<{
        id: string
        pdf?: {
            engine: string
        }
    }>
}

export const OPENROUTER_ONLY_REASONING_CONTROL_MODEL_IDS = new Set(["grok-4.3"])

const normalizeDisplayProvider = (providerId: string | undefined) => {
    switch (providerId) {
        case "x-ai":
            return "xai"
        case "google":
        case "openai":
        case "anthropic":
        case "xai":
        case "fal":
        case "openrouter":
            return providerId
        default:
            return providerId
    }
}

export const resolveDisplayProvider = (
    modelId: string,
    runtimeProvider: CoreProvider | "openrouter" | "custom" | "unknown"
) => {
    if (runtimeProvider === "custom" || runtimeProvider === "unknown") {
        return undefined
    }

    const sharedModel = MODELS_SHARED.find((candidate) => candidate.id === modelId)
    if (!sharedModel) {
        return normalizeDisplayProvider(runtimeProvider)
    }

    if (sharedModel.customIcon) {
        return normalizeDisplayProvider(sharedModel.customIcon)
    }

    const providerAdapter = sharedModel.adapters.find((adapter) => {
        const providerId = adapter.split(":")[0]
        return providerId.startsWith("i3-") || providerId === "openrouter" || providerId === "xai"
    })

    if (providerAdapter) {
        const [providerId, providerModelId] = providerAdapter.split(":")
        if (providerId === "openrouter") {
            return normalizeDisplayProvider(providerModelId.split("/")[0])
        }

        if (providerId.startsWith("i3-")) {
            return normalizeDisplayProvider(providerId.slice(3))
        }

        return normalizeDisplayProvider(providerId)
    }

    return normalizeDisplayProvider(runtimeProvider)
}

export const resolveModelCreditCharge = (modelType: string, providerSource: string) => ({
    feature: modelType === "image" ? ("image" as const) : ("chat" as const),
    counted: providerSource === "internal"
})

export const buildOpenRouterProviderOptions = (
    modelId: string,
    routing: ReturnType<typeof getOpenRouterRouting>,
    reasoningEffort: ReasoningEffort,
    supportsEffortControl = false,
    supportsReasoningToggle = false,
    supportsReasoning = false,
    sessionId?: string
): OpenRouterProviderOptions => {
    const options: OpenRouterRequestProviderOptions = {}
    const isGoogleModel = modelId.startsWith("gemini-")
    const shouldForceReasoningForVariant =
        modelId.endsWith("-reasoning") || modelId.endsWith("-thinking")
    const isAlwaysOnReasoningModel = supportsReasoning && !supportsReasoningToggle

    if (isGoogleModel) {
        options.plugins = [
            {
                id: "file-parser",
                pdf: {
                    engine: "native"
                }
            }
        ]
    }

    const baseProviderConfig = routing
    const applySessionId = () => {
        if (!sessionId) return
        options.session_id = sessionId
    }

    if (reasoningEffort === "off" && supportsReasoningToggle) {
        options.reasoning = {
            enabled: false,
            exclude: true,
            effort: "none"
        }
        options.provider = baseProviderConfig
        applySessionId()
        return options
    }

    if (
        (supportsReasoningToggle || isAlwaysOnReasoningModel) &&
        !supportsEffortControl &&
        !shouldForceReasoningForVariant
    ) {
        options.reasoning = {
            enabled: true
        } as OpenRouterRequestProviderOptions["reasoning"]
        options.provider = baseProviderConfig
        applySessionId()
        return options
    }

    if (!supportsEffortControl && !shouldForceReasoningForVariant) {
        options.provider = baseProviderConfig
        applySessionId()
        return options
    }

    type OpenRouterEffort = Extract<
        NonNullable<OpenRouterRequestProviderOptions["reasoning"]>,
        { effort: unknown }
    >["effort"]
    options.reasoning = {
        enabled: true,
        effort: (reasoningEffort === "off" ? "medium" : reasoningEffort) as OpenRouterEffort
    }
    options.provider = baseProviderConfig
    applySessionId()

    return options
}

export const resolveEffectiveReasoningEffort = (
    modelId: string,
    selectedModel: SharedModel | null | undefined,
    requestedReasoningEffort?: ReasoningEffort,
    supportsEffortControl = false
): ReasoningEffort => {
    const reasoningEffort = requestedReasoningEffort ?? "medium"
    const isForcedReasoningVariant = modelId.endsWith("-reasoning") || modelId.endsWith("-thinking")
    const allowedReasoningEfforts = getSharedAllowedReasoningEffortsForModel(selectedModel)
    const supportsReasoningToggle = allowedReasoningEfforts.includes("off")
    const supportsReasoning = allowedReasoningEfforts.length > 0
    const isToggleOnlyReasoningModel = supportsReasoningToggle && !supportsEffortControl
    const isAlwaysOnReasoningModel = supportsReasoning && !supportsReasoningToggle

    if (isForcedReasoningVariant && reasoningEffort === "off") {
        return supportsEffortControl ? "low" : "medium"
    }

    if (isAlwaysOnReasoningModel) {
        return (
            resolveReasoningEffortForModel(selectedModel, requestedReasoningEffort) ??
            (supportsEffortControl ? "low" : "medium")
        )
    }

    if (isToggleOnlyReasoningModel) {
        return reasoningEffort === "off" ? "off" : "medium"
    }

    if (supportsReasoning && !allowedReasoningEfforts.includes(reasoningEffort)) {
        return (
            getNearestReasoningEffort(reasoningEffort, allowedReasoningEfforts) ?? reasoningEffort
        )
    }

    return reasoningEffort
}

export const fetchStoredText = async (key: string) => {
    const response = await fetch(await r2.getUrl(key))
    if (!response.ok) throw new Error(`Failed to fetch stored file: ${key}`)
    return await response.text()
}

export const createSkillFileReader = (chatSkills: ChatSkill[]): ReadSkillFile => {
    const skillFileReads = new Map<string, Promise<string>>()
    return (skill, path) => {
        const chatSkill = chatSkills.find((candidate) => candidate.slug === skill.slug)
        if (!chatSkill) return Promise.reject(new Error("Skill unavailable"))
        const key = getChatSkillFileKey(chatSkill, path)
        const pending =
            skillFileReads.get(key) ?? fetchStoredText(key).catch(() => fetchStoredText(key))
        skillFileReads.set(key, pending)
        pending.catch(() => skillFileReads.delete(key))
        return pending
    }
}

export const extractReferenceKey = (value: string): string | null => {
    if (getReferenceSourceForKey(value)) return value
    if (value.startsWith("data:")) return null

    try {
        const parsed = new URL(value)
        const queryKey = parsed.searchParams.get("key")
        if (queryKey && getReferenceSourceForKey(queryKey)) return queryKey

        const decodedPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
        for (const prefix of ["attachments/", "generations/", "references/", "image-search/"]) {
            const prefixIndex = decodedPath.indexOf(prefix)
            if (prefixIndex !== -1) return decodedPath.slice(prefixIndex)
        }
    } catch {
        return null
    }

    return null
}

const getFileLabelFromKey = (key: string, fallback: string) => {
    const lastSegment = key.split("/").pop()?.trim()
    if (!lastSegment) return fallback
    const withoutPrefix = lastSegment.replace(/^\d+-[0-9a-f-]+-/i, "")
    return withoutPrefix || fallback
}

export const sortMessagesChronologically = (messages: StoredMessage[]) =>
    [...messages].sort((left, right) => {
        const createdDiff = left.createdAt - right.createdAt
        if (createdDiff !== 0) return createdDiff
        return left.messageId.localeCompare(right.messageId)
    })

export const buildPreparedImageReferences = (
    messages: StoredMessage[],
    userId: string
): PreparedImageReference[] => {
    const references: PreparedImageReference[] = []
    const seenKeys = new Set<string>()
    let assistantMessageIndex = 0
    let nextReference = 1
    const published = new Map<string, string>()
    for (const message of messages) {
        for (const update of message.metadata?.cardUpdates ?? []) {
            for (const asset of update.assets ?? [])
                published.set(asset.storageKey, asset.referenceId)
        }
    }

    const addReference = (reference: Omit<PreparedImageReference, "id">, stableId?: string) => {
        if (seenKeys.has(reference.key)) return
        seenKeys.add(reference.key)
        references.push({
            ...reference,
            id: stableId ?? `image_ref_${nextReference++}`
        })
    }

    for (const message of sortMessagesChronologically(messages)) {
        if (message.role === "assistant") assistantMessageIndex++
        for (const [blockIndex, selection] of (
            message.metadata?.visualSelections ?? []
        ).entries()) {
            if (!isReferentialVisualSelection(selection)) continue
            for (const [imageIndex, image] of selection.visuals.entries()) {
                if (!image.storageKey.startsWith(`image-search/${userId}/`)) continue
                const title = JSON.stringify(image.title.replace(/\s+/g, " ").trim().slice(0, 160))
                const source = JSON.stringify(
                    image.source.replace(/\s+/g, " ").trim().slice(0, 160)
                )
                addReference(
                    {
                        key: image.storageKey,
                        source: "reference_upload",
                        label: `Displayed in assistant message ${assistantMessageIndex}, visual ${blockIndex + 1}, image ${imageIndex + 1}: ${title} (${source})`,
                        mimeType: "image/webp"
                    },
                    image.id
                )
            }
        }

        for (const part of message.parts ?? []) {
            if (part.type === "file" && part.mimeType?.startsWith("image/")) {
                const key = extractReferenceKey(part.data)
                if (!key) continue
                const source = getReferenceSourceForKey(key)
                if (!source) continue
                addReference({
                    key,
                    source,
                    label: part.filename ?? getFileLabelFromKey(key, "Attached image"),
                    mimeType: part.mimeType
                })
                continue
            }

            if (
                part.type !== "tool-invocation" ||
                part.toolInvocation.toolName !== PREPARE_IMAGE_GENERATION_TOOL_NAME ||
                part.toolInvocation.state !== "result" ||
                typeof part.toolInvocation.result !== "object" ||
                part.toolInvocation.result === null
            ) {
                continue
            }

            const result = part.toolInvocation.result as {
                assets?: Array<{
                    storageKey?: string
                    imageUrl?: string
                    generatedImageId?: Id<"generatedImages">
                    variantIndex?: number
                }>
                submittedSettings?: {
                    aspectRatio: string
                    resolution?: string
                    variants: number
                    transparentBackground: boolean
                }
                modelName?: string
                aspectRatio?: string
                resolution?: string
                variants?: number
                transparentBackground?: boolean
            }
            const settings = result.submittedSettings ?? result
            const modelLabel = result.modelName ? `, ${result.modelName}` : ""
            const sizeLabel =
                settings.aspectRatio || settings.resolution
                    ? `, ${[settings.aspectRatio, settings.resolution].filter(Boolean).join(" ")}`
                    : ""
            const backgroundLabel = settings.transparentBackground ? ", transparent background" : ""
            const assets = result.assets ?? []
            const variantCount = Math.max(settings.variants ?? 1, assets.length, 1)

            for (const [assetIndex, asset] of assets.entries()) {
                const key = extractReferenceKey(asset.storageKey ?? asset.imageUrl ?? "")
                if (!key) continue
                const source = getReferenceSourceForKey(key)
                if (!source) continue
                const referenceId = published.get(key)
                // A webhook can finish after admission but before streaming. Expose
                // the image only once the matching update is in this branch.
                if (!referenceId && isConfirmationCard(part.toolInvocation.toolName, result))
                    continue
                const displayIndex = asset.variantIndex ?? assetIndex + 1
                const variantLabel =
                    variantCount > 1
                        ? `variant ${displayIndex} of ${variantCount}`
                        : `image ${displayIndex}`
                addReference(
                    {
                        key,
                        source,
                        generatedImageId: asset.generatedImageId,
                        label: `SilkScreen generation from assistant message ${assistantMessageIndex}, ${variantLabel}${modelLabel}${sizeLabel}${backgroundLabel}`,
                        mimeType: "image/png"
                    },
                    referenceId
                )
            }
        }
    }

    return references
}

export const getToolFundingSourceForAvailability = (
    toolName: string,
    toolAvailability: ResolvedToolAvailabilityMap
): ToolFundingSource => {
    if (toolName === "web_search") return toolAvailability.web_search.fundingSource
    if (
        toolName === "execute_code" ||
        toolName === "execute_math" ||
        toolName === "computer_run" ||
        toolName === "request_computer"
    ) {
        return toolAvailability.code_execution.fundingSource
    }
    if (toolName === "render_chart" || toolName === "render_network") {
        return toolAvailability.mathematical_instruments.fundingSource
    }
    if (
        toolName === "get_memory_profile" ||
        toolName === "add_memory" ||
        toolName === "update_memory" ||
        toolName === "forget_memory" ||
        toolName === "search_memories"
    ) {
        return toolAvailability.supermemory.fundingSource
    }
    return "none"
}

export const createGeneratedImageContextResolver = (
    ctx: Pick<ActionCtx, "runAction">,
    userId: string
) => {
    const imageChecks = new Map<string, Promise<{ url: string; mediaType?: string }>>()
    return (storageKey: string) => {
        let check = imageChecks.get(storageKey)
        if (!check) {
            check = ctx
                .runAction(
                    internal.lib.image_generation.context_images_node.resolveGeneratedImageContext,
                    {
                        userId,
                        storageKey,
                        publicAssetBaseUrl: process.env.R2_PUBLIC_BASE_URL
                    }
                )
                .catch((error) => {
                    imageChecks.delete(storageKey)
                    throw error
                })
            imageChecks.set(storageKey, check)
        }
        return check
    }
}

export const createPdfValidator = (ctx: Pick<ActionCtx, "runQuery" | "runAction">) => {
    const checkedPdfs = new Set<string>()
    return async (files: Array<{ storageKey: string; fileName: string }>) => {
        const pending = files.filter((file) => !checkedPdfs.has(file.storageKey))
        try {
            for (let offset = 0; offset < pending.length; offset += 100) {
                const batch = pending.slice(offset, offset + 100)
                const cached = await ctx.runQuery(internal.pdf_validations.checkMany, {
                    files: batch
                })
                for (const [index, result] of cached.entries()) {
                    if (result.error) throw new Error(result.error)
                    if (result.pageCount === undefined) {
                        await ctx.runAction(
                            internal.pdf_validation_node.validateStored,
                            batch[index]
                        )
                    }
                    checkedPdfs.add(result.storageKey)
                }
            }
        } catch (error) {
            throw new ChatError(
                "bad_request:chat",
                error instanceof Error ? error.message : "PDF validation failed"
            )
        }
    }
}

export const computeCallableTools = (
    requestedEnabledTools: AbilityId[],
    modelSupportsFunctionCalling: boolean
) => (modelSupportsFunctionCalling ? requestedEnabledTools : [])
