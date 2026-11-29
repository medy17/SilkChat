"use node"

import { ChatError } from "@/lib/errors"
import type { ReasoningEffort } from "@/lib/model-store"
import { getBuiltInPersonaOpenings, getUserPersonaOpenings } from "@/lib/personas/builtins"
import { ABILITIES } from "@/lib/tool-abilities"
import { clampToolCallLimitPerTurn, resolveToolCallLimitPerTurn } from "@/lib/tool-call-limit"
import type { ModelMessage } from "ai"
import type { FunctionArgs, FunctionReturnType } from "convex/server"
import type { Infer } from "convex/values"
import { internal } from "../_generated/api"
import type { Id } from "../_generated/dataModel"
import { type ActionCtx, httpAction } from "../_generated/server"
import { r2 } from "../attachments"
import type { TurnStreamJob } from "../chat_stream"
import {
    type ContextLimitViolation,
    type SuggestedModel,
    computeSuggestedModels,
    convertContextAnchor,
    estimateHttpMessageTokens,
    estimateModelMessagesTokens,
    findContextAnchor,
    getContextLimitViolation,
    resolveContextLimits,
    resolveMaxOutputTokens
} from "../lib/context_limits"
import { resolveRequiredPlanForModelAccess } from "../lib/credits"
import { dbMessagesToCore } from "../lib/db_to_core_messages"
import { MAX_INLINE_TEXT_ATTACHMENT_TOKENS } from "../lib/file_constants"
import { getUserIdentity } from "../lib/identity"
import { MODELS_SHARED, type SharedModel } from "../lib/models"
import { getAllowedReasoningEffortsForModel as getSharedAllowedReasoningEffortsForModel } from "../lib/models/reasoning"
import { type CompiledPersonaSnapshot, compilePersonaSnapshot } from "../lib/personas"
import { MAX_SKILLS_PER_CHAT } from "../lib/skill_bundle"
import {
    extractVisibleMessageText,
    getSupermemoryTurnContext,
    isHostedMemoryEnabledForTurn
} from "../lib/supermemory_chat"
import type { ChatSkill } from "../lib/thread_skills"
import { resolveTokenizerFamily } from "../lib/token_kinds"
import {
    type AbilityId,
    enforceToolIdentityPolicy,
    resolveToolAvailability,
    sanitizeEnabledTools
} from "../lib/toolkit"
import {
    estimateOpenRouterReservationMicrousd,
    getConfiguredToolUsageMicrousd
} from "../lib/usage_metering"
import { getBuiltInPersonaDefinition } from "../personas"
import type { HTTPAIMessage } from "../schema/message"
import type { ErrorUIPart } from "../schema/parts"
import { runOpeningDecisions } from "./decisions/engine"
import { consumeOpeningTools, createOpeningToolsCaller } from "./decisions/tools"
import { createVerbosityCaller, resolveVerbosity } from "./decisions/verbosity"
import { getModel } from "./get_model"
import {
    buildCapabilityContext,
    buildImageReferenceContext,
    buildPrompt,
    buildTemporalContext,
    buildToolBudgetContext
} from "./prompt"
import { type AppSkillId, buildSkillIndexContext, resolveAvailableSkillIds } from "./skills"
import {
    type ContextRoutingMetadata,
    OPENROUTER_ONLY_REASONING_CONTROL_MODEL_IDS,
    type StoredMessage,
    buildPreparedImageReferences,
    createGeneratedImageContextResolver,
    createPdfValidator,
    resolveDisplayProvider,
    resolveEffectiveReasoningEffort,
    resolveModelCreditCharge,
    sortMessagesChronologically
} from "./turn_helpers"

export { buildPreparedImageReferences }

type PersonaSelection = {
    source: "default" | "builtin" | "user"
    id?: string
}

type PersonaOpeningRequest = {
    openingId: string
    messageId: string
}

export const resolvePersonaOpeningForRequest = async (
    ctx: ActionCtx,
    userId: string,
    selection: PersonaSelection | undefined,
    request: PersonaOpeningRequest | undefined,
    fallbackMessageId: string
): Promise<Infer<typeof HTTPAIMessage> | null | ChatError> => {
    if (!selection || selection.source === "default") return null

    if (selection.source === "builtin") {
        const persona = getBuiltInPersonaDefinition(selection.id ?? "")
        if (!persona) return new ChatError("bad_request:chat", "Persona not found.")

        const openings = getBuiltInPersonaOpenings(persona)
        const opening = request
            ? openings.find((candidate) => candidate.id === request.openingId)
            : openings[0]
        if (!opening) return new ChatError("bad_request:chat", "Persona opening not found.")

        return {
            role: "assistant",
            messageId: request?.messageId ?? `${fallbackMessageId}:opening`,
            parts: [{ type: "text", text: opening.text }]
        }
    }

    if (!selection.id) return new ChatError("bad_request:chat", "Persona not found.")
    const persona = await ctx.runQuery(internal.personas.getUserPersonaByIdInternal, {
        personaId: selection.id as Id<"userPersonas">
    })
    if (!persona || persona.authorId !== userId) {
        return new ChatError("forbidden:chat", "Persona not found.")
    }

    const openings = getUserPersonaOpenings(persona)
    const opening = request
        ? openings.find((candidate) => candidate.id === request.openingId)
        : openings[0]
    if (!opening) return new ChatError("bad_request:chat", "Persona opening not found.")
    return {
        role: "assistant",
        messageId: request?.messageId ?? `${fallbackMessageId}:opening`,
        parts: [{ type: "text", text: opening.text }]
    }
}

const fetchPersonaDocumentText = async (key: string) => {
    const fileUrl = await r2.getUrl(key)
    const response = await fetch(fileUrl)

    if (!response.ok) {
        throw new Error(`Failed to fetch persona knowledge document: ${key}`)
    }

    return await response.text()
}

