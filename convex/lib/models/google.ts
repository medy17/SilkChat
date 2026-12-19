import type { RegistryKey, SharedModel } from "./types"

const googleTextAdapters = (modelId: string): RegistryKey[] => [
    `i3-google:${modelId}`,
    `google:${modelId}`,
    `openrouter:google/${modelId}`
]

const FREE_ACCESS = {
    availableToPickFor: "free"
} satisfies Pick<SharedModel, "availableToPickFor">

const FREE_UP_TO_LOW_REASONING_ACCESS = {
    availableToPickFor: "free",
    availableToPickForReasoningEfforts: {
        medium: "pro",
        high: "pro"
    }
} satisfies Pick<SharedModel, "availableToPickFor" | "availableToPickForReasoningEfforts">

// Prompt caches are per provider, so keep Gemini on AI Studio and fall back to Vertex only when needed.
const AI_STUDIO_ROUTING = {
    preferredOpenRouterProviders: ["google-ai-studio"]
} satisfies Pick<SharedModel, "preferredOpenRouterProviders">

// AI Studio silently serves a superseded Flash checkpoint as its successor; Vertex still serves the
// checkpoint itself.
const VERTEX_ROUTING = {
    preferredOpenRouterProviders: ["google-vertex"]
} satisfies Pick<SharedModel, "preferredOpenRouterProviders">

const GOOGLE_MINIMAL_REASONING_EFFORTS = ["minimal", "low", "medium", "high"] as const

// The classifier behind opening decisions: Magic tool selection and Auto reply length.
// Calibrated with scripts/evals/opening-skills.ts and opening-verbosity.ts.
export const DECISION_MODEL = {
    id: "gemini-decision-2",
    name: "Gemini Decision 2",
    shortName: "Decision 2",
    developer: "Google",
    addedOn: "2026-12-16",
    adapters: ["openrouter:google/gemini-decision-2"],
    // AI Studio answered in ~170 ms. The other Google endpoint took ~470 ms and once stalled past
    // the opening timeout.
    ...AI_STUDIO_ROUTING,
    abilities: [],
    mode: "decision",
    skillSelection: {
        thresholds: {
            // Product comparisons scored 0.87–0.91 in calibration and would be lost at 0.92.
            web_search: 0.85,
            // Requests to run code or process data score 0.73+, decoys at most 0.15.
            code_execution: 0.5,
            // Memory, image, diagram, recipe and roleplay requests score 0.96+, decoys at most 0.13.
            memory: 0.85,
            // Math and chart requests scored above 0.9 in calibration.
            math: 0.5,
            image_generation: 0.85,
            diagrams: 0.75,
            recipes: 0.75,
            roleplay: 0.75,
            // Requests for something to use in the chat score 0.85+. The closest decoy, finishing a
            // feature in the user's own app, scores 0.73-0.79.
            canvas: 0.8
        },
        // Favor recall on terse repo lookups. Once Code Execution is off, load_skill can't enable it.
        computerWorkThreshold: 0.3,
        // Permitted requests score about 0.01 and refusals 0.95+.
        prohibitionThresholds: {
            web_search: 0.5,
            code_execution: 0.5
        }
    },
    // Clear "shorter" and "longer" requests score 0.93+, everything else at most 0.23.
    verbositySelection: {
        thresholds: {
            less: 0.85,
            more: 0.85
        }
    },
    contextLength: 256_000,
    inputUsdPer1MTokens: 0.1,
    outputUsdPer1MTokens: 0,
    description:
        "Google's structured decision model returns probabilities for typed questions. SilkChat uses it to select opening-turn skills and reply length."
} satisfies SharedModel

