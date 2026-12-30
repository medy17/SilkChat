import { collectVisualRequests } from "../src/lib/visual-selections"
import { ChatError } from "@/lib/errors"
import type { ReasoningEffort } from "@/lib/model-store"
import { TELEMETRY_EVENTS, getErrorType } from "@/lib/telemetry/events"
import { ABILITIES } from "@/lib/tool-abilities"
import { clampToolCallLimitPerTurn } from "@/lib/tool-call-limit"
import { type Tool, isStepCount, streamText } from "ai"
import type { Infer } from "convex/values"
import { v } from "convex/values"
import { internal } from "./_generated/api"
import type { Id } from "./_generated/dataModel"
import { type ActionCtx, internalAction } from "./_generated/server"
import { endsWithConfirmation } from "./lib/confirmation_cards"
import { getComputerContext } from "./lib/tools/code_execution"
import { generateThreadName } from "./chat_http/generate_thread_name"
import { getModel } from "./chat_http/get_model"
import { manualStreamTransform } from "./chat_http/manual_stream_transform"
import {
    buildCapabilityContext,
    buildImageReferenceContext,
    buildPrompt,
    buildTemporalContext,
    buildToolBudgetContext
} from "./chat_http/prompt"
import {
    type AppSkillId,
    buildSkillIndexContext,
    getActiveSkillToolNames,
    getLoadSkillTool,
    getPreviouslyLoadedSkillIds,
    guardSkillTools,
    resolveAvailableSkillIds
} from "./chat_http/skills"
import { withHostedFailover } from "./chat_http/hosted_failover"
import {
    getPreviouslyLoadedCustomSkillSlugs,
    restoreCustomSkillResults
} from "./chat_http/skills/custom"
import { shouldPreloadRoleplay } from "./chat_http/skills/roleplay"
import { createStreamDeltaWriter } from "./chat_http/stream_delta_writer"
import {
    type ContextRoutingMetadata,
    OPENROUTER_ONLY_REASONING_CONTROL_MODEL_IDS,
    buildOpenRouterProviderOptions,
    buildPreparedImageReferences,
    createGeneratedImageContextResolver,
    createPdfValidator,
    createSkillFileReader,
    extractReferenceKey,
    getToolFundingSourceForAvailability,
    resolveDisplayProvider,
    resolveModelCreditCharge
} from "./chat_http/turn_helpers"
import {
    estimateModelMessagesTokens,
    getContextLimitViolation,
    resolveContextLimits,
    resolveMaxOutputTokens
} from "./lib/context_limits"
import { dbMessagesToCore } from "./lib/db_to_core_messages"
import { MAX_INLINE_TEXT_ATTACHMENT_TOKENS } from "./lib/file_constants"
import { getPortraitStyleSource } from "./lib/image_generation/portrait_reference"
import {
    formatImageModelCapabilitySummary,
    getSelectableImageModels
} from "./lib/image_generation/shared"
import { getOpenRouterRouting } from "./lib/model_routing"
import { getAllowedReasoningEffortsForModel as getSharedAllowedReasoningEffortsForModel } from "./lib/models/reasoning"
import {
    captureServerAiGeneration,
    captureServerAiSpan,
    captureServerEvent,
    captureServerException
} from "./lib/posthog"
import { EPHEMERAL_CACHE_CONTROL, withCacheBreakpoint } from "./lib/prompt_caching"
import { prepareSupermemoryConversationTurn } from "./lib/supermemory_chat"
import type { ChatSkill } from "./lib/thread_skills"
import { resolveTokenizerFamily } from "./lib/token_kinds"
import { type AbilityId, getToolkit, resolveToolAvailability } from "./lib/toolkit"
import { getBlockedBuiltinTools, resolveBlockedBuiltinToolReasons } from "./lib/tools/blocked"
import { getPrepareImageGenerationTool } from "./lib/tools/image_generation"
import { getImageSearchTool } from "./lib/tools/image_search"
import { withStrictNativeNetworkTool } from "./lib/tools/native_chart"
import { getAssignRoleplayPortraitTool } from "./lib/tools/roleplay_portrait"
import { getConfiguredToolUsageMicrousd, usdToMicrousd } from "./lib/usage_metering"
import { getVisualAvailability } from "./lib/visual_availability"
import type { HTTPAIMessage } from "./schema/message"
import type { ErrorUIPart } from "./schema/parts"

export type TurnStreamJob = {
    userId: string
    isAnonymous?: boolean
    threadId: Id<"threads">
    streamId: Id<"streams">
    assistantMessageId: string
    assistantMessageConvexId: Id<"messages">
    assistantRequestMessageId: string
    createdThread: boolean
    shouldGenerateThreadName: boolean
    streamStartTime: number
    model: string
    requestedReasoningEffort?: ReasoningEffort
    effectiveReasoningEffort: ReasoningEffort
    /** Who the turn was admitted and billed as. Settings can change before it runs. */
    admittedProviderSource: "internal" | "openrouter" | "custom"
    requestedEnabledTools: AbilityId[]
    callableEnabledTools: AbilityId[]
    emitAutoSelectedTools: boolean
    autoSelectTools: boolean
    openingSkillIds: AppSkillId[]
    verbosity?: "less" | "more"
    verbositySource: "auto" | "setting"
    personalizationDisabled: boolean
    memoryEnabledForTurn: boolean
    memoryTurnContext: string
    effectiveToolCallLimitPerTurn: number
    configuredToolCallLimitPerTurn?: number
    reservedToolMicrousd: number
    deferToolBudgetReservation: boolean
    toolBudgetReservation: {
        allowed: boolean
        bypassed?: boolean
        existing?: boolean
        reservedCalls?: number
    } | null
    estimatedPromptTokens: number
    estimatedSystemTokens?: number
    contextRouting?: ContextRoutingMetadata
    devContextOverride?: { hostedInputLimit?: number; modelInputLimit?: number }
    attachmentReferer?: string
    userCountry?: string
    targetMode: "normal" | "edit" | "retry"
    userMessageParts: Infer<typeof HTTPAIMessage>["parts"]
}

