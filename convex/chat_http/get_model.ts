"use node"

import { ChatError } from "@/lib/errors"
import type { ReasoningEffort } from "@/lib/model-store"
import { createOpenAI } from "@ai-sdk/openai"
import type { LanguageModelV4 } from "@ai-sdk/provider"
import { wrapLanguageModel } from "ai"
// The browser build talks to Ollama over fetch; the default entry pulls in Node built-ins,
// which the V8 runtime behind the chat route can't load.
import { type OllamaChatSettings, createOllama } from "ai-sdk-ollama/browser"
import { internal } from "../_generated/api"
import type { ActionCtx } from "../_generated/server"
import { getUserIdentity } from "../lib/identity"
import { resolveReasoningEffortForModel } from "../lib/models/reasoning"
import { normalizeOllamaBaseUrl, resolveOllamaThink } from "../lib/ollama"
import { type ProviderCredentials, createOpenRouterProvider } from "../lib/provider_factory"
import {
    applyModelRouting,
    getOpenRouterRouting,
    getRoutedOpenRouterModelId
} from "../lib/model_routing"
import type { UserRegistry } from "../settings"
import type { ModelRoutingMode } from "../schema/model_routing"

type TextModel = LanguageModelV4 & { modelType: "text" }
const asTextModel = (model: LanguageModelV4) => Object.assign(model, { modelType: "text" as const })