const resolvePersonaSnapshotForRequest = async (
    ctx: ActionCtx,
    userId: string,
    selection?: PersonaSelection
): Promise<CompiledPersonaSnapshot | null | ChatError> => {
    if (!selection || selection.source === "default") {
        return null
    }

    if (selection.source === "builtin") {
        const persona = getBuiltInPersonaDefinition(selection.id ?? "")
        if (!persona) {
            return new ChatError("bad_request:chat", "Persona not found.")
        }

        return compilePersonaSnapshot({
            source: "builtin",
            sourceId: persona.id,
            name: persona.name,
            shortName: persona.shortName,
            description: persona.description,
            instructions: persona.instructions,
            defaultModelId: persona.defaultModelId,
            conversationStarters: persona.conversationStarters,
            roleplayFormat: persona.roleplayFormat,
            avatarKind: "builtin",
            avatarValue: persona.avatarPath,
            knowledgeDocs: persona.knowledgeDocs.map((doc) => ({
                fileName: doc.fileName,
                content: doc.content
            }))
        })
    }

    if (!selection.id) {
        return new ChatError("bad_request:chat", "Persona not found.")
    }

    const persona = await ctx.runQuery(internal.personas.getUserPersonaByIdInternal, {
        personaId: selection.id as Id<"userPersonas">
    })

    if (!persona || persona.authorId !== userId) {
        return new ChatError("forbidden:chat", "Persona not found.")
    }

    const knowledgeDocs = await Promise.all(
        persona.knowledgeDocs.map(async (doc: { key: string; fileName: string }) => ({
            fileName: doc.fileName,
            content: await fetchPersonaDocumentText(doc.key)
        }))
    )

    return compilePersonaSnapshot({
        source: "user",
        sourceId: String(persona._id),
        name: persona.name,
        shortName: persona.shortName || persona.name.slice(0, 10),
        description: persona.description,
        instructions: persona.instructions,
        defaultModelId: persona.defaultModelId,
        conversationStarters: persona.conversationStarters,
        roleplayFormat: persona.roleplayFormat,
        avatarKind: persona.avatarKey ? "r2" : undefined,
        avatarValue: persona.avatarKey,
        avatarMimeType: persona.avatarMimeType,
        knowledgeDocs
    })
}

const toPendingUserMessage = ({
    threadId,
    message
}: {
    threadId?: string
    message: Infer<typeof HTTPAIMessage>
}): StoredMessage => {
    const timestamp = Date.now()
    return {
        threadId: (threadId ?? "pending-thread") as Id<"threads">,
        messageId: message.messageId ?? "pending-user-message",
        role: message.role,
        parts: message.parts,
        createdAt: timestamp,
        updatedAt: timestamp,
        metadata: {}
    }
}

const buildProspectiveMessages = ({
    existingMessages,
    threadId,
    userMessage,
    openingMessage,
    targetFromMessageId,
    targetMode
}: {
    existingMessages: StoredMessage[]
    threadId?: string
    userMessage: Infer<typeof HTTPAIMessage>
    openingMessage?: Infer<typeof HTTPAIMessage>
    targetFromMessageId?: string
    targetMode?: "normal" | "edit" | "retry"
}) => {
    const pendingUserMessage = toPendingUserMessage({
        threadId,
        message: userMessage
    })

    if (!targetFromMessageId) {
        const pendingOpeningMessage = openingMessage
            ? toPendingUserMessage({ threadId, message: openingMessage })
            : null
        return [
            pendingUserMessage,
            ...(pendingOpeningMessage ? [pendingOpeningMessage] : []),
            ...existingMessages
        ]
    }

    const chronologicalMessages = sortMessagesChronologically(existingMessages)
    const targetMessageIndex = chronologicalMessages.findIndex(
        (message) => message.messageId === targetFromMessageId
    )

    if (targetMessageIndex === -1) {
        return existingMessages
    }

    const keptMessages = chronologicalMessages.slice(0, targetMessageIndex + 1)
    if (targetMode === "edit") {
        const targetMessage = keptMessages[targetMessageIndex]
        keptMessages[targetMessageIndex] = {
            ...targetMessage,
            parts: userMessage.parts,
            updatedAt: Date.now()
        }
    }

    return keptMessages.reverse()
}

const getContextLimitErrorMessage = (violation: ContextLimitViolation) =>
    violation.limitType === "hosted"
        ? "This thread is too long. Edit your message, start a new chat, or switch to BYOK."
        : "This thread is too long for the selected model. Edit your message, start a new chat, or pick a model that supports longer chats."

const SHARED_MODELS_BY_ID = new Map(MODELS_SHARED.map((model) => [model.id, model]))

const getContextLimitErrorPart = (
    violation: ContextLimitViolation,
    suggestedModels: SuggestedModel[]
): Infer<typeof ErrorUIPart> => ({
    type: "error",
    error: {
        code: "context_limit_exceeded",
        message: getContextLimitErrorMessage(violation),
        detail: {
            kind: "context_limit_exceeded",
            limitType: violation.limitType,
            estimatedTokens: violation.estimatedTokens,
            limitTokens: violation.limitTokens,
            modelId: violation.modelId,
            canUseByok: violation.canUseByok,
            ...(suggestedModels.length > 0 ? { suggestedModels } : {})
        }
    }
})

const resolveSuggestedModels = async (
    ctx: ActionCtx,
    {
        userId,
        currentModelId,
        registryModels,
        estimatedTokens
    }: {
        userId: string
        currentModelId: string
        registryModels: Record<string, SharedModel & { customProviderId?: string }>
        estimatedTokens: number
    }
): Promise<SuggestedModel[]> => {
    try {
        const userPlan = await ctx.runQuery(internal.credits.getUserCreditPlanInternal, { userId })
        const currentModel = registryModels[currentModelId]
        return computeSuggestedModels({
            currentModelId,
            currentModelAbilities: currentModel?.abilities ?? [],
            currentModelDeveloper: SHARED_MODELS_BY_ID.get(currentModelId)?.developer,
            estimatedTokens,
            userPlan,
            candidates: Object.values(registryModels).map((model) => {
                const shared = SHARED_MODELS_BY_ID.get(model.id)
                return {
                    id: model.id,
                    name: model.name,
                    abilities: model.abilities ?? [],
                    mode: model.mode,
                    runnable: (model.adapters?.length ?? 0) > 0,
                    requiredPlan: model.availableToPickFor ?? "pro",
                    contextLength: model.contextLength,
                    maxTokens: model.maxTokens,
                    inputUsdPer1MTokens: model.inputUsdPer1MTokens,
                    outputUsdPer1MTokens: model.outputUsdPer1MTokens,
                    hostedContextLength: model.hostedContextLength,
                    developer: shared?.developer,
                    releaseOrder: shared?.releaseOrder,
                    legacy: shared?.legacy
                }
            })
        })
    } catch (error) {
        console.error("[cvx][chat][context-limit] Failed to resolve suggested models:", error)
        return []
    }
}