const isAbortError = (error: unknown) =>
    error instanceof Error &&
    (error.name === "AbortError" ||
        error.message.toLowerCase().includes("abort") ||
        error.message.includes("Stream stopped by user"))

export async function executeTurnStream(ctx: ActionCtx, job: TurnStreamJob) {
    const generationAbort = new AbortController()
    const deltaWriter = createStreamDeltaWriter({
        ctx,
        streamId: job.streamId,
        threadId: job.threadId,
        onStop: () => generationAbort.abort("Stream stopped by user")
    })

    const modelCreditMessageKey = `${job.assistantRequestMessageId}:model`
    const toolBudgetMessageKey = `${job.assistantRequestMessageId}:tool-budget`
    const toolCallMessageKeyPrefix = `${job.assistantRequestMessageId}:tool`

    const parts: Array<
        | { type: "text"; text: string }
        | { type: "reasoning"; reasoning: string; duration?: number; details?: [] }
        | {
              type: "tool-invocation"
              toolInvocation: {
                  state: "call" | "result" | "partial-call"
                  args?: unknown
                  result?: unknown
                  toolCallId: string
                  toolName: string
              }
          }
        | { type: "file"; data: string; filename?: string; mimeType?: string }
        | Infer<typeof ErrorUIPart>
    > = []

    const uploadPromises: Promise<void>[] = []
    const totalTokenUsage = {
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: undefined as number | undefined,
        estimatedPromptCostUsd: undefined as number | undefined,
        estimatedCompletionCostUsd: undefined as number | undefined,
        contextTokens: undefined as number | undefined
    }
    const streamMetrics: { firstVisibleAtMs?: number } = {}
    const toolTelemetry = new Map<
        string,
        {
            toolName: string
            startedAt: number
            completedAt?: number
            succeeded?: boolean
        }
    >()
    const getTimeToFirstVisibleMs = () =>
        streamMetrics.firstVisibleAtMs !== undefined
            ? Math.max(0, streamMetrics.firstVisibleAtMs - job.streamStartTime)
            : undefined

    let modelCreditCommitted = false
    let shouldChargeModelReservation = false
    let toolBudgetReservation = job.toolBudgetReservation
    let toolBudgetRequest: Promise<{ allowed: boolean; bypassed?: boolean } | null> | undefined

    const commitModelCreditReservation = async () => {
        const result = await ctx.runMutation(internal.credits.commitReservedCreditForMessage, {
            userId: job.userId,
            messageKey: modelCreditMessageKey,
            threadId: job.threadId,
            messageId: job.assistantMessageId,
            ...(totalTokenUsage.estimatedCostUsd !== undefined
                ? {
                      settledMicrousd: usdToMicrousd(totalTokenUsage.estimatedCostUsd),
                      pricingSource: "openrouter_reported" as const
                  }
                : {})
        })
        modelCreditCommitted = modelCreditCommitted || result.committed
    }

    const settleModelCreditReservation = async () => {
        if (shouldChargeModelReservation || totalTokenUsage.estimatedCostUsd !== undefined) {
            try {
                await commitModelCreditReservation()
                return
            } catch (error) {
                console.error("Failed to commit model credit reservation:", error)
            }
        }

        if (modelCreditCommitted) return

        try {
            await ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
                userId: job.userId,
                messageKey: modelCreditMessageKey
            })
        } catch (error) {
            console.error("Failed to release model credit reservation:", error)
        }
    }

    const finalizeToolBudgetReservation = async () => {
        if (!toolBudgetReservation) return

        try {
            await ctx.runMutation(internal.credits.finalizeToolCallBudget, {
                userId: job.userId,
                messageKey: toolBudgetMessageKey
            })
        } catch (error) {
            console.error("Failed to finalize tool budget:", error)
        }
    }

    let telemetryEnabled = false
    let runtimeProvider: string = "unknown"
    // Whose key is paying. Hosted requests can move to the user's key before the reply starts.
    let servedBy: Exclude<Awaited<ReturnType<typeof getModel>>, ChatError> | undefined
    let sendsNativeVerbosity = false
    const getVerbosityTelemetry = () => ({
        verbosity: job.verbosity ?? "default",
        verbosity_source: job.verbositySource,
        native_verbosity: sendsNativeVerbosity
    })
    let finalized = false

    try {
        const alreadyStopped = await ctx.runQuery(internal.streams.isStreamStopped, {
            streamId: job.streamId
        })
        if (alreadyStopped) {
            await ctx.runMutation(internal.messages.finalizeStream, {
                threadId: job.threadId,
                expectedStreamId: job.streamId,
                expectedMessageId: job.assistantMessageConvexId,
                messageId: job.assistantMessageId,
                parts: [],
                metadata: {
                    modelId: job.model,
                    serverDurationMs: Date.now() - job.streamStartTime
                }
            })
            finalized = true
            await finalizeToolBudgetReservation()
            await settleModelCreditReservation()
            return
        }

        const readiness = await ctx.runQuery(internal.chat_readiness.get, {
            userId: job.userId,
            threadId: job.threadId
        })

        if (readiness.blocked || !readiness.registry || !readiness.context) {
            throw new ChatError("forbidden:chat", "Account is unavailable for generation.")
        }

        const settings = readiness.registry.settings
        telemetryEnabled = settings.telemetryEnabled !== false

        const modelData = await getModel(ctx, job.model, {
            userId: job.userId,
            reasoningEffort: job.requestedReasoningEffort,
            openRouterByokOnly: job.admittedProviderSource === "openrouter",
            registry: readiness.registry
        })
        if (modelData instanceof ChatError) {
            throw modelData
        }
        // An unmetered admission must never end up on the app's key.
        if (modelData.providerSource === "internal" && job.admittedProviderSource !== "internal") {
            throw new ChatError("bad_model:api")
        }

        let { model } = modelData
        const { modelName } = modelData
        runtimeProvider = modelData.runtimeProvider
        const displayProvider = resolveDisplayProvider(job.model, modelData.runtimeProvider)
        const selectedRegistryModel = modelData.registry.models[job.model]
        const allowedReasoningEfforts =
            getSharedAllowedReasoningEffortsForModel(selectedRegistryModel)
        const supportsReasoningToggle = allowedReasoningEfforts.includes("off")
        const supportsReasoning = allowedReasoningEfforts.length > 0
        const supportsEffortControl =
            modelData.abilities.includes("effort_control") &&
            (!OPENROUTER_ONLY_REASONING_CONTROL_MODEL_IDS.has(job.model) ||
                modelData.runtimeProvider === "openrouter")
        const maxTokens = resolveMaxOutputTokens(selectedRegistryModel)
        const contextLimits = resolveContextLimits(selectedRegistryModel, job.devContextOverride)
        const tokenizerFamily = resolveTokenizerFamily(
            job.model,
            ...(selectedRegistryModel?.adapters ?? [])
        )
        if (modelData.withReasoningEffort) {
            model = modelData.withReasoningEffort(job.effectiveReasoningEffort)
        }
        servedBy = modelData
        const generationModel =
            modelData.providerSource === "internal" && modelData.registry.providers?.openrouter
                ? withHostedFailover(model, async () => {
                      const userModelData = await getModel(ctx, job.model, {
                          userId: job.userId,
                          reasoningEffort: job.requestedReasoningEffort,
                          openRouterByokOnly: true,
                          registry: readiness.registry
                      })
                      if (userModelData instanceof ChatError) return null

                      await ctx.runMutation(internal.credits.releaseReservedCreditForMessage, {
                          userId: job.userId,
                          messageKey: modelCreditMessageKey
                      })
                      await ctx.runMutation(internal.credits.reserveCreditForMessage, {
                          userId: job.userId,
                          threadId: job.threadId,
                          messageId: job.assistantRequestMessageId,
                          messageKey: modelCreditMessageKey,
                          modelId: job.model,
                          providerSource: userModelData.providerSource,
                          ...resolveModelCreditCharge(
                              userModelData.model.modelType,
                              userModelData.providerSource
                          )
                      })
                      servedBy = userModelData
                      return userModelData.model
                  })
                : model
        sendsNativeVerbosity =
            modelData.runtimeProvider === "openrouter" &&
            Boolean(job.verbosity && selectedRegistryModel?.supportsVerbosity)

        const toolAvailability = resolveToolAvailability(settings)
        if (job.personalizationDisabled) {
            toolAvailability.supermemory = { enabled: false, fundingSource: "none" }
        }
        const modelSupportsFunctionCalling = modelData.abilities.includes("function_calling")
        const visualAvailability = getVisualAvailability({
            abilities: modelData.abilities,
            isAnonymous: job.isAnonymous,
            hasSearchKey: Boolean(process.env.BRAVE_API_KEY),
            hasPublicDelivery: Boolean(process.env.R2_PUBLIC_BASE_URL)
        })
        const callableEnabledTools = job.callableEnabledTools
        const hasPaidCallableTools = callableEnabledTools.length > 0
        const canReferenceLongTextAttachments = callableEnabledTools.includes("code_execution")
        const hasInternalImagePreparationTool =
            modelData.abilities.includes("function_calling") &&
            modelData.abilities.includes("vision")
        const availableImageModels = hasInternalImagePreparationTool
            ? getSelectableImageModels(readiness.plan)
            : []
        const availableSkillIdsForTurn = resolveAvailableSkillIds({
            enabledTools: callableEnabledTools,
            imageGenerationEnabled: hasInternalImagePreparationTool
        })
        const blockedBuiltinToolReasons = modelSupportsFunctionCalling
            ? resolveBlockedBuiltinToolReasons({
                  requestedTools: job.requestedEnabledTools,
                  callableTools: callableEnabledTools,
                  toolAvailability,
                  isAnonymous: job.isAnonymous === true,
                  personalizationDisabled: job.personalizationDisabled
              })
            : {}

        const chatSkills: ChatSkill[] = modelSupportsFunctionCalling ? readiness.context.skills : []
        const customSkillIndex = { skills: chatSkills, loadedSlugs: new Set<string>() }
        const readSkillFile = createSkillFileReader(chatSkills)
        const resolveGeneratedImageContext = createGeneratedImageContextResolver(ctx, job.userId)
        const validatePdfs = createPdfValidator(ctx)

        const persistedPersonaSnapshot = readiness.context.personaSnapshot
        const dbMessages = readiness.context.messages
        const normalizedDbMessages = Array.isArray(dbMessages) ? dbMessages : []
        const imageReferences = buildPreparedImageReferences(normalizedDbMessages, job.userId)
        const storedMessages = await dbMessagesToCore(normalizedDbMessages, modelData.abilities, {
            publicAssetBaseUrl: process.env.R2_PUBLIC_BASE_URL,
            resolveGeneratedImageContextUrl: resolveGeneratedImageContext,
            referenceLongTextAttachments: canReferenceLongTextAttachments,
            maxInlineTextAttachmentTokens: MAX_INLINE_TEXT_ATTACHMENT_TOKENS,
            attachmentReferer: job.attachmentReferer,
            validatePdfs
        })
        for (const slug of getPreviouslyLoadedCustomSkillSlugs(storedMessages, chatSkills)) {
            customSkillIndex.loadedSlugs.add(slug)
        }
        const mapped_messages = await restoreCustomSkillResults(
            storedMessages,
            chatSkills,
            readSkillFile
        )

        const getGenerationConfig = () => ({
            modelId: job.model,
            reasoningEffort: job.effectiveReasoningEffort,
            enabledTools: job.requestedEnabledTools.filter((tool) => ABILITIES.includes(tool)),
            autoSelectTools: job.autoSelectTools,
            resolvedTools: [...callableEnabledTools],
            toolCallLimitPerTurn: clampToolCallLimitPerTurn(
                job.configuredToolCallLimitPerTurn ?? settings.toolCallLimitPerTurn,
                { hasEnabledTools: true }
            ),
            resolvedToolCallLimitPerTurn: job.effectiveToolCallLimitPerTurn
        })

        let nameGenerationPromise: Promise<string | ChatError> | undefined
        if (job.shouldGenerateThreadName) {
            nameGenerationPromise = generateThreadName(
                ctx,
                job.threadId,
                mapped_messages,
                job.userId,
                settings,
                persistedPersonaSnapshot
            )
        }

        deltaWriter.write({
            type: "start",
            messageId: job.assistantMessageId,
            messageMetadata: {
                threadId: job.threadId,
                streamId: job.streamId,
                modelId: job.model,
                modelName,
                displayProvider,
                runtimeProvider: modelData.runtimeProvider,
                creditProviderSource: modelData.providerSource,
                reasoningEffort: job.effectiveReasoningEffort,
                generationConfig: getGenerationConfig(),
                ...(job.contextRouting ? { contextRouting: job.contextRouting } : {})
            }
        })

        if (job.emitAutoSelectedTools) {
            deltaWriter.write({
                type: "data-auto-selected-tools",
                data: {
                    threadId: job.threadId,
                    requestId: job.assistantRequestMessageId,
                    enabledTools: callableEnabledTools
                },
                transient: true
            })
        }

        const ensureToolBudgetReservation = async () => {
            toolBudgetRequest ??= ctx.runMutation(internal.credits.reserveToolCallBudget, {
                userId: job.userId,
                threadId: job.threadId,
                messageId: job.assistantRequestMessageId,
                messageKey: toolBudgetMessageKey,
                reservedCalls: job.effectiveToolCallLimitPerTurn,
                reservedMicrousd: job.reservedToolMicrousd
            })
            toolBudgetReservation = await toolBudgetRequest
            return toolBudgetReservation
        }

        const usesOpenRouter = modelData.runtimeProvider === "openrouter"
        const usesExplicitPromptCaching =
            usesOpenRouter && selectedRegistryModel?.explicitPromptCaching === true
        const paidTools = hasPaidCallableTools
            ? await getToolkit(
                  ctx,
                  callableEnabledTools,
                  settings,
                  {
                      consumeToolCall: async ({ toolName, toolCallId }) => {
                          if (job.deferToolBudgetReservation) {
                              if (job.effectiveToolCallLimitPerTurn <= 0) return { allowed: false }
                              const reservation = await ensureToolBudgetReservation()
                              if (!reservation?.allowed) return { allowed: false }
                          }

                          const fundingSource = getToolFundingSourceForAvailability(
                              toolName,
                              toolAvailability
                          )
                          const toolIsDeploymentFunded = fundingSource === "deployment"

                          return await ctx.runMutation(internal.credits.consumeReservedToolCall, {
                              userId: job.userId,
                              threadId: job.threadId,
                              reservationMessageKey: toolBudgetMessageKey,
                              messageId: job.assistantMessageId,
                              messageKey: `${toolCallMessageKeyPrefix}:${toolCallId}`,
                              toolCallId,
                              toolName,
                              modelId: job.model,
                              providerSource: fundingSource === "byok" ? "byok" : "internal",
                              feature: "tool",
                              counted: toolIsDeploymentFunded,
                              ...(toolIsDeploymentFunded
                                  ? {
                                        chargedMicrousd: getConfiguredToolUsageMicrousd(toolName)
                                    }
                                  : {})
                          })
                      }
                  },
                  {
                      useStrictCharts: modelData.useStrictCharts,
                      userCountry:
                          typeof job.userCountry === "string" && /^[A-Z]{2}$/.test(job.userCountry)
                              ? job.userCountry
                              : undefined
                  }
              )
            : {}
        const providerPaidTools =
            displayProvider === "xai" ? withStrictNativeNetworkTool(paidTools) : paidTools
        const internalTools = {
            ...(visualAvailability.imageSearch
                ? getImageSearchTool(ctx, job.userId, job.assistantMessageConvexId)
                : {}),
            ...getPrepareImageGenerationTool({
                enabled: hasInternalImagePreparationTool,
                references: imageReferences,
                defaults: settings.imageGenerationDefaults,
                hasPersonaStyleReference: Boolean(
                    getPortraitStyleSource(
                        persistedPersonaSnapshot?.avatarKind,
                        persistedPersonaSnapshot?.avatarValue
                    )
                ),
                imageModels: availableImageModels
            }),
            ...getAssignRoleplayPortraitTool({
                enabled: hasInternalImagePreparationTool,
                references: imageReferences,
                extractKey: extractReferenceKey,
                assign: (portrait) =>
                    ctx.runMutation(internal.roleplay_portraits.assignRoleplayPortraitInternal, {
                        threadId: job.threadId,
                        userId: job.userId,
                        ...portrait
                    })
            })
        } as Record<string, Tool>

        const availableImageSelectionSummary = hasInternalImagePreparationTool
            ? formatImageModelCapabilitySummary(availableImageModels)
            : "- None"
        const blockedTools = getBlockedBuiltinTools(blockedBuiltinToolReasons)
        const loadedSkillIds = new Set<AppSkillId>()
        const skillContext = {
            computerContext: paidTools.computer_run
                ? await getComputerContext(ctx, job.userId)
                : undefined,
            personaName: persistedPersonaSnapshot?.name,
            mathKitEnabled: callableEnabledTools.includes("mathematical_instruments"),
            imageGenerationEnabled: hasInternalImagePreparationTool,
            imageGenerationDefaults: settings.imageGenerationDefaults,
            availableImageSelectionSummary
        }
        const baseSkillIndexTokens = estimateModelMessagesTokens(
            [
                {
                    role: "system",
                    content: buildSkillIndexContext(
                        availableSkillIdsForTurn,
                        undefined,
                        undefined,
                        customSkillIndex
                    )
                }
            ],
            tokenizerFamily
        )
        const admitSkills = (skillIds: Iterable<AppSkillId>) => {
            const candidateSkillIds = new Set([...loadedSkillIds, ...skillIds])
            const additionalSkillTokens = Math.max(
                0,
                estimateModelMessagesTokens(
                    [
                        {
                            role: "system",
                            content: buildSkillIndexContext(
                                availableSkillIdsForTurn,
                                candidateSkillIds,
                                skillContext,
                                customSkillIndex
                            )
                        }
                    ],
                    tokenizerFamily
                ) - baseSkillIndexTokens
            )
            if (
                !getContextLimitViolation({
                    estimatedTokens: job.estimatedPromptTokens + additionalSkillTokens,
                    limits: contextLimits,
                    providerSource: modelData.providerSource,
                    modelId: job.model
                })
            ) {
                for (const skillId of candidateSkillIds) loadedSkillIds.add(skillId)
            }
        }
        admitSkills(job.openingSkillIds)
        if (
            availableSkillIdsForTurn.includes("roleplay") &&
            shouldPreloadRoleplay(persistedPersonaSnapshot?.roleplayFormat, mapped_messages)
        ) {
            admitSkills(["roleplay"])
        }
        admitSkills(getPreviouslyLoadedSkillIds(mapped_messages, availableSkillIdsForTurn))
        const openingSkillContext = buildSkillIndexContext(
            availableSkillIdsForTurn,
            loadedSkillIds,
            skillContext,
            customSkillIndex
        )
        const skillLoaderTools = modelSupportsFunctionCalling
            ? getLoadSkillTool({
                  availableSkillIds: availableSkillIdsForTurn,
                  context: skillContext,
                  onLoad: (skillId) => loadedSkillIds.add(skillId),
                  custom:
                      chatSkills.length > 0
                          ? {
                                skills: chatSkills,
                                loadedSlugs: customSkillIndex.loadedSlugs,
                                readFile: readSkillFile
                            }
                          : undefined
              })
            : {}
        const unguardedTools: Record<string, Tool> = {
            ...blockedTools,
            ...providerPaidTools,
            ...internalTools,
            ...skillLoaderTools
        }
        const tools = modelSupportsFunctionCalling
            ? guardSkillTools({
                  tools: unguardedTools,
                  availableSkillIds: availableSkillIdsForTurn,
                  loadedSkillIds
              })
            : unguardedTools

        const promptToolCallLimitPerTurn =
            toolBudgetReservation?.bypassed === true ? undefined : job.effectiveToolCallLimitPerTurn

        const buildCurrentTurnContext = (
            toolCallLimitPerTurn?: number,
            availableImageReferenceLabels?: string[],
            skillIndexContext?: string
        ) =>
            [
                buildCapabilityContext({
                    requestedTools: job.requestedEnabledTools,
                    enabledTools: callableEnabledTools,
                    toolAvailability,
                    modelAbilities: modelData.abilities,
                    isAnonymous: job.isAnonymous === true,
                    personalizationDisabled: job.personalizationDisabled
                }),
                buildTemporalContext(),
                buildToolBudgetContext(toolCallLimitPerTurn, {
                    computerEnabled: callableEnabledTools.includes("code_execution")
                }),
                skillIndexContext,
                job.memoryTurnContext,
                modelData.abilities.includes("function_calling") &&
                availableImageReferenceLabels?.length
                    ? buildImageReferenceContext(availableImageReferenceLabels)
                    : ""
            ]
                .filter(Boolean)
                .join("\n\n")

        const turnPrompt = buildPrompt({
            enabledTools: callableEnabledTools,
            userSettings: settings,
            includePersonalization: !job.personalizationDisabled,
            personaPrompt: persistedPersonaSnapshot?.compiledPrompt,
            personaName: persistedPersonaSnapshot?.name,
            includeTemporalContext: false,
            useSkillLoader: modelSupportsFunctionCalling,
            verbosity: job.verbosity,
            imageGenerationTool: hasInternalImagePreparationTool
                ? {
                      enabled: true,
                      availableImageSelectionSummary
                  }
                : undefined
        })

        if (telemetryEnabled) {
            await captureServerEvent({
                distinctId: job.userId,
                name: TELEMETRY_EVENTS.chatGenerationStarted,
                properties: {
                    request_id: job.streamId,
                    thread_id: String(job.threadId),
                    message_id: job.assistantMessageId,
                    model_id: job.model,
                    provider: modelData.runtimeProvider,
                    target_mode: job.targetMode,
                    enabled_tool_count: callableEnabledTools.length,
                    enabled_tool_ids: callableEnabledTools,
                    available_tool_names: Object.keys(tools),
                    ...getVerbosityTelemetry()
                }
            })
        }

        const result = streamText({
            model: generationModel,
            maxOutputTokens: maxTokens,
            stopWhen: [isStepCount(100), endsWithConfirmation],
            abortSignal: generationAbort.signal,
            tools: Object.keys(tools).length > 0 ? tools : undefined,
            prepareStep: modelSupportsFunctionCalling
                ? () => ({
                      activeTools: getActiveSkillToolNames({
                          tools,
                          availableSkillIds: availableSkillIdsForTurn,
                          loadedSkillIds
                      })
                  })
                : undefined,
            allowSystemInMessages: true,
            messages: [
                usesExplicitPromptCaching
                    ? withCacheBreakpoint({ role: "system", content: turnPrompt })
                    : { role: "system", content: turnPrompt },
                ...(usesExplicitPromptCaching && mapped_messages.length > 0
                    ? [
                          ...mapped_messages.slice(0, -1),
                          withCacheBreakpoint(mapped_messages[mapped_messages.length - 1])
                      ]
                    : mapped_messages),
                {
                    role: "system",
                    content: buildCurrentTurnContext(
                        promptToolCallLimitPerTurn,
                        imageReferences.map((reference) => `${reference.id}: ${reference.label}`),
                        modelSupportsFunctionCalling ? openingSkillContext : undefined
                    )
                }
            ],
            providerOptions: usesOpenRouter
                ? {
                      openrouter: {
                          ...buildOpenRouterProviderOptions(
                              modelData.modelId,
                              getOpenRouterRouting(
                                  settings.modelRouting,
                                  selectedRegistryModel?.preferredOpenRouterProviders
                              ),
                              job.effectiveReasoningEffort,
                              supportsEffortControl,
                              supportsReasoningToggle,
                              supportsReasoning,
                              String(job.threadId)
                          ),
                          ...(sendsNativeVerbosity
                              ? { verbosity: job.verbosity === "less" ? "low" : "high" }
                              : {}),
                          ...(usesExplicitPromptCaching
                              ? { cacheControl: EPHEMERAL_CACHE_CONTROL }
                              : {})
                      }
                  }
                : undefined
        })

        const transformedStream = result.stream.pipeThrough(
            manualStreamTransform(
                parts,
                totalTokenUsage,
                uploadPromises,
                job.userId,
                ctx,
                streamMetrics,
                {
                    allowReasoning: job.effectiveReasoningEffort !== "off",
                    getProviderErrorSource: () =>
                        servedBy && servedBy.providerSource !== "internal"
                            ? { keySource: "byok", providerName: servedBy.providerName }
                            : { keySource: "hosted" },
                    onFirstVisible: () => {
                        shouldChargeModelReservation = true
                    },
                    onToolCall: ({ toolCallId, toolName }) => {
                        toolTelemetry.set(toolCallId, {
                            toolName,
                            startedAt: Date.now()
                        })
                    },
                    onToolResult: ({ toolCallId, toolName, succeeded }) => {
                        const existing = toolTelemetry.get(toolCallId)
                        toolTelemetry.set(toolCallId, {
                            toolName,
                            startedAt: existing?.startedAt ?? Date.now(),
                            completedAt: Date.now(),
                            succeeded
                        })
                    }
                }
            )
        )

        const reader = transformedStream.getReader()
        try {
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                deltaWriter.write(value)
                if (deltaWriter.isStopped()) break
            }
        } catch (streamError) {
            if (!deltaWriter.isStopped() && !isAbortError(streamError)) {
                throw streamError
            }
        } finally {
            reader.releaseLock()
        }

        await Promise.allSettled(uploadPromises)

        let finishReason = "stop"
        try {
            finishReason = await result.finishReason
        } catch (finishError) {
            if (deltaWriter.isStopped() || isAbortError(finishError)) {
                finishReason = "stop"
            } else {
                throw finishError
            }
        }

        const completedToolCallIds = new Set(
            parts.flatMap((part) =>
                part.type === "tool-invocation" && part.toolInvocation.state === "result"
                    ? [part.toolInvocation.toolCallId]
                    : []
            )
        )
        const usedToolNames = Array.from(
            new Set(
                parts.flatMap((part) =>
                    part.type === "tool-invocation" && part.toolInvocation.state === "result"
                        ? [part.toolInvocation.toolName]
                        : []
                )
            )
        )

        const { resolveVisuals } = visualAvailability
        const visualStatus = parts.some(
            (part) => part.type === "text" && collectVisualRequests(part.text).length > 0
        )
            ? resolveVisuals
                ? ("pending" as const)
                : ("failed" as const)
            : undefined

        const contextAnchor =
            // A terminal call and its output were never in the final input. Count from the previous anchor.
            finishReason !== "tool-calls" &&
            totalTokenUsage.contextTokens &&
            totalTokenUsage.contextTokens > 0
                ? {
                      inputTokens: totalTokenUsage.contextTokens,
                      ...(job.estimatedSystemTokens !== undefined
                          ? { systemTokens: job.estimatedSystemTokens }
                          : {})
                  }
                : undefined

        const modelCreditCharge = resolveModelCreditCharge(
            servedBy.model.modelType,
            servedBy.providerSource
        )
        const finalMetadata = {
            modelId: job.model,
            modelName,
            displayProvider,
            runtimeProvider: modelData.runtimeProvider,
            reasoningEffort: job.effectiveReasoningEffort,
            generationConfig: getGenerationConfig(),
            promptTokens: totalTokenUsage.promptTokens,
            completionTokens: totalTokenUsage.completionTokens,
            reasoningTokens: totalTokenUsage.reasoningTokens,
            totalTokens: totalTokenUsage.totalTokens,
            estimatedCostUsd: totalTokenUsage.estimatedCostUsd,
            estimatedPromptCostUsd: totalTokenUsage.estimatedPromptCostUsd,
            estimatedCompletionCostUsd: totalTokenUsage.estimatedCompletionCostUsd,
            creditProviderSource: servedBy.providerSource,
            creditBucket: "none" as const,
            creditFeature: modelCreditCharge.feature,
            creditUnits: 0,
            creditCounted: modelCreditCharge.counted,
            serverDurationMs: Date.now() - job.streamStartTime,
            timeToFirstVisibleMs: getTimeToFirstVisibleMs(),
            ...(contextAnchor ? { contextAnchor } : {}),
            ...(job.contextRouting ? { contextRouting: job.contextRouting } : {})
        }

        if (!deltaWriter.isStopped()) {
            deltaWriter.write({
                type: "finish",
                finishReason: finishReason as Parameters<typeof deltaWriter.write>[0] extends {
                    finishReason?: infer R
                }
                    ? R
                    : never,
                messageMetadata: {
                    ...(visualStatus ? { visualStatus } : {}),
                    threadId: job.threadId,
                    streamId: job.streamId,
                    ...finalMetadata
                }
            } as Parameters<typeof deltaWriter.write>[0])
        }
        await deltaWriter.close()

        const finalParts =
            parts.length > 0 || deltaWriter.isStopped()
                ? parts
                : [
                      {
                          type: "error" as const,
                          error: {
                              code: "no-response",
                              message: "The model did not generate a response. Please try again."
                          }
                      }
                  ]

        await ctx.runMutation(internal.messages.finalizeStream, {
            resolveVisuals,
            threadId: job.threadId,
            expectedStreamId: job.streamId,
            expectedMessageId: job.assistantMessageConvexId,
            messageId: job.assistantMessageId,
            parts: finalParts,
            metadata: finalMetadata
        })
        finalized = true

        if (job.memoryEnabledForTurn && finishReason !== "error" && !deltaWriter.isStopped()) {
            const conversationTurn = prepareSupermemoryConversationTurn({
                userParts: job.userMessageParts,
                assistantParts: parts
            })
            if (conversationTurn) {
                try {
                    await ctx.scheduler.runAfter(
                        0,
                        internal.supermemory_node.ingestConversationTurn,
                        {
                            userId: job.userId,
                            threadId: job.threadId,
                            content: conversationTurn
                        }
                    )
                } catch (error) {
                    console.error(
                        "[cvx][chat][memory] Failed to schedule conversation ingestion:",
                        error
                    )
                }
            }
        }

        await finalizeToolBudgetReservation()
        await settleModelCreditReservation()

        if (telemetryEnabled) {
            const durationMs = Date.now() - job.streamStartTime
            await Promise.all([
                captureServerEvent({
                    distinctId: job.userId,
                    name: TELEMETRY_EVENTS.chatGenerationCompleted,
                    properties: {
                        request_id: job.streamId,
                        thread_id: String(job.threadId),
                        message_id: job.assistantMessageId,
                        model_id: job.model,
                        provider: modelData.runtimeProvider,
                        target_mode: job.targetMode,
                        finish_reason: finishReason,
                        duration_ms: durationMs,
                        time_to_first_visible_ms: getTimeToFirstVisibleMs() ?? null,
                        prompt_tokens: totalTokenUsage.promptTokens,
                        completion_tokens: totalTokenUsage.completionTokens,
                        reasoning_tokens: totalTokenUsage.reasoningTokens,
                        tool_call_count: completedToolCallIds.size,
                        used_tool_names: usedToolNames,
                        estimated_cost_usd: totalTokenUsage.estimatedCostUsd ?? null,
                        ...getVerbosityTelemetry()
                    }
                }),
                captureServerAiGeneration({
                    distinctId: job.userId,
                    traceId: job.streamId,
                    generationId: job.streamId,
                    sessionId: String(job.threadId),
                    model: job.model,
                    provider: modelData.runtimeProvider,
                    latencyMs: durationMs,
                    inputTokens: totalTokenUsage.promptTokens,
                    outputTokens: totalTokenUsage.completionTokens,
                    totalCostUsd: totalTokenUsage.estimatedCostUsd,
                    finishReason,
                    functionName: "chat-generation",
                    targetMode: job.targetMode,
                    enabledToolIds: callableEnabledTools,
                    usedToolNames
                }),
                ...Array.from(toolTelemetry.entries()).flatMap(([toolCallId, toolCall]) =>
                    toolCall.completedAt === undefined || toolCall.succeeded === undefined
                        ? []
                        : [
                              captureServerAiSpan({
                                  distinctId: job.userId,
                                  traceId: job.streamId,
                                  sessionId: String(job.threadId),
                                  spanId: toolCallId,
                                  spanName: toolCall.toolName,
                                  latencyMs: toolCall.completedAt - toolCall.startedAt,
                                  isError: !toolCall.succeeded
                              })
                          ]
                )
            ])
        }

        if (nameGenerationPromise) {
            try {
                await nameGenerationPromise
            } catch (error) {
                console.error("[cvx][chat][thread-name] Failed to generate thread name:", error)
            }
        }
    } catch (error) {
        console.error("[cvx][chat][stream] Fatal error:", error)
        await deltaWriter.close().catch(() => {})

        if (!finalized) {
            try {
                await ctx.runMutation(internal.messages.finalizeStream, {
                    threadId: job.threadId,
                    expectedStreamId: job.streamId,
                    expectedMessageId: job.assistantMessageConvexId,
                    messageId: job.assistantMessageId,
                    parts:
                        parts.length > 0
                            ? parts
                            : [
                                  {
                                      type: "error",
                                      error: {
                                          code: "stream_error",
                                          message:
                                              error instanceof ChatError && error.cause
                                                  ? error.cause
                                                  : "Stream error occurred. Please try again."
                                      }
                                  }
                              ],
                    metadata: {
                        modelId: job.model,
                        ...(servedBy ? { creditProviderSource: servedBy.providerSource } : {}),
                        serverDurationMs: Date.now() - job.streamStartTime
                    }
                })
            } catch (finalizeError) {
                console.error("[cvx][chat][stream] Failed to finalize after error:", finalizeError)
                await ctx
                    .runMutation(internal.threads.updateThreadStreamingState, {
                        threadId: job.threadId,
                        expectedStreamId: job.streamId,
                        isLive: false
                    })
                    .catch(() => {})
            }
        }

        await finalizeToolBudgetReservation()
        await settleModelCreditReservation()

        if (telemetryEnabled) {
            await Promise.all([
                captureServerEvent({
                    distinctId: job.userId,
                    name: TELEMETRY_EVENTS.chatGenerationFailed,
                    properties: {
                        request_id: job.streamId,
                        thread_id: String(job.threadId),
                        message_id: job.assistantMessageId,
                        model_id: job.model,
                        provider: runtimeProvider,
                        target_mode: job.targetMode,
                        duration_ms: Date.now() - job.streamStartTime,
                        error_type: getErrorType(error)
                    }
                }),
                captureServerException({
                    distinctId: job.userId,
                    error,
                    properties: {
                        request_id: job.streamId,
                        thread_id: String(job.threadId),
                        message_id: job.assistantMessageId,
                        model_id: job.model,
                        provider: runtimeProvider,
                        surface: "chat_stream"
                    }
                }),
                captureServerAiGeneration({
                    distinctId: job.userId,
                    traceId: job.streamId,
                    generationId: job.streamId,
                    sessionId: String(job.threadId),
                    model: job.model,
                    provider: runtimeProvider,
                    latencyMs: Date.now() - job.streamStartTime,
                    isError: true,
                    errorType: getErrorType(error),
                    functionName: "chat-generation",
                    targetMode: job.targetMode,
                    enabledToolIds: job.callableEnabledTools
                })
            ])
        }
    }
}

export const runTurn = internalAction({
    args: {
        job: v.any()
    },
    handler: async (ctx, { job }) => {
        await executeTurnStream(ctx, job as TurnStreamJob)
    }
})