export const getModel = async (
    ctx: ActionCtx,
    modelId: string,
    options?: {
        /** App features outside chat replies: always the app's key, never the user's. */
        internalOnly?: boolean
        openRouterByokOnly?: boolean
        reasoningEffort?: ReasoningEffort
        registry?: UserRegistry
        modelRouting?: ModelRoutingMode
        userId?: string
    }
) => {
    let userId = options?.userId
    if (!userId) {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) throw new ChatError("unauthorized:chat")
        userId = user.id
    }

    const registry: UserRegistry =
        options?.registry ??
        (await ctx.runQuery(internal.settings.getUserRegistryInternal, {
            userId
        }))

    if (!(modelId in registry.models)) return new ChatError("bad_model:api")

    const registeredModel = registry.models[modelId]
    if (!registeredModel) return new ChatError("bad_model:api")
    const mode = options?.modelRouting ?? registry.settings?.modelRouting ?? "silkchat"
    const model = applyModelRouting(registeredModel, mode)
    if (model.routingUnavailableReason)
        return new ChatError("bad_model:api", model.routingUnavailableReason)
    if (model.unavailableReason) return new ChatError("bad_model:api", model.unavailableReason)
    const routing = getOpenRouterRouting(mode, model.preferredOpenRouterProviders)
    if (model.mode === "text-to-speech")
        return new ChatError("bad_model:api", "Speech models cannot generate chat responses")
    if (model.mode === "decision")
        return new ChatError("bad_model:api", "Decision models cannot generate chat responses")
    if (!model.adapters.length) return new ChatError("bad_model:api", "No adapters found for model")

    const isCustomModel = Boolean(model.customProviderId)
    const hasAppKey = Boolean(process.env.OPENROUTER_API_KEY?.trim())
    if (options?.internalOnly && (isCustomModel || !hasAppKey)) {
        return new ChatError("bad_model:api", "No internal adapters found for model")
    }

    let finalModel: LanguageModelV4
    /** Rebuilds the model for a resolved reasoning level, for providers that take it per model. */
    let withReasoningEffort: ((effort: ReasoningEffort) => TextModel) | undefined
    let providerSource: "internal" | "openrouter" | "custom"
    let runtimeProvider: "openrouter" | "custom"
    /** The user's provider label, for BYOK error copy. */
    let providerName: string | undefined

    if (!isCustomModel || model.customProviderId === "openrouter") {
        const openRouterModelId = isCustomModel
            ? model.id
            : model.adapters
                  .find((adapter) => adapter.startsWith("openrouter:"))
                  ?.slice("openrouter:".length)
        if (!openRouterModelId) return new ChatError("bad_model:api")

        // Fallback mode starts on the app's key. The chat route and stream ask for the user's key
        // with openRouterByokOnly once hosted can't serve the request.
        const userProvider = options?.internalOnly ? undefined : registry.providers.openrouter
        const canUseAppKey = hasAppKey && !isCustomModel && !options?.openRouterByokOnly
        let credentials: ProviderCredentials
        if (canUseAppKey && userProvider?.usageMode !== "priority") {
            credentials = { source: "internal" }
        } else if (userProvider?.key.trim()) {
            credentials = { source: "user", apiKey: userProvider.key }
        } else {
            return new ChatError("bad_model:api")
        }

        const openRouterModel = createOpenRouterProvider(credentials).chat(
            getRoutedOpenRouterModelId(openRouterModelId, mode),
            { provider: routing }
        )
        // The provider only claims URLs ending in a few image extensions, and the AI SDK downloads
        // the rest through Convex. OpenRouter fetches any image URL itself.
        finalModel = Object.assign(openRouterModel, {
            supportedUrls: {
                ...openRouterModel.supportedUrls,
                "image/*": [/^https?:\/\//i, /^data:image\//i]
            }
        })
        providerSource = credentials.source === "internal" ? "internal" : "openrouter"
        providerName = "OpenRouter"
        runtimeProvider = "openrouter"
    } else {
        const provider = registry.providers[model.customProviderId ?? ""]
        if (options?.openRouterByokOnly || !provider?.endpoint) {
            console.error(`Provider ${model.customProviderId} is missing or has no endpoint`)
            return new ChatError("bad_model:api")
        }

        if (provider.apiMode === "ollama") {
            const ollama = createOllama({
                baseURL: normalizeOllamaBaseUrl(provider.endpoint),
                apiKey: provider.key || undefined
            })
            const createOllamaModel = (effort: ReasoningEffort | null | undefined) =>
                asTextModel(
                    wrapLanguageModel({
                        model: ollama.chat(model.id, {
                            // The client types only low/medium/high, but the server takes any
                            // level a model declares, and only server-reported levels are stored.
                            think: resolveOllamaThink(model, effort) as OllamaChatSettings["think"],
                            // The window SilkChat budgets for, so the server never truncates
                            // a prompt SilkChat thinks fits.
                            options: model.contextLength ? { num_ctx: model.contextLength } : {},
                            reliableToolCalling: false
                        }),
                        middleware: {
                            specificationVersion: "v4",
                            // Ollama only takes inline image data, so the SDK must download
                            // every URL rather than pass it through.
                            overrideSupportedUrls: () => ({})
                        }
                    })
                )
            finalModel = createOllamaModel(
                resolveReasoningEffortForModel(model, options?.reasoningEffort)
            )
            withReasoningEffort = createOllamaModel
        } else {
            const sdkProvider = createOpenAI({
                baseURL: provider.endpoint,
                apiKey: provider.key,
                name: provider.name
            })
            finalModel =
                provider.apiMode === "responses"
                    ? wrapLanguageModel({
                          model: sdkProvider.responses(model.id),
                          middleware: {
                              specificationVersion: "v4",
                              // The SDK assumes OpenAI's stored responses and replays earlier tool
                              // calls and reasoning as item references, which other servers can't
                              // resolve. Unstored, every step sends the full items.
                              transformParams: async ({ params }) => ({
                                  ...params,
                                  providerOptions: {
                                      ...params.providerOptions,
                                      openai: { ...params.providerOptions?.openai, store: false }
                                  }
                              })
                          }
                      })
                    : sdkProvider.chat(model.id)
        }
        providerSource = "custom"
        providerName = provider.name
        runtimeProvider = "custom"
    }

    console.log("[getModel]", { modelId, providerSource })

    return {
        model: asTextModel(finalModel),
        withReasoningEffort,
        abilities: model.abilities,
        useStrictCharts: model.useStrictCharts,
        registry,
        modelId: model.id,
        modelName: model.name ?? model.id,
        providerSource,
        runtimeProvider,
        providerName,
        routing,
        runtimeApiKey: undefined,
        availableToPickFor: model.availableToPickFor,
        availableToPickForReasoningEfforts: model.availableToPickForReasoningEfforts
    }
}
