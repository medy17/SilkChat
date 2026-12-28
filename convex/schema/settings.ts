import { type Infer, v } from "convex/values"
import { CoreProviders } from "../lib/models"
import { ModelRoutingMode } from "./model_routing"

const CoreProvidersSchema = v.union(
    ...CoreProviders.map((p) => v.literal(p)),
    v.literal("openrouter")
)

export const CoreAIProvider = v.object({
    enabled: v.boolean(),
    encryptedKey: v.string(),
    usageMode: v.optional(v.union(v.literal("priority"), v.literal("fallback"))),
    authMode: v.optional(v.union(v.literal("ai-studio"), v.literal("vertex")))
})

const GoogleAuthModeSchema = v.union(v.literal("ai-studio"), v.literal("vertex"))
export type GoogleAuthMode = Infer<typeof GoogleAuthModeSchema>

// "chat" and "responses" are OpenAI-compatible; "ollama" speaks Ollama's native chat API,
// which carries thinking controls and the context size per request.
export const CustomProviderApiModeSchema = v.union(
    v.literal("chat"),
    v.literal("responses"),
    v.literal("ollama")
)
export type CustomProviderApiMode = Infer<typeof CustomProviderApiModeSchema>

export const CustomAIProvider = v.object({
    name: v.string(),
    enabled: v.boolean(),
    endpoint: v.string(),
    apiMode: v.optional(CustomProviderApiModeSchema),
    encryptedKey: v.string()
})

export const UserCustomization = v.object({
    name: v.optional(v.string()),
    aiPersonality: v.optional(v.string()),
    additionalContext: v.optional(v.string())
})

export const ResponseStyleLevel = v.union(v.literal("less"), v.literal("more"))

// Unlike other response-style fields, unset means Auto, so "default" is stored explicitly.
export const VerbosityLevel = v.union(v.literal("less"), v.literal("default"), v.literal("more"))
export type Verbosity = Infer<typeof VerbosityLevel>

export const ResponseStyle = v.object({
    verbosity: v.optional(VerbosityLevel),
    warmth: v.optional(ResponseStyleLevel),
    enthusiasm: v.optional(ResponseStyleLevel),
    structure: v.optional(ResponseStyleLevel),
    emoji: v.optional(ResponseStyleLevel),
    profanity: v.optional(ResponseStyleLevel)
})

export const ImageResolutionSchema = v.union(v.literal("1K"), v.literal("2K"), v.literal("4K"))

// Per-user defaults for the SilkScreen image tool. These are soft preferences: they
// fill fields the model leaves empty, are overridden by an explicit model choice, and
// are always clamped to what the chosen model actually supports (see
// validatePreparedImageRequest).
export const ImageGenerationDefaults = v.object({
    resolution: v.optional(ImageResolutionSchema),
    variants: v.optional(v.number())
})

const ModelAbilitySchema = v.union(
    v.literal("reasoning"),
    v.literal("vision"),
    v.literal("function_calling"),
    v.literal("native_pdf"),
    v.literal("effort_control")
)
export type ModelAbility = Infer<typeof ModelAbilitySchema>
export const StoredModelAbilitySchema = v.union(ModelAbilitySchema, v.literal("pdf"))
export type StoredModelAbility = Infer<typeof StoredModelAbilitySchema>

export const ReasoningEffortTierSchema = v.union(
    v.literal("off"),
    v.literal("minimal"),
    v.literal("low"),
    v.literal("medium"),
    v.literal("high"),
    v.literal("xhigh"),
    v.literal("max")
)

// Reasoning levels a custom OpenRouter model offers; "off" means it can be turned off.
// Unset keeps the legacy behavior: reasoning always on, no level picker.
const CustomModelReasoningFields = {
    reasoningEfforts: v.optional(v.array(ReasoningEffortTierSchema)),
    defaultReasoningEffort: v.optional(ReasoningEffortTierSchema)
}