export const chatPOST = httpAction(async (ctx, req) => {
    let acceptedThreadId: string | undefined
    let response: Response
    try {
        response = await handleChatPost(ctx, req, (threadId) => {
            acceptedThreadId = threadId
        })
    } catch (error) {
        if (!acceptedThreadId) throw error
        console.error("[cvx][chat] Request failed after messages were saved", error)
        response = new ChatError("bad_request:chat").toResponse()
    }
    if (acceptedThreadId) response.headers.set("X-Silkchat-Accepted-Thread", acceptedThreadId)
    return response
})

async function handleChatPost(
    ctx: ActionCtx,
    req: Request,
    onCommit: (threadId: string | undefined) => void
) {
    type ChatRequestBody = {
        id?: string
        message: Infer<typeof HTTPAIMessage>
        model: string
        proposedNewAssistantId: string
        enabledTools?: AbilityId[]
        autoSelectTools?: boolean
        targetFromMessageId?: string
        targetMode?: "normal" | "edit" | "retry"
        toolCallLimitFloorOverride?: number
        toolCallLimitPerTurn?: number
        folderId?: Id<"projects">
        reasoningEffort?: ReasoningEffort
        personaSelection?: PersonaSelection
        personaOpening?: PersonaOpeningRequest
        temporary?: boolean
        skills?: string[]
        clientId?: string
        userCountry?: string
        devContextOverride?: { hostedInputLimit?: number; modelInputLimit?: number }
    }

    let body: ChatRequestBody
    try {
        const rawBody = await req.text()
        if (!rawBody.trim()) {
            console.error("[cvx][chat] Empty request body", {
                contentLength: req.headers.get("content-length")
            })
            return new ChatError("bad_request:chat").toResponse()
        }

        body = JSON.parse(rawBody) as ChatRequestBody
    } catch (error) {
        console.error("[cvx][chat] Invalid request body", error)
        return new ChatError("bad_request:chat").toResponse()
    }

    if (!body.message || !body.model || !body.proposedNewAssistantId) {
        return new ChatError("bad_request:chat").toResponse()
    }

    if (body.targetFromMessageId && !body.id) {
        return new ChatError("bad_request:chat").toResponse()
    }

    const attachmentReferer = req.headers.get("origin") ?? req.headers.get("referer") ?? undefined

    const user = await getUserIdentity(ctx.auth, { allowAnons: true })
    if ("error" in user) return new ChatError("unauthorized:chat").toResponse()

    let readiness: FunctionReturnType<typeof internal.chat_readiness.get>
    try {
        readiness = await ctx.runQuery(internal.chat_readiness.get, {
            userId: user.id,
            threadId: body.id as Id<"threads"> | undefined,
            ...(!body.id && Array.isArray(body.skills)
                ? {
                      skillSlugs: body.skills
                          .filter((slug) => typeof slug === "string")
                          .slice(0, MAX_SKILLS_PER_CHAT)
                  }
                : {})
        })
    } catch (error) {
        console.error("[cvx][chat] Failed to read turn readiness", error)
        return new ChatError("bad_request:chat").toResponse()
    }
    if (readiness.blocked) {
        return new ChatError(
            "forbidden:chat",
            "Account deletion is in progress. New messages are disabled for this account."
        ).toResponse()
    }

    if (
        MODELS_SHARED.some(
            (sharedModel) => sharedModel.id === body.model && sharedModel.mode === "image"
        )
    ) {
        return new ChatError(
            "bad_model:api",
            "Image models are not available through chat. Use the image library generator."
        ).toResponse()
    }

    const initialModelData = await getModel(ctx, body.model, {
        reasoningEffort: body.reasoningEffort,
        registry: readiness.registry
    })
    if (initialModelData instanceof ChatError) return initialModelData.toResponse()
    let modelData = initialModelData
    let { model, modelName } = modelData
    let displayProvider = resolveDisplayProvider(body.model, modelData.runtimeProvider)
    let useByokFallback = false
    const selectedRegistryModel = modelData.registry.models[body.model]
    const supportsEffortControl =
        modelData.abilities.includes("effort_control") &&
        (!OPENROUTER_ONLY_REASONING_CONTROL_MODEL_IDS.has(body.model) ||
            modelData.runtimeProvider === "openrouter")
    let maxTokens = resolveMaxOutputTokens(selectedRegistryModel)
    const devContextOverride =
        process.env.DEV_CREDIT_LAB_ENABLED === "1" ? body.devContextOverride : undefined
    const contextLimits = resolveContextLimits(selectedRegistryModel, devContextOverride)
    const tokenizerFamily = resolveTokenizerFamily(
        body.model,
        ...(selectedRegistryModel?.adapters ?? [])
    )
    const immediateEstimatedTokens = estimateHttpMessageTokens(body.message, tokenizerFamily)
    let estimatedPromptTokens = immediateEstimatedTokens
    let estimatedSystemTokens: number | undefined
    const immediateContextViolation = getContextLimitViolation({
        estimatedTokens: immediateEstimatedTokens,
        limits: contextLimits,
        providerSource: modelData.providerSource,
        modelId: body.model
    })
    const effectiveReasoningEffort = resolveEffectiveReasoningEffort(
        body.model,
        selectedRegistryModel,
        body.reasoningEffort,
        supportsEffortControl
    )
    if (modelData.withReasoningEffort) {
        model = modelData.withReasoningEffort(effectiveReasoningEffort)
    }
    const requiredPlanForModel = resolveRequiredPlanForModelAccess({
        reasoningEffort: effectiveReasoningEffort,
        availableToPickFor: modelData.availableToPickFor,
        availableToPickForReasoningEfforts: modelData.availableToPickForReasoningEfforts
    })

    let modelCreditCharge = resolveModelCreditCharge(model.modelType, modelData.providerSource)

    const personaSnapshot = !body.id
        ? await resolvePersonaSnapshotForRequest(ctx, user.id, body.personaSelection)
        : null

    if (personaSnapshot instanceof ChatError) {
        return personaSnapshot.toResponse()
    }

    const personaOpening = !body.id
        ? await resolvePersonaOpeningForRequest(
              ctx,
              user.id,
              body.personaSelection,
              body.personaOpening,
              body.proposedNewAssistantId
          )
        : null

    if (personaOpening instanceof ChatError) {
        return personaOpening.toResponse()
    }

    const assistantRequestMessageId = body.proposedNewAssistantId
    const modelCreditMessageKey = `${assistantRequestMessageId}:model`
    const toolBudgetMessageKey = `${assistantRequestMessageId}:tool-budget`

    const getUsageReservationMicrousd = () =>
        modelData.providerSource === "internal"
            ? estimateOpenRouterReservationMicrousd({
                  estimatedInputTokens: estimatedPromptTokens,
                  maxOutputTokens: maxTokens,
                  inputUsdPer1MTokens: selectedRegistryModel?.inputUsdPer1MTokens,
                  outputUsdPer1MTokens: selectedRegistryModel?.outputUsdPer1MTokens
              })
            : undefined

    const reserveModelCredit = () =>
        ctx.runMutation(internal.credits.reserveCreditForMessage, {
            userId: user.id,
            threadId: body.id as Id<"threads"> | undefined,
            messageId: assistantRequestMessageId,
            messageKey: modelCreditMessageKey,
            modelId: body.model,
            providerSource: modelData.providerSource,
            feature: modelCreditCharge.feature,
            counted: modelCreditCharge.counted,
            ...(getUsageReservationMicrousd() !== undefined
                ? {
                      reservedMicrousd: getUsageReservationMicrousd(),
                      pricingSource: "openrouter_estimate" as const
                  }
                : {}),
            requiredPlan: requiredPlanForModel
        })
    const releaseModelCreditReservation = () =>
        ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
            userId: user.id,
            messageKey: modelCreditMessageKey
        })

    const getGenerationConfig = () => ({
        modelId: body.model,
        reasoningEffort: effectiveReasoningEffort,
        enabledTools: (body.enabledTools ?? []).filter((tool) => ABILITIES.includes(tool)),
        autoSelectTools: body.autoSelectTools !== false,
        resolvedTools: [...callableEnabledTools],
        toolCallLimitPerTurn: clampToolCallLimitPerTurn(
            body.toolCallLimitPerTurn ?? settings.toolCallLimitPerTurn,
            { hasEnabledTools: true }
        ),
        resolvedToolCallLimitPerTurn: effectiveToolCallLimitPerTurn
    })

    const commitMessages = async () => {
        try {
            const result = await ctx.runMutation(internal.threads.createThreadOrInsertMessages, {
                threadId: body.id as Id<"threads">,
                authorId: user.id,
                userMessage: "message" in body ? body.message : undefined,
                proposedNewAssistantId: body.proposedNewAssistantId,
                generationConfig: getGenerationConfig(),
                targetFromMessageId: body.targetFromMessageId,
                targetMode: body.targetMode,
                folderId: body.folderId,
                personaSnapshot: personaSnapshot ?? undefined,
                openingMessage: personaOpening ?? undefined,
                temporary: !body.id && body.temporary === true ? true : undefined,
                skillVersionIds: !body.id
                    ? readiness.newThreadSkills.map((skill) => skill.versionId)
                    : undefined,
                openingToolSelection: !body.id
                    ? {
                          enabledTools: callableEnabledTools,
                          skillIds: [],
                          mode: body.autoSelectTools !== false ? "magic" : "manual",
                          status:
                              body.autoSelectTools === false
                                  ? "complete"
                                  : contextViolation
                                    ? "failed"
                                    : modelSupportsFunctionCalling
                                      ? "pending"
                                      : "complete"
                      }
                    : undefined
            })
            if (result && !(result instanceof ChatError)) onCommit(result.threadId)
            return result
        } catch (error) {
            console.error("[cvx][chat] Failed to create or append messages", error)
            return new ChatError("bad_request:chat")
        }
    }

    let messageCommit: ReturnType<typeof commitMessages> | undefined
    const createMutationResult = () => (messageCommit ??= commitMessages())
    const rollbackRejectedOpening = async () => {
        if (!messageCommit) return
        const result = await messageCommit
        if (
            !result ||
            result instanceof ChatError ||
            !("createdThread" in result) ||
            !result.createdThread
        )
            return
        const rolledBack = await ctx.runMutation(internal.threads.rollbackRejectedOpening, {
            threadId: result.threadId,
            authorId: user.id,
            assistantMessageConvexId: result.assistantMessageConvexId,
            createdMessageIds: result.createdMessageIds
        })
        if (rolledBack) onCommit(undefined)
    }

    const settings = readiness.registry.settings
    const personalizationDisabled = body.id
        ? readiness.context?.personalizationDisabled === true
        : body.temporary === true
    const verbositySetting = personalizationDisabled ? undefined : settings.responseStyle?.verbosity
    let openingVerbosity = readiness.context?.openingVerbosity
    let verbosity = resolveVerbosity(verbositySetting, openingVerbosity)
    const telemetryTargetMode = body.targetMode ?? "normal"
    const toolAvailability = resolveToolAvailability(settings)
    if (personalizationDisabled) {
        toolAvailability.supermemory = { enabled: false, fundingSource: "none" }
    }
    const requestedEnabledTools = Array.from(
        new Set(body.enabledTools ?? readiness.context?.openingToolSelection?.enabledTools ?? [])
    )
    const resolvedEnabledTools = enforceToolIdentityPolicy(
        sanitizeEnabledTools(requestedEnabledTools, toolAvailability),
        { isAnonymous: user.isAnonymous }
    )
    const modelSupportsFunctionCalling = modelData.abilities.includes("function_calling")
    const callableEnabledTools = modelSupportsFunctionCalling ? resolvedEnabledTools : []
    let memoryEnabledForTurn = isHostedMemoryEnabledForTurn(
        resolvedEnabledTools,
        modelSupportsFunctionCalling
    )
    let memoryTurnContext = ""

    const buildCurrentTurnContext = (
        toolCallLimitPerTurn?: number,
        availableImageReferenceLabels?: string[],
        skillIndexContext?: string
    ) =>
        [
            buildCapabilityContext({
                requestedTools: requestedEnabledTools,
                enabledTools: callableEnabledTools,
                toolAvailability,
                modelAbilities: modelData.abilities,
                isAnonymous: user.isAnonymous,
                personalizationDisabled
            }),
            buildTemporalContext(),
            buildToolBudgetContext(toolCallLimitPerTurn, {
                computerEnabled: callableEnabledTools.includes("code_execution")
            }),
            skillIndexContext,
            memoryTurnContext,
            modelData.abilities.includes("function_calling") &&
            availableImageReferenceLabels?.length
                ? buildImageReferenceContext(availableImageReferenceLabels)
                : ""
        ]
            .filter(Boolean)
            .join("\n\n")

    let canReferenceLongTextAttachments = callableEnabledTools.includes("code_execution")
    let hasPaidCallableTools = callableEnabledTools.length > 0
    const hasInternalImagePreparationTool =
        modelData.abilities.includes("function_calling") && modelData.abilities.includes("vision")
    let availableSkillIdsForTurn = resolveAvailableSkillIds({
        enabledTools: callableEnabledTools,
        imageGenerationEnabled: hasInternalImagePreparationTool
    })
    const chatSkills: ChatSkill[] = modelSupportsFunctionCalling
        ? ((body.id ? readiness.context?.skills : readiness.newThreadSkills) ?? [])
        : []
    const customSkillIndex = { skills: chatSkills, loadedSlugs: new Set<string>() }
    const retryToolCallLimitFloor =
        body.targetMode === "retry" && Number.isFinite(body.toolCallLimitFloorOverride)
            ? (body.toolCallLimitFloorOverride as number)
            : 0
    const resolveTurnToolBudget = () => {
        const effectiveToolCallLimitPerTurn = resolveToolCallLimitPerTurn({
            configuredValue: body.toolCallLimitPerTurn ?? settings.toolCallLimitPerTurn,
            retryFloor: retryToolCallLimitFloor,
            hasEnabledTools: hasPaidCallableTools
        })
        const deploymentFundedToolRates = [
            callableEnabledTools.includes("web_search") &&
            toolAvailability.web_search.fundingSource === "deployment"
                ? getConfiguredToolUsageMicrousd("web_search")
                : 0,
            callableEnabledTools.includes("code_execution") &&
            toolAvailability.code_execution.fundingSource === "deployment"
                ? getConfiguredToolUsageMicrousd("execute_code")
                : 0,
            callableEnabledTools.includes("mathematical_instruments") &&
            toolAvailability.code_execution.fundingSource === "deployment"
                ? getConfiguredToolUsageMicrousd("execute_math")
                : 0
        ]
        const reservedToolMicrousd = hasPaidCallableTools
            ? effectiveToolCallLimitPerTurn * Math.max(0, ...deploymentFundedToolRates)
            : 0
        return { effectiveToolCallLimitPerTurn, reservedToolMicrousd }
    }
    let { effectiveToolCallLimitPerTurn, reservedToolMicrousd } = resolveTurnToolBudget()
    const resolveGeneratedImageContext = createGeneratedImageContextResolver(ctx, user.id)
    const validatePdfs = createPdfValidator(ctx)

    let contextViolation = immediateContextViolation
    let contextViolationReason: "message" | "thread" | undefined =
        immediateContextViolation?.limitType === "hosted" ? "message" : undefined
    if (!contextViolation || contextViolation.limitType === "hosted") {
        try {
            const persistedPersonaSnapshot = personaSnapshot ?? readiness.context?.personaSnapshot
            const existingMessages = readiness.context?.messages ?? []
            const prospectiveMessages = buildProspectiveMessages({
                existingMessages,
                threadId: body.id,
                userMessage: body.message,
                openingMessage: personaOpening ?? undefined,
                targetFromMessageId: body.targetFromMessageId,
                targetMode: body.targetMode
            })
            const mapForEstimate = (messages: StoredMessage[]) =>
                dbMessagesToCore(messages, modelData.abilities, {
                    publicAssetBaseUrl: process.env.R2_PUBLIC_BASE_URL,
                    resolveGeneratedImageContextUrl: resolveGeneratedImageContext,
                    referenceLongTextAttachments: canReferenceLongTextAttachments,
                    maxInlineTextAttachmentTokens: MAX_INLINE_TEXT_ATTACHMENT_TOKENS,
                    attachmentReferer,
                    validatePdfs
                })
            const systemMessages: ModelMessage[] = [
                {
                    role: "system",
                    content: buildPrompt({
                        enabledTools: callableEnabledTools,
                        userSettings: settings,
                        includePersonalization: !personalizationDisabled,
                        personaPrompt: persistedPersonaSnapshot?.compiledPrompt,
                        personaName: persistedPersonaSnapshot?.name,
                        includeTemporalContext: false,
                        useSkillLoader: modelSupportsFunctionCalling,
                        verbosity
                    })
                },
                {
                    role: "system",
                    content: buildCurrentTurnContext(
                        effectiveToolCallLimitPerTurn,
                        undefined,
                        modelSupportsFunctionCalling
                            ? buildSkillIndexContext(
                                  availableSkillIdsForTurn,
                                  undefined,
                                  undefined,
                                  customSkillIndex
                              )
                            : undefined
                    )
                }
            ]
            estimatedSystemTokens = estimateModelMessagesTokens(systemMessages, tokenizerFamily)

            const chronologicalMessages = sortMessagesChronologically(prospectiveMessages)
            const anchorMatch = findContextAnchor(chronologicalMessages)
            if (anchorMatch) {
                const tail = [
                    {
                        ...chronologicalMessages[anchorMatch.index],
                        parts: anchorMatch.finalStepParts
                    },
                    ...chronologicalMessages.slice(anchorMatch.index + 1)
                ].reverse()
                const tailTokens = estimateModelMessagesTokens(
                    await mapForEstimate(tail),
                    tokenizerFamily
                )
                const anchor = convertContextAnchor(
                    anchorMatch.anchor,
                    anchorMatch.family,
                    tokenizerFamily
                )
                estimatedPromptTokens = Math.max(
                    0,
                    anchor.inputTokens +
                        tailTokens +
                        (anchor.systemTokens === undefined
                            ? 0
                            : estimatedSystemTokens - anchor.systemTokens)
                )
            } else {
                estimatedPromptTokens =
                    estimatedSystemTokens +
                    estimateModelMessagesTokens(
                        await mapForEstimate(prospectiveMessages),
                        tokenizerFamily
                    )
            }
            const prospectiveContextViolation = getContextLimitViolation({
                estimatedTokens: estimatedPromptTokens,
                limits: contextLimits,
                providerSource: modelData.providerSource,
                modelId: body.model
            })
            contextViolation = prospectiveContextViolation
            contextViolationReason =
                prospectiveContextViolation?.limitType === "hosted"
                    ? (contextViolationReason ?? "thread")
                    : undefined
        } catch (error) {
            console.error("[cvx][chat] Failed to estimate request context", error)
            if (error instanceof ChatError) return error.toResponse()
            return new ChatError("bad_request:chat").toResponse()
        }
    }

    let creditReservation = await reserveModelCredit()

    if (!creditReservation.allowed) {
        if (creditReservation.reason === "plan") {
            return new ChatError("forbidden:chat", "Pro plan required for the selected model.", {
                kind: "plan_required",
                requiredPlan: creditReservation.requiredPlan ?? "pro",
                currentPlan: creditReservation.plan,
                feature: modelCreditCharge.feature
            }).toResponse()
        }

        if (modelData.providerSource === "internal") {
            const fallbackModelData = await getModel(ctx, body.model, {
                reasoningEffort: body.reasoningEffort,
                openRouterByokOnly: true,
                registry: readiness.registry
            })

            if (fallbackModelData && !(fallbackModelData instanceof ChatError)) {
                const fallbackViolation = getContextLimitViolation({
                    estimatedTokens: estimatedPromptTokens,
                    limits: contextLimits,
                    providerSource: fallbackModelData.providerSource,
                    modelId: body.model
                })

                if (!fallbackViolation) {
                    modelData = fallbackModelData
                    model = modelData.model
                    modelName = modelData.modelName
                    displayProvider = resolveDisplayProvider(body.model, modelData.runtimeProvider)
                    useByokFallback = true
                    maxTokens = resolveMaxOutputTokens(modelData.registry.models[body.model])
                    modelCreditCharge = resolveModelCreditCharge(
                        model.modelType,
                        modelData.providerSource
                    )
                    creditReservation = await reserveModelCredit()
                }
            }
        }

        if (!creditReservation.allowed) {
            if (creditReservation.reason === "usage") {
                return new ChatError(
                    "rate_limit:chat",
                    "Included usage limit reached for the selected request.",
                    {
                        kind: "usage_limit_exceeded",
                        window: creditReservation.window,
                        usedUsd: creditReservation.usedUsd,
                        limitUsd: creditReservation.limitUsd,
                        remainingUsd: creditReservation.remainingUsd,
                        recoversAt: creditReservation.recoversAt ?? undefined
                    }
                ).toResponse()
            }
            console.error("[cvx][chat] Unexpected credit reservation refusal", creditReservation)
            throw new Error("Unexpected credit reservation refusal")
        }
    }

    const admissionAbort = new AbortController()

    let openingSkillIds: AppSkillId[] = (
        readiness.context?.openingToolSelection?.skillIds ?? []
    ).filter((id) => availableSkillIdsForTurn.includes(id))
    let deferToolBudgetReservation = readiness.context?.openingToolSelection?.status === "failed"
    const autoSelectedTools: AbilityId[] = []
    const decidesTools =
        !contextViolation &&
        !body.id &&
        body.autoSelectTools !== false &&
        modelSupportsFunctionCalling
    const decidesVerbosity = !contextViolation && !body.id && verbositySetting === undefined
    if (decidesTools || decidesVerbosity) {
        const openingMutation = await createMutationResult()
        if (openingMutation instanceof ChatError || !openingMutation) {
            await releaseModelCreditReservation()
            return (
                openingMutation instanceof ChatError
                    ? openingMutation
                    : new ChatError("bad_request:chat")
            ).toResponse()
        }
        const isOpening =
            "createdThread" in openingMutation && openingMutation.createdThread === true
        const savedToolSelection =
            "openingToolSelection" in openingMutation
                ? openingMutation.openingToolSelection
                : undefined
        const savedVerbosity =
            "openingVerbosity" in openingMutation ? openingMutation.openingVerbosity : undefined
        const eligibleTools = decidesTools
            ? enforceToolIdentityPolicy(sanitizeEnabledTools([...ABILITIES], toolAvailability), {
                  isAnonymous: user.isAnonymous
              })
            : []
        const candidateSkillIds = resolveAvailableSkillIds({
            enabledTools: eligibleTools,
            imageGenerationEnabled: hasInternalImagePreparationTool
        })
        const decisions = await runOpeningDecisions({
            callers: {
                ...(decidesTools && !savedToolSelection && candidateSkillIds.length
                    ? {
                          tools: createOpeningToolsCaller({
                              availableSkillIds: candidateSkillIds,
                              enabledTools: [...callableEnabledTools],
                              chatModel: selectedRegistryModel ?? { id: body.model }
                          })
                      }
                    : {}),
                ...(decidesVerbosity && !savedVerbosity
                    ? { verbosity: createVerbosityCaller() }
                    : {})
            },
            createdThread: isOpening,
            targetMode: body.targetMode,
            parts: body.message.parts,
            openingText: personaOpening
                ? extractVisibleMessageText(personaOpening.parts)
                : undefined,
            routing: settings.modelRouting ?? "silkchat",
            sessionId: String(openingMutation.threadId),
            signal: admissionAbort.signal
        })

        const completed: FunctionArgs<typeof internal.threads.completeOpeningDecisions> = {
            threadId: openingMutation.threadId,
            authorId: user.id
        }
        if (decidesVerbosity) {
            openingVerbosity = savedVerbosity ?? decisions.verbosity
            verbosity = resolveVerbosity(verbositySetting, openingVerbosity)
            if (isOpening && decisions.verbosity) completed.verbosity = decisions.verbosity
        }

        if (decidesTools) {
            const opening = consumeOpeningTools({
                decision: decisions.tools,
                saved: savedToolSelection && {
                    ...savedToolSelection,
                    enabledTools: enforceToolIdentityPolicy(
                        sanitizeEnabledTools(savedToolSelection.enabledTools, toolAvailability),
                        { isAnonymous: user.isAnonymous }
                    )
                },
                enabledTools: callableEnabledTools,
                eligibleTools,
                candidateSkillIds
            })
            const previousSkillIndex = buildSkillIndexContext(availableSkillIdsForTurn)
            callableEnabledTools.splice(0, callableEnabledTools.length, ...opening.enabledTools)
            autoSelectedTools.push(...opening.autoSelectedTools)
            openingSkillIds = opening.skillIds
            deferToolBudgetReservation = opening.deferToolBudgetReservation
            if (isOpening) completed.toolSelection = opening.selection
            hasPaidCallableTools = callableEnabledTools.length > 0
            canReferenceLongTextAttachments = callableEnabledTools.includes("code_execution")
            memoryEnabledForTurn = isHostedMemoryEnabledForTurn(
                callableEnabledTools,
                modelSupportsFunctionCalling
            )
            availableSkillIdsForTurn = resolveAvailableSkillIds({
                enabledTools: callableEnabledTools,
                imageGenerationEnabled: hasInternalImagePreparationTool
            })
            ;({ effectiveToolCallLimitPerTurn, reservedToolMicrousd } = resolveTurnToolBudget())
            const skillIndexGrowth = Math.max(
                0,
                estimateModelMessagesTokens(
                    [{ role: "system", content: buildSkillIndexContext(availableSkillIdsForTurn) }],
                    tokenizerFamily
                ) -
                    estimateModelMessagesTokens(
                        [{ role: "system", content: previousSkillIndex }],
                        tokenizerFamily
                    )
            )
            estimatedPromptTokens += skillIndexGrowth
            if (estimatedSystemTokens !== undefined) estimatedSystemTokens += skillIndexGrowth
            contextViolation = getContextLimitViolation({
                estimatedTokens: estimatedPromptTokens,
                limits: contextLimits,
                providerSource: modelData.providerSource,
                modelId: body.model
            })
        }
        if (completed.toolSelection || completed.verbosity) {
            await ctx.runMutation(internal.threads.completeOpeningDecisions, completed)
        }
    }

    if (memoryEnabledForTurn && contextViolation?.limitType !== "model") {
        memoryTurnContext = await getSupermemoryTurnContext(
            user.id,
            extractVisibleMessageText(body.message.parts)
        )
        if (memoryTurnContext) {
            const memoryTokens = estimateModelMessagesTokens(
                [{ role: "system", content: memoryTurnContext }],
                tokenizerFamily
            )
            estimatedPromptTokens += memoryTokens
            if (estimatedSystemTokens !== undefined) estimatedSystemTokens += memoryTokens
            const memoryAdjustedContextViolation = getContextLimitViolation({
                estimatedTokens: estimatedPromptTokens,
                limits: contextLimits,
                providerSource: modelData.providerSource,
                modelId: body.model
            })
            contextViolation = memoryAdjustedContextViolation
            contextViolationReason =
                memoryAdjustedContextViolation?.limitType === "hosted"
                    ? (contextViolationReason ?? "thread")
                    : undefined
        }
    }

    let contextRouting: ContextRoutingMetadata | undefined
    if (contextViolation?.limitType === "hosted") {
        const fallbackModelData = await getModel(ctx, body.model, {
            reasoningEffort: body.reasoningEffort,
            openRouterByokOnly: true,
            registry: readiness.registry
        })

        if (!(fallbackModelData instanceof ChatError)) {
            const fallbackViolation = getContextLimitViolation({
                estimatedTokens: contextViolation.estimatedTokens,
                limits: contextLimits,
                providerSource: fallbackModelData.providerSource,
                modelId: body.model
            })

            if (!fallbackViolation) {
                await releaseModelCreditReservation()
                modelData = fallbackModelData
                model = modelData.model
                modelName = modelData.modelName
                displayProvider = resolveDisplayProvider(body.model, modelData.runtimeProvider)
                useByokFallback = true
                maxTokens = resolveMaxOutputTokens(modelData.registry.models[body.model])
                modelCreditCharge = resolveModelCreditCharge(
                    model.modelType,
                    modelData.providerSource
                )
                creditReservation = await reserveModelCredit()
                if (!creditReservation.allowed) {
                    console.error(
                        "[cvx][chat] BYOK context fallback credit reservation was refused",
                        creditReservation
                    )
                    throw new Error("Failed to reserve the BYOK context fallback request")
                }
                contextRouting = {
                    mode: "byok_fallback",
                    reason: contextViolationReason ?? "thread",
                    limitType: "hosted",
                    estimatedTokens: contextViolation.estimatedTokens,
                    limitTokens: contextViolation.limitTokens
                }
                contextViolation = null
            }
        }
    }

    if (contextViolation) {
        await releaseModelCreditReservation().catch((releaseError) =>
            console.error(
                "[cvx][chat] Failed to release model reservation after context rejection:",
                releaseError
            )
        )
        const mutationResult = await createMutationResult()
        if (mutationResult instanceof ChatError) {
            return mutationResult.toResponse()
        }
        if (!mutationResult) {
            return new ChatError("bad_request:chat").toResponse()
        }

        const suggestedModels = await resolveSuggestedModels(ctx, {
            userId: user.id,
            currentModelId: body.model,
            registryModels: modelData.registry.models,
            estimatedTokens: contextViolation.estimatedTokens
        })
        const errorPart = getContextLimitErrorPart(contextViolation, suggestedModels)
        await ctx.runMutation(internal.messages.patchMessage, {
            threadId: mutationResult.threadId,
            messageId: mutationResult.assistantMessageId,
            parts: [errorPart],
            metadata: {
                modelId: body.model,
                modelName,
                displayProvider,
                runtimeProvider: modelData.runtimeProvider,
                reasoningEffort: effectiveReasoningEffort,
                generationConfig: getGenerationConfig(),
                creditProviderSource: modelData.providerSource,
                creditBucket: "none",
                creditFeature: "chat",
                creditUnits: 0,
                creditCounted: false
            }
        })

        return Response.json({
            threadId: mutationResult.threadId,
            userMessageId: mutationResult.userMessageId,
            assistantMessageId: mutationResult.assistantMessageId,
            createdThread: Boolean(
                "createdThread" in mutationResult && mutationResult.createdThread
            ),
            contextLimit: true
        })
    }

    let toolBudgetReservation: {
        allowed: boolean
        bypassed?: boolean
        existing?: boolean
        reservedCalls?: number
        reason?: "usage"
        window?: "five_hour" | "monthly"
        usedUsd?: number
        limitUsd?: number
        remainingUsd?: number
        recoversAt?: number | null
    } | null = null
    const reserveToolBudget = () =>
        ctx.runMutation(internal.credits.reserveToolCallBudget, {
            userId: user.id,
            threadId: body.id as Id<"threads"> | undefined,
            messageId: assistantRequestMessageId,
            messageKey: toolBudgetMessageKey,
            reservedCalls: effectiveToolCallLimitPerTurn,
            reservedMicrousd: reservedToolMicrousd
        })
    if (hasPaidCallableTools && effectiveToolCallLimitPerTurn > 0 && !deferToolBudgetReservation) {
        try {
            toolBudgetReservation = await reserveToolBudget()
        } catch (error) {
            console.error("[cvx][chat] Failed to reserve tool budget", error)
            await rollbackRejectedOpening()
            await ctx
                .runMutation(internal.credits.releaseReservedCreditForMessage, {
                    userId: user.id,
                    messageKey: modelCreditMessageKey
                })
                .catch((releaseError) =>
                    console.error(
                        "Failed to release model reservation after tool budget error:",
                        releaseError
                    )
                )
            return new ChatError("bad_request:chat").toResponse()
        }
    }

    if (toolBudgetReservation && !toolBudgetReservation.allowed) {
        await rollbackRejectedOpening()
        await ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
            userId: user.id,
            messageKey: modelCreditMessageKey
        })
        return new ChatError(
            "rate_limit:chat",
            "Included usage limit reached for the selected request.",
            {
                kind: "usage_limit_exceeded",
                window: toolBudgetReservation.window ?? "five_hour",
                usedUsd: toolBudgetReservation.usedUsd,
                limitUsd: toolBudgetReservation.limitUsd,
                remainingUsd: toolBudgetReservation.remainingUsd,
                recoversAt: toolBudgetReservation.recoversAt ?? undefined
            }
        ).toResponse()
    }

    const releaseSetupReservations = async () => {
        await Promise.allSettled([
            ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
                userId: user.id,
                messageKey: modelCreditMessageKey
            }),
            toolBudgetReservation
                ? ctx.runMutation(internal.credits.finalizeToolCallBudget, {
                      userId: user.id,
                      messageKey: toolBudgetMessageKey
                  })
                : Promise.resolve(null)
        ])
    }

    const mutationResult = await createMutationResult()

    if (mutationResult instanceof ChatError) {
        await releaseSetupReservations()
        return mutationResult.toResponse()
    }
    if (!mutationResult) {
        await releaseSetupReservations()
        return new ChatError("bad_request:chat").toResponse()
    }

    const streamStartTime = Date.now()
    let streamId: Id<"streams">
    try {
        streamId = await ctx.runMutation(internal.streams.appendStreamId, {
            threadId: mutationResult.threadId,
            userId: user.id,
            assistantMessageConvexId: mutationResult.assistantMessageConvexId,
            ...(body.clientId ? { ownerClientId: body.clientId } : {})
        })
        await ctx.runMutation(internal.threads.updateThreadStreamingState, {
            threadId: mutationResult.threadId,
            expectedStreamId: streamId,
            isLive: true,
            streamStartedAt: streamStartTime,
            currentStreamId: streamId,
            ...(body.clientId ? { currentStreamOwnerClientId: body.clientId } : {})
        })
    } catch (error) {
        console.error("[cvx][chat] Failed to initialize stream record", error)
        await releaseSetupReservations()
        return new ChatError("bad_request:chat").toResponse()
    }

    const createdThread = Boolean("createdThread" in mutationResult && mutationResult.createdThread)
    const emitAutoSelectedTools = Boolean(autoSelectedTools.length || createdThread)

    const job: TurnStreamJob = {
        userId: user.id,
        isAnonymous: user.isAnonymous,
        threadId: mutationResult.threadId,
        streamId,
        assistantMessageId: mutationResult.assistantMessageId,
        assistantMessageConvexId: mutationResult.assistantMessageConvexId,
        assistantRequestMessageId,
        createdThread,
        shouldGenerateThreadName: !body.id,
        streamStartTime,
        model: body.model,
        requestedReasoningEffort: body.reasoningEffort,
        effectiveReasoningEffort,
        useByokFallback,
        requestedEnabledTools,
        callableEnabledTools,
        emitAutoSelectedTools,
        autoSelectTools: body.autoSelectTools !== false,
        openingSkillIds,
        verbosity,
        verbositySource: verbositySetting === undefined ? "auto" : "setting",
        personalizationDisabled,
        memoryEnabledForTurn,
        memoryTurnContext,
        effectiveToolCallLimitPerTurn,
        configuredToolCallLimitPerTurn: body.toolCallLimitPerTurn,
        reservedToolMicrousd,
        deferToolBudgetReservation,
        toolBudgetReservation: toolBudgetReservation
            ? {
                  allowed: toolBudgetReservation.allowed,
                  bypassed: toolBudgetReservation.bypassed,
                  existing: toolBudgetReservation.existing,
                  reservedCalls: toolBudgetReservation.reservedCalls
              }
            : null,
        estimatedPromptTokens,
        estimatedSystemTokens,
        contextRouting,
        devContextOverride,
        attachmentReferer,
        userCountry: body.userCountry,
        targetMode: telemetryTargetMode,
        userMessageParts: body.message.parts
    }

    try {
        await ctx.runMutation(internal.streams.scheduleTurn, { streamId, job })
    } catch (error) {
        console.error("[cvx][chat] Failed to schedule chat stream runner", error)
        await ctx
            .runMutation(internal.threads.updateThreadStreamingState, {
                threadId: mutationResult.threadId,
                expectedStreamId: streamId,
                isLive: false
            })
            .catch(() => {})
        await releaseSetupReservations()
        return new ChatError("bad_request:chat").toResponse()
    }

    return Response.json({
        threadId: mutationResult.threadId,
        streamId,
        userMessageId: mutationResult.userMessageId,
        assistantMessageId: mutationResult.assistantMessageId,
        createdThread,
        ...(emitAutoSelectedTools ? { autoSelectedTools: callableEnabledTools } : {})
    })
}
