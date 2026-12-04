import type { RegistryKey, SharedModel } from "./types"

const openRouterTextAdapters = (modelId: string): RegistryKey[] => [`openrouter:${modelId}`]

export const QWEN_MODELS: SharedModel[] = [
    {
        id: "qwen4-35b-a3b",
        name: "Qwen4 35B A3B",
        addedOn: "2026-12-05",
        shortName: "Qwen4 35B A3B",
        shortDescription:
            "Alibaba's compact 35B open-weight Qwen4 model with 3B active parameters, million-token context, vision, and toggleable reasoning",
        description:
            "Qwen4 35B A3B is Alibaba's open-weight sparse mixture-of-experts model, activating 3B of 35B parameters with hybrid linear and sparse attention and multi-token prediction. It keeps memory lean across a million-token window, reads text, images, and video, and lets you turn reasoning off or dial its effort. It suits fast, low-cost coding, tool-driven workflows, and large-document analysis.",
        releaseOrder: 20261203,
        adapters: openRouterTextAdapters("qwen/qwen4-35b-a3b"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 0.06,
        outputUsdPer1MTokens: 0.36,
        supportsDisablingReasoning: true,
        reasoningEfforts: ["off", "low", "high"],
        defaultReasoningEffort: "high",
        developer: "Qwen"
    },
    {
        id: "qwen3.8-max-0902",
        name: "Qwen3.8 Max 0902",
        addedOn: "2026-09-10",
        shortName: "Qwen3.8 Max",
        shortDescription:
            "Qwen's multimodal Max checkpoint post-trained for software projects, tool orchestration, and chart reasoning",
        description:
            "Qwen3.8 Max 0902 is Alibaba's 2.4-trillion-parameter mixture-of-experts checkpoint, post-trained for multi-step software projects and tool orchestration. Its million-token context and image understanding support chart reasoning and document parsing, with always-on reasoning and configurable effort.",
        releaseOrder: 20260903,
        adapters: openRouterTextAdapters("qwen/qwen3.8-max-0902"),
        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
        contextLength: 1_000_000,
        maxTokens: 131_072,
        inputUsdPer1MTokens: 2,
        outputUsdPer1MTokens: 6,
        reasoningEfforts: ["minimal", "low", "medium", "high"],
        defaultReasoningEffort: "high",
        developer: "Qwen"
    },
    {
        id: "qwen3.8-2.4t-a95b",
        name: "Qwen3.8 2.4T A95B",
        addedOn: "2026-08-12",
        shortName: "Qwen3.8 A95B",
        shortDescription:
            "Open sparse giant with 95B active parameters for deep reasoning and coding",
        description:
            "Qwen3.8 2.4T A95B is Qwen's open-weight sparse mixture-of-experts model, activating 95B of its 2.4T parameters. A million-token context, controllable reasoning, structured output, and tool use make it a strong fit for deep analysis, repository-scale coding, and complex automated workflows.",
        releaseOrder: 20260812,
        adapters: openRouterTextAdapters("qwen/qwen3.8-2.4t-a95b"),
        abilities: ["reasoning", "function_calling", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 52_429,
        inputUsdPer1MTokens: 2,
        outputUsdPer1MTokens: 6,
        reasoningEfforts: ["low", "medium"],
        defaultReasoningEffort: "medium",
        developer: "Qwen"
    },
    {
        id: "qwen3.6-plus",
        name: "Qwen3.6 Plus",
        addedOn: "2026-04-02",
        shortName: "Qwen3.6 Plus",
        shortDescription: "Million-token coding agent with broad language fluency and steady hands",
        description:
            "Qwen3.6 Plus is Alibaba's hosted long-context workhorse for repository-scale reasoning, tool use, and iterative development. It couples a million-token window with the Qwen 3.6 family's stronger frontend instincts, thinking preservation, and unusually broad multilingual reach.",
        releaseOrder: 20260402,
        adapters: openRouterTextAdapters("qwen/qwen3.6-plus"),
        abilities: ["reasoning", "function_calling"],
        contextLength: 1_000_000,
        developer: "Qwen"
    }
]