export const CustomModel = v.object({
    enabled: v.boolean(),
    name: v.optional(v.string()),
    modelId: v.string(),
    providerId: v.union(CoreProvidersSchema, v.string()),
    contextLength: v.number(),
    maxTokens: v.number(),
    abilities: v.array(StoredModelAbilitySchema),
    // Shown in the model picker; prefilled from OpenRouter and editable.
    description: v.optional(v.string()),
    ...CustomModelReasoningFields
})

// The user's own ComfyUI. Kept apart from customAIProviders, which are all for chat.
export const ComfyUIConnection = v.object({
    enabled: v.boolean(),
    endpoint: v.string(),
    encryptedKey: v.string()
})

export const ComfyUIModel = v.object({
    id: v.string(),
    name: v.string(),
    // The workflow's file name on the ComfyUI server.
    workflowId: v.string(),
    // Larger resolutions picked for a run are lowered to this one.
    maxResolution: ImageResolutionSchema,
    // With any, the workflow edits an image and can't run without one.
    maxReferenceImages: v.number(),
    enabled: v.boolean()
})

export const NonSensitiveUserSettings = v.object({
    userId: v.string(),
    // Transitional storage compatibility. Search is now deployment-funded through
    // Perplexity; these fields can be removed after existing settings are migrated.
    searchProvider: v.optional(
        v.union(
            v.literal("firecrawl"),
            v.literal("brave"),
            v.literal("tavily"),
            v.literal("serper")
        )
    ),
    searchIncludeSourcesByDefault: v.optional(v.boolean()),
    customModels: v.record(v.string(), CustomModel),
    titleGenerationModel: v.string(),
    toolCallLimitPerTurn: v.optional(v.number()),
    customThemes: v.optional(v.array(v.string())),
    // Undefined until the user first changes the list; pickers show defaults until then.
    favoriteModelIds: v.optional(v.array(v.string())),
    favoritePersonaKeys: v.optional(v.array(v.string())),
    invertSendNewlineBehavior: v.optional(v.boolean()),
    // Undefined counts as on.
    showCommemorativeDays: v.optional(v.boolean()),
    telemetryEnabled: v.optional(v.boolean()),
    modelRouting: v.optional(ModelRoutingMode),
    customization: v.optional(UserCustomization),
    responseStyle: v.optional(ResponseStyle),
    imageGenerationDefaults: v.optional(ImageGenerationDefaults),
    onboardingCompleted: v.optional(v.boolean())
})

export const GeneralProviderConfig = v.object({
    enabled: v.boolean(),
    encryptedKey: v.string()
})

export const BraveProviderConfig = v.object({
    enabled: v.boolean(),
    encryptedKey: v.string(),
    country: v.optional(v.string()),
    searchLang: v.optional(v.string()),
    safesearch: v.optional(v.union(v.literal("off"), v.literal("moderate"), v.literal("strict")))
})

export const SerperProviderConfig = v.object({
    enabled: v.boolean(),
    encryptedKey: v.string(),
    language: v.optional(v.string()), // language
    country: v.optional(v.string()) // country
})

export const UserSettings = v.object({
    ...NonSensitiveUserSettings.fields,
    coreAIProviders: v.record(v.string(), CoreAIProvider),
    customAIProviders: v.record(v.string(), CustomAIProvider),
    comfyUI: v.optional(ComfyUIConnection),
    comfyUIModels: v.optional(v.array(ComfyUIModel)),
    generalProviders: v.object({
        // Transitional storage compatibility for retired per-user Supermemory keys.
        supermemory: v.optional(GeneralProviderConfig),
        // Transitional storage compatibility for retired search BYOK keys.
        firecrawl: v.optional(GeneralProviderConfig),
        tavily: v.optional(GeneralProviderConfig),
        brave: v.optional(BraveProviderConfig),
        serper: v.optional(SerperProviderConfig)
    })
})
