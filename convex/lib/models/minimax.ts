import type { RegistryKey, SharedModel } from "./types"

const openRouterTextAdapters = (modelId: string): RegistryKey[] => [`openrouter:${modelId}`]

export const MINIMAX_MODELS: SharedModel[] = [
    {
        id: "minimax-m4",
        name: "MiniMax M4",
        addedOn: "2026-12-05",
        shortName: "M4",
        shortDescription:
            "MiniMax's 2.74T flagship multimodal model for complex software engineering, tool use, and million-token analysis",
        description:
            "MiniMax M4 is MiniMax's 2.74T mixture-of-experts flagship (66B active), pairing block-sparse attention with large-scale RL and multi-teacher distillation. It processes text, images, and video across a million-token window with always-on, adjustable reasoning and steady multi-step tool execution. It shines on complex software engineering, deep research, and sustained multi-file work.",
        releaseOrder: 20261203,
        adapters: openRouterTextAdapters("minimax/minimax-m4"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_000_000,
        maxTokens: 524_288,
        inputUsdPer1MTokens: 0.8,
        outputUsdPer1MTokens: 3.1,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "high",
        developer: "MiniMax"
    },
    {
        id: "minimax-m3",
        name: "MiniMax M3",
        shortName: "M3",
        shortDescription:
            "Previous-generation MiniMax model for coding, long context, and vision at low cost",
        description:
            "MiniMax's previous-generation multimodal model for coding, tool-driven workflows, and large-context analysis at low inference costs.",
        addedOn: "2026-06-01",
        releaseOrder: 20260601,
        adapters: openRouterTextAdapters("minimax/minimax-m3"),
        abilities: ["reasoning", "vision", "function_calling"],
        contextLength: 1_048_576,
        supportsDisablingReasoning: true,
        developer: "MiniMax",
        replacementId: "minimax-m4"
    },
    {
        id: "minimax-m2.7",
        name: "MiniMax M2.7",
        shortName: "M2.7",
        shortDescription: "MiniMax productivity model for agentic engineering and office workflows",
        description:
            "MiniMax's earlier model tuned for autonomous productivity tasks, software engineering, and multi-step tool workflows.",
        addedOn: "2026-03-18",
        releaseOrder: 20260318,
        adapters: openRouterTextAdapters("minimax/minimax-m2.7"),
        abilities: ["reasoning", "function_calling"],
        contextLength: 196_608,
        developer: "MiniMax",
        replacementId: "minimax-m3"
    }
]