export const GOOGLE_MODELS: SharedModel[] = [
    {
        id: "gemini-helium",
        name: "Gemini Helium",
        addedOn: "2026-12-19",
        shortName: "Helium",
        shortDescription:
            "Google's latest high-efficiency Gemini model for fast coding, parallel workflows, and dense multimodal work with compact outputs",
        description:
            "Google's latest high-efficiency Gemini model, tuned for tighter reasoning traces and lower latency across million-token contexts of text, images, audio, video, and PDFs. It avoids redundant file reads and keeps outputs concise, with thinking controls scaling down to instant. Strongest on iterative coding and bug fixing, parallel multi-step workflows, and high-volume knowledge work.",
        developer: "Google",
        releaseOrder: 20261218,
        adapters: googleTextAdapters("gemini-helium"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 1.5,
        outputUsdPer1MTokens: 7.5,
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "medium"
    },
    {
        id: "gemini-4-neon",
        name: "Gemini 4 Neon",
        addedOn: "2026-11-20",
        shortName: "4 Neon",
        shortDescription:
            "Google's fast mid-tier Gemini 4 model for repository and terminal coding, analysis, and science work",
        description:
            "Google's mid-tier Gemini 4 model, tuned to trade a little reasoning depth for faster end-to-end task completion. It works through multi-step software tasks in fewer turns and keeps its footing across million-token contexts of text, images, audio, video, and files. Strongest on repository and terminal coding, analytical reasoning over dense sources, and science and enterprise knowledge work.",
        developer: "Google",
        releaseOrder: 20261118,
        adapters: googleTextAdapters("gemini-4-neon"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 3,
        outputUsdPer1MTokens: 15,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium"
    },
    {
        id: "gemini-4-hydrogen",
        name: "Gemini 4 Hydrogen",
        addedOn: "2026-11-13",
        shortName: "4 Hydrogen",
        shortDescription:
            "Google's previous high-efficiency Gemini 4 model for iterative coding, tool-heavy work, and quick UI prototypes",
        description:
            "Google's previous high-efficiency Gemini 4 model, tuned to follow requested tone, format, and rules closely and to call the right tools with fewer round trips. It makes focused edits, reads and searches in parallel, and stays within its permissions when blocked. Strongest on iterative coding and debugging, quick web and UI prototypes, and knowledge work across PDFs, spreadsheets, audio, and video.",
        developer: "Google",
        releaseOrder: 20261112,
        adapters: googleTextAdapters("gemini-4-hydrogen"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 1.5,
        outputUsdPer1MTokens: 7.5,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium",
        replacementId: "gemini-helium"
    },
    {
        id: "gemini-4-carbon",
        name: "Gemini 4 Carbon",
        addedOn: "2026-11-11",
        shortName: "4 Carbon",
        shortDescription:
            "Google's newest Gemini 4 flagship for long-running engineering, security research, and carefully grounded answers",
        description:
            "Google's frontier Gemini 4 model, trained against shortcut-taking so it keeps to the right method under pressure. It flags discrepancies and asks before acting on ambiguous requests, and states caveats instead of inventing evidence. Strongest on engineering work that runs across many sessions, writing secure production code, and finding, exploiting, and patching vulnerabilities.",
        developer: "Google",
        releaseOrder: 20261110,
        adapters: googleTextAdapters("gemini-4-carbon"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 4,
        outputUsdPer1MTokens: 20,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium"
    },
    {
        id: "gemini-4-argon",
        name: "Gemini 4 Argon",
        addedOn: "2026-10-14",
        shortName: "4 Argon",
        shortDescription:
            "Google's first Gemini 4 flagship for hard engineering, deep math and science, and dense documents",
        description:
            "Google's previous flagship reasoning model and the first of the Gemini 4 generation. It holds context through long, multi-step work and folds documents mixing text, tables, charts, and images into one grounded answer. Strongest on hard software engineering, deep math and science problems, and analysis across million-token sources.",
        developer: "Google",
        releaseOrder: 20261013,
        adapters: googleTextAdapters("gemini-4-argon"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 4,
        outputUsdPer1MTokens: 20,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium",
        // AI Studio retires gemini-4-argon on this date and auto-redirects requests to gemini-4-carbon.
        sunsetOn: "2026-12-15",
        replacementId: "gemini-4-carbon"
    },
    {
        id: "gemma-4-31b-it",
        name: "Gemma 4 31B",
        addedOn: "2026-10-13",
        shortName: "Gemma 4 31B",
        shortDescription: "Open-weight Google DeepMind model with image and video input",
        description:
            "Google DeepMind's instruction-tuned open-weight Gemma 4 model with 31B parameters. It accepts text, images, and video within a 262K-token context, with optional reasoning and tool calling. A capable choice for multimodal chat, extraction, and everyday coding at modest cost.",
        developer: "Google",
        releaseOrder: 20260402,
        adapters: googleTextAdapters("gemma-4-31b-it"),
        abilities: ["reasoning", "vision", "function_calling"],
        contextLength: 262_144,
        inputUsdPer1MTokens: 0.75,
        outputUsdPer1MTokens: 1,
        preferredOpenRouterProviders: ["modelrun"]
    },
    {
        id: "gemma-4-26b-a4b-it",
        name: "Gemma 4 26B A4B",
        addedOn: "2026-10-13",
        shortName: "Gemma 4 26B",
        shortDescription:
            "Open-weight mixture-of-experts Gemma that activates only 3.8B parameters",
        description:
            "Google DeepMind's instruction-tuned open-weight mixture-of-experts model, routing each token through 3.8B of its 25.2B parameters. It accepts text, images, and video up to 60 seconds at 1 fps within a 262K-token context, with optional reasoning and tool calling. Quick and inexpensive for multimodal chat and high-volume work.",
        developer: "Google",
        releaseOrder: 20260403,
        adapters: googleTextAdapters("gemma-4-26b-a4b-it"),
        abilities: ["reasoning", "vision", "function_calling"],
        contextLength: 262_144,
        inputUsdPer1MTokens: 0.1,
        outputUsdPer1MTokens: 0.28,
        preferredOpenRouterProviders: ["makora"]
    },
    {
        id: "gemini-3.8-flash",
        name: "Gemini 3.8 Flash",
        addedOn: "2026-09-02",
        shortName: "3.8 Flash",
        shortDescription: "Earlier Flash workhorse for coding and specialized multi-step reasoning",
        description:
            "Google's earlier multimodal workhorse for software engineering, tool use, and specialized multi-step reasoning. It handles million-token contexts across text, images, audio, video, and files, with configurable thinking for complex workflows that still benefit from Flash-tier latency.",
        developer: "Google",
        releaseOrder: 20260902,
        adapters: googleTextAdapters("gemini-3.8-flash"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 0.75,
        outputUsdPer1MTokens: 3.75,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        replacementId: "gemini-4-hydrogen"
    },
    {
        id: "gemini-3.7-flash",
        name: "Gemini 3.7 Flash",
        addedOn: "2026-08-13",
        shortName: "3.7 Flash",
        shortDescription: "Earlier Flash checkpoint for responsive multimodal coding and tool use",
        description:
            "Gemini 3.7 Flash is an earlier Google Flash checkpoint for responsive coding, tool use, and complex multi-step reasoning. It handles text, images, audio, video, and files with configurable thinking, making it a capable option for multimodal work where quick generation matters.",
        developer: "Google",
        releaseOrder: 20260813,
        adapters: googleTextAdapters("gemini-3.7-flash"),
        ...VERTEX_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        contextLength: 1_048_576,
        maxTokens: 65_536,
        inputUsdPer1MTokens: 0.375,
        outputUsdPer1MTokens: 1.875,
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        sunsetOn: "2027-01-28",
        replacementId: "gemini-3.8-flash"
    },
    {
        id: "gemini-3.6-flash",
        name: "Gemini 3.6 Flash",
        addedOn: "2026-07-21",
        shortName: "3.6 Flash",
        shortDescription: "Fast, capable Gemini model for multimodal reasoning and coding",
        description:
            "Google's high-efficiency multimodal model for responsive reasoning, coding, and agentic workflows. Flash-tier speed with configurable thinking for workloads that need a flexible balance of capability and cost.",
        developer: "Google",
        releaseOrder: 20260721,
        adapters: googleTextAdapters("gemini-3.6-flash"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "minimal",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        replacementId: "gemini-3.8-flash"
    },
    {
        id: "gemini-3.5-flash-lite",
        name: "Gemini 3.5 Flash Lite",
        addedOn: "2026-07-21",
        shortName: "3.5 Lite",
        shortDescription: "Low-latency Gemini model for efficient, high-volume workloads",
        description:
            "Google's latest lightweight multimodal model for fast, cost-efficient workloads. Best in class for high-volume assistants, extraction, classification, and agentic tasks where responsiveness matters most.",
        developer: "Google",
        releaseOrder: 20260721,
        adapters: googleTextAdapters("gemini-3.5-flash-lite"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "minimal",
        ...FREE_UP_TO_LOW_REASONING_ACCESS
    },
    {
        id: "gemini-3.5-flash",
        name: "Gemini 3.5 Flash",
        addedOn: "2026-05-19",
        shortName: "3.5 Flash",
        shortDescription:
            "High-efficiency Gemini model tuned for fast multimodal reasoning and coding",
        description:
            "Gemini 3.5 Flash is Google's high-efficiency multimodal model, designed to deliver near-Pro level coding and reasoning while keeping Flash-tier speed and cost characteristics.",
        developer: "Google",
        releaseOrder: 20260519,
        adapters: googleTextAdapters("gemini-3.5-flash"),
        ...VERTEX_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "minimal",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        replacementId: "gemini-3.6-flash"
    },
    {
        id: "gemini-3-flash-preview",
        name: "Gemini 3 Flash",
        addedOn: "2025-12-17",
        shortName: "3 Flash",
        shortDescription: "Lightning-fast Gemini model with strong everyday capability",
        description:
            "Gemini 3 Flash Preview is Google's fast general-purpose model for chat, search, and multimodal tasks. It emphasizes responsiveness while still supporting reasoning controls, tools, vision, and PDF workflows.",
        developer: "Google",
        releaseOrder: 20251217,
        adapters: googleTextAdapters("gemini-3-flash-preview"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        replacementId: "gemini-3.6-flash"
    },
    {
        id: "gemini-3.1-flash-lite",
        name: "Gemini 3.1 Flash Lite",
        addedOn: "2026-03-03",
        shortName: "3.1 Lite",
        shortDescription: "Lowest-latency Gemini 3.1 option for lightweight workloads",
        description:
            "Gemini 3.1 Flash Lite is optimized for quick everyday responses and lower-cost workloads. It is a good fit for simple assistants, short-form drafting, and fast multimodal interactions where efficiency matters most.",
        developer: "Google",
        releaseOrder: 20260507,
        adapters: googleTextAdapters("gemini-3.1-flash-lite"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "minimal",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        sunsetOn: "2027-05-07",
        replacementId: "gemini-3.5-flash-lite"
    },
    {
        id: "gemini-3.1-flash-lite-preview",
        name: "Gemini 3.1 Flash Lite Preview",
        shortName: "3.1 Lite Preview",
        shortDescription: "Early look at Google's leanest Gemini for quick multimodal work",
        description:
            "Gemini 3.1 Flash Lite Preview was the first public taste of Google's lowest-latency 3.1 model. It brought lightweight reasoning, tools, and multimodal input to high-volume jobs before graduating into the stable Flash Lite release.",
        developer: "Google",
        releaseOrder: 20260303,
        adapters: googleTextAdapters("gemini-3.1-flash-lite-preview"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        reasoningEfforts: [...GOOGLE_MINIMAL_REASONING_EFFORTS],
        defaultReasoningEffort: "minimal",
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        sunsetOn: "2026-05-25",
        replacementId: "gemini-3.1-flash-lite"
    },
    {
        id: "gemini-3.1-pro-preview",
        name: "Gemini 3.1 Pro",
        addedOn: "2026-02-19",
        shortName: "3.1 Pro",
        shortDescription: "Previous Google flagship with advanced reasoning and multimodal depth",
        description:
            "Gemini 3.1 Pro Preview is Google's previous-generation flagship for complex reasoning, larger multimodal contexts, and harder analysis tasks. It is a strong choice when response quality matters more than pure speed.",
        developer: "Google",
        releaseOrder: 20260219,
        adapters: googleTextAdapters("gemini-3.1-pro-preview"),
        ...AI_STUDIO_ROUTING,
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        replacementId: "gemini-4-argon"
    },
    {
        id: "gemini-2.5-flash",
        name: "Gemini 2.5 Flash",
        shortName: "2.5 Flash",
        shortDescription: "Fast hybrid thinker with enough depth for serious everyday work",
        description:
            "Gemini 2.5 Flash is the quick-footed member of Google's thinking-model family, balancing deliberate reasoning with the latency and volume expected of Flash. It is a flexible choice for code, search, tools, and multimodal prompts when Pro would be more muscle than the job needs.",
        releaseOrder: 20250617,
        adapters: googleTextAdapters("gemini-2.5-flash"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        supportsDisablingReasoning: true,
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        sunsetOn: "2026-06-17",
        replacementId: "gemini-3-flash-preview"
    },
    {
        id: "gemini-2.5-flash-lite",
        name: "Gemini 2.5 Flash Lite",
        shortName: "2.5 Lite",
        shortDescription: "Google's thriftiest 2.5 model for fast, high-volume multimodal chores",
        description:
            "Gemini 2.5 Flash Lite is built for the conveyor belt: translation, classification, extraction, and other latency-sensitive work at serious scale. It still carries a million-token context, multimodal input, tools, and adjustable thinking, so inexpensive does not have to mean bare-bones.",
        releaseOrder: 20250617,
        adapters: googleTextAdapters("gemini-2.5-flash-lite"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        supportsDisablingReasoning: true,
        ...FREE_UP_TO_LOW_REASONING_ACCESS,
        legacy: true,
        sunsetOn: "2026-07-22",
        replacementId: "gemini-3.1-flash-lite"
    },
    {
        id: "gemini-2.5-pro",
        name: "Gemini 2.5 Pro",
        shortName: "2.5 Pro",
        shortDescription:
            "Deep multimodal thinker with a gift for code, learning, and long context",
        description:
            "Gemini 2.5 Pro is Google's flagship thinking model for complex reasoning, ambitious coding, and rich multimodal analysis. Its million-token context and strong long-video understanding make it especially good at learning from sprawling source material before turning insight into something useful.",
        releaseOrder: 20250617,
        adapters: googleTextAdapters("gemini-2.5-pro"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        legacy: true,
        sunsetOn: "2026-06-17",
        replacementId: "gemini-3.1-pro-preview"
    },
    {
        id: "gemini-2.0-flash",
        name: "Gemini 2.0 Flash",
        shortName: "2.0 Flash",
        shortDescription: "Low-latency multimodal workhorse from the dawn of Gemini's agentic era",
        description:
            "Gemini 2.0 Flash is Google's efficient multimodal workhorse for high-frequency tasks, with a million-token context and a taste for tools. It helped usher Gemini into the agentic era while staying quick enough for everyday production traffic.",
        releaseOrder: 20250205,
        adapters: googleTextAdapters("gemini-2.0-flash"),
        abilities: ["vision", "function_calling", "native_pdf"],
        ...FREE_ACCESS,
        legacy: true,
        sunsetOn: "2026-06-01",
        replacementId: "gemini-2.5-flash"
    },
    {
        id: "gemini-2.0-flash-lite",
        name: "Gemini 2.0 Flash Lite",
        shortName: "2.0 Lite",
        shortDescription:
            "No-frills Gemini speed for classification, captions, and work by the million",
        description:
            "Gemini 2.0 Flash Lite pares the family down for jobs where every millisecond and fraction of a cent counts. It handles multimodal input and vast batches with a million-token window, making it a cheerful little engine for captions, extraction, translation, and classification.",
        releaseOrder: 20250205,
        adapters: googleTextAdapters("gemini-2.0-flash-lite"),
        abilities: ["vision", "function_calling", "native_pdf"],
        ...FREE_ACCESS,
        legacy: true,
        sunsetOn: "2026-06-01",
        replacementId: "gemini-2.5-flash-lite"
    },
    {
        id: "gemini-3-pro-preview",
        name: "Gemini 3 Pro",
        shortName: "3 Pro",
        shortDescription:
            "Vision-first Gemini flagship for agents, code, and spatially messy problems",
        description:
            "Gemini 3 Pro Preview pushed Google's flagship into richer visual and spatial reasoning, from dense documents and long video to screens and physical layouts. It is a powerful builder and agent model when the task calls for understanding what is on the page, where it sits, and what to do next.",
        releaseOrder: 20251118,
        adapters: googleTextAdapters("gemini-3-pro-preview"),
        abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
        supportsDisablingReasoning: true,
        legacy: true,
        sunsetOn: "2026-03-09",
        replacementId: "gemini-3.1-pro-preview"
    },
    DECISION_MODEL
]
