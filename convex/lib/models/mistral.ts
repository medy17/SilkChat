import type { RegistryKey, SharedModel } from "./types"

const openRouterTextAdapters = (modelId: string): RegistryKey[] => [`openrouter:${modelId}`]

export const MISTRAL_MODELS: SharedModel[] = [
    {
        id: "mistral-5-flash",
        name: "Mistral 5 Flash",
        addedOn: "2026-12-19",
        shortName: "Mistral 5 Flash",
        shortDescription:
            "Open-weight Mistral 5 preview with image input, always-on reasoning, and a million-token context",
        description:
            "Mistral 5 Flash is an open-weight preview from Mistral AI's fifth generation, a mixture-of-experts model of about 422B parameters with roughly 24B active per token. It always reasons before answering, reads images, and holds a million-token context at a very low token price, which suits coding sessions, tool-driven research, and analysis across long documents.",
        releaseOrder: 20261217,
        adapters: openRouterTextAdapters("mistralai/mistral-5-flash"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 262_144,
        inputUsdPer1MTokens: 0.084,
        outputUsdPer1MTokens: 0.24,
        supportsDisablingReasoning: false,
        reasoningEfforts: ["low", "high"],
        defaultReasoningEffort: "high",
        developer: "Mistral AI"
    },
    {
        id: "mistral-5-nano",
        name: "Mistral 5 Nano",
        addedOn: "2026-12-19",
        shortName: "Mistral 5 Nano",
        shortDescription:
            "Compact open-weight Mistral 5 preview for low-latency reasoning with image input",
        description:
            "Mistral 5 Nano is the compact open-weight preview of Mistral AI's fifth generation, a mixture-of-experts model of about 95B parameters with roughly 7B active per token. It always reasons, reads images, and keeps a million-token context, with low effort trimming its thinking for quick replies. It suits high-volume chat, image questions, and coding help where response time matters.",
        releaseOrder: 20261217,
        adapters: openRouterTextAdapters("mistralai/mistral-5-nano"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 262_144,
        inputUsdPer1MTokens: 0.042,
        outputUsdPer1MTokens: 0.12,
        supportsDisablingReasoning: false,
        reasoningEfforts: ["low", "high"],
        defaultReasoningEffort: "high",
        developer: "Mistral AI"
    },
    {
        id: "mistral-large-4",
        name: "Mistral Large 4",
        addedOn: "2026-10-06",
        shortName: "Mistral Large 4",
        shortDescription:
            "Preview of Mistral's trillion-parameter flagship with vision and a million-token context",
        description:
            "Mistral Large 4 is a public preview of Mistral AI's Large-tier flagship, a mixture-of-experts model of about 1.05T parameters with roughly 50B active per token and a dedicated vision encoder. It reasons by default, reads images, and holds a million-token context, which suits long-document analysis, multilingual writing, and work across large codebases.",
        releaseOrder: 20261006,
        adapters: openRouterTextAdapters("mistralai/mistral-large-4-0"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 262_144,
        inputUsdPer1MTokens: 0.68,
        outputUsdPer1MTokens: 2.09,
        supportsDisablingReasoning: true,
        reasoningEfforts: ["off", "high"],
        defaultReasoningEffort: "high",
        developer: "Mistral AI"
    },
    {
        id: "mistral-medium-3.5",
        name: "Mistral Medium 3.5",
        addedOn: "2026-04-30",
        shortName: "Mistral Medium 3.5",
        shortDescription:
            "Dense 128B Mistral model that merges its reasoning and coding lines into one",
        description:
            "Mistral Medium 3.5 is a dense 128B open-weight model from Mistral AI and its first to merge the Magistral reasoning line and Devstral coding line into one set of weights. It reasons by default, reads images and PDFs, and keeps a 256K context, which suits code review, document-heavy analysis, and sessions that move between planning and implementation.",
        releaseOrder: 20260430,
        adapters: openRouterTextAdapters("mistralai/mistral-medium-3-5"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 262_144,
        maxTokens: 209_715,
        inputUsdPer1MTokens: 1.5,
        outputUsdPer1MTokens: 7.5,
        supportsDisablingReasoning: true,
        reasoningEfforts: ["off", "high"],
        defaultReasoningEffort: "high",
        developer: "Mistral AI",
        // OpenRouter removes mistralai/mistral-medium-3-5 on this date, ahead of Mistral's 2027-04-30 retirement.
        sunsetOn: "2027-01-31",
        replacementId: "mistral-large-4"
    },
    {
        id: "mistral-small-4",
        name: "Mistral Small 4",
        addedOn: "2026-03-16",
        shortName: "Mistral Small 4",
        shortDescription:
            "Fast Mistral mixture-of-experts model with vision that reasons only when asked",
        description:
            "Mistral Small 4 is a 119B-parameter mixture-of-experts model from Mistral AI with about 6B active per token, released under Apache 2.0. It folds Mistral's reasoning, vision, and coding models into one, answers directly by default, and reasons when switched on. It suits quick everyday chat, questions about images, and high-volume coding help where latency matters.",
        releaseOrder: 20260316,
        adapters: openRouterTextAdapters("mistralai/mistral-small-2603"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 262_144,
        maxTokens: 209_715,
        inputUsdPer1MTokens: 0.15,
        outputUsdPer1MTokens: 0.6,
        supportsDisablingReasoning: true,
        reasoningEfforts: ["off", "high"],
        defaultReasoningEffort: "off",
        developer: "Mistral AI",
        replacementId: "mistral-5-nano"
    }
]
