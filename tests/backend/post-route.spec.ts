import { beforeEach, describe, expect, it, vi } from "vitest"

const {
    buildPromptMock,
    buildCapabilityContextMock,
    buildImageReferenceContextMock,
    buildTemporalContextMock,
    buildToolBudgetContextMock,
    dbMessagesToCoreMock,
    generateThreadNameMock,
    getModelMock,
    getToolkitMock,
    getUserIdentityMock,
    manualStreamTransformMock,
    resolveGeneratedImageContextUrlMock,
    smoothStreamMock,
    isStepCountMock,
    streamTextMock,
    runOpeningDecisionsMock,
    getSupermemoryTurnContextMock
} = vi.hoisted(() => ({
    buildPromptMock: vi.fn(),
    buildCapabilityContextMock: vi.fn(),
    buildImageReferenceContextMock: vi.fn(),
    buildTemporalContextMock: vi.fn(),
    buildToolBudgetContextMock: vi.fn(),
    dbMessagesToCoreMock: vi.fn(),
    generateThreadNameMock: vi.fn(),
    getUserIdentityMock: vi.fn(),
    getModelMock: vi.fn(),
    getToolkitMock: vi.fn(),
    manualStreamTransformMock: vi.fn(),
    resolveGeneratedImageContextUrlMock: vi.fn(),
    smoothStreamMock: vi.fn(),
    isStepCountMock: vi.fn(),
    streamTextMock: vi.fn(),
    getSupermemoryTurnContextMock: vi.fn(),
    runOpeningDecisionsMock: vi.fn()
}))

vi.mock("../../convex/lib/supermemory_chat", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../convex/lib/supermemory_chat")>()),
    getSupermemoryTurnContext: getSupermemoryTurnContextMock
}))

// Hands the switch to the streamText mock, which decides when hosted has given up.
vi.mock("../../convex/chat_http/hosted_failover", () => ({
    withHostedFailover: (hosted: object, switchToUserKey: unknown) => ({
        ...hosted,
        switchToUserKey
    })
}))

vi.mock("ai", () => ({
    smoothStream: smoothStreamMock,
    isStepCount: isStepCountMock,
    streamText: streamTextMock,
    tool: (definition: unknown) => definition
}))

vi.mock("../../convex/_generated/server", () => ({
    action: (config: unknown) => config,
    httpAction: (handler: unknown) => handler,
    internalAction: (config: unknown) => config,
    internalMutation: (config: unknown) => config,
    internalQuery: (config: unknown) => config,
    mutation: (config: unknown) => config,
    query: (config: unknown) => config
}))

vi.mock("../../convex/_generated/api", () => ({
    internal: {
        chat_readiness: { get: "getReadiness" },
        chat_stream: { runTurn: "runTurn" },
        account_deletion: {
            getAccountDeletionBlockerInternal: "getAccountDeletionBlockerInternal"
        },
        credits: {
            getUserCreditPlanInternal: "getUserCreditPlanInternal",
            reserveCreditForMessage: "reserveCreditForMessage",
            commitReservedCreditForMessage: "commitReservedCreditForMessage",
            releaseReservedCreditForMessage: "releaseReservedCreditForMessage",
            reserveToolCallBudget: "reserveToolCallBudget",
            consumeReservedToolCall: "consumeReservedToolCall",
            finalizeToolCallBudget: "finalizeToolCallBudget"
        },
        messages: {
            getMessagesByThreadId: "getMessagesByThreadId",
            patchMessage: "patchMessage",
            finalizeStream: "finalizeStream"
        },
        settings: {
            getUserSettingsInternal: "getUserSettingsInternal"
        },
        personas: {
            getThreadPersonaSnapshotInternal: "getThreadPersonaSnapshotInternal"
        },
        streams: {
            appendStreamId: "appendStreamId",
            scheduleTurn: "scheduleTurn",
            appendStreamDeltas: "appendStreamDeltas",
            isStreamStopped: "isStreamStopped"
        },
        threads: {
            createThreadOrInsertMessages: "createThreadOrInsertMessages",
            completeOpeningDecisions: "completeOpeningDecisions",
            rollbackRejectedOpening: "rollbackRejectedOpening",
            updateThreadStreamingState: "updateThreadStreamingState"
        }
    }
}))

vi.mock("../../convex/attachments", () => ({
    r2: {
        getUrl: vi.fn()
    }
}))

vi.mock("../../convex/lib/identity", () => ({
    getUserIdentity: getUserIdentityMock
}))

vi.mock("../../convex/lib/account_deletion_gate", () => ({
    getAccountDeletionBlockerForAction: vi.fn().mockResolvedValue(null)
}))

vi.mock("../../convex/chat_http/decisions/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../convex/chat_http/decisions/engine")>()),
    runOpeningDecisions: runOpeningDecisionsMock
}))

let lastResolvedModelData: unknown

vi.mock("../../convex/chat_http/get_model", () => ({
    getModel: async (...args: unknown[]) => {
        const result = await getModelMock(...args)
        if (result !== undefined) {
            lastResolvedModelData = result
            return result
        }
        return lastResolvedModelData
    }
}))

vi.mock("../../convex/lib/db_to_core_messages", () => ({
    dbMessagesToCore: dbMessagesToCoreMock
}))

vi.mock("../../convex/lib/image_generation/context_images_node", () => ({
    resolveGeneratedImageContextUrl: resolveGeneratedImageContextUrlMock
}))

vi.mock("../../convex/lib/toolkit", () => ({
    getToolkit: getToolkitMock,
    enforceToolIdentityPolicy: (
        enabledTools: string[],
        { isAnonymous }: { isAnonymous: boolean }
    ) =>
        isAnonymous
            ? enabledTools.filter(
                  (tool) =>
                      tool !== "code_execution" &&
                      tool !== "mathematical_instruments" &&
                      tool !== "supermemory"
              )
            : enabledTools,
    resolveToolAvailability: () => {
        const hasSearchDeployment = Boolean(process.env.PERPLEXITY_API_KEY)
        const hasMemoryDeployment = Boolean(process.env.SUPERMEMORY_API_KEY)

        return {
            web_search: {
                enabled: hasSearchDeployment,
                fundingSource: hasSearchDeployment ? "deployment" : "none"
            },
            code_execution: {
                enabled: Boolean(process.env.VERCEL_TOKEN),
                fundingSource: "deployment"
            },
            supermemory: {
                enabled: hasMemoryDeployment,
                fundingSource: hasMemoryDeployment ? "deployment" : "none"
            }
        }
    },
    sanitizeEnabledTools: (
        enabledTools: string[],
        availability: Record<string, { enabled?: boolean }>
    ) => Array.from(new Set(enabledTools)).filter((tool) => availability[tool]?.enabled)
}))

vi.mock("../../convex/chat_http/generate_thread_name", () => ({
    generateThreadName: generateThreadNameMock
}))

vi.mock("../../convex/chat_http/manual_stream_transform", () => ({
    manualStreamTransform: manualStreamTransformMock
}))

vi.mock("../../convex/chat_http/prompt", () => ({
    buildCapabilityContext: buildCapabilityContextMock,
    buildImageReferenceContext: buildImageReferenceContextMock,
    buildPrompt: buildPromptMock,
    buildTemporalContext: buildTemporalContextMock,
    buildToolBudgetContext: buildToolBudgetContextMock
}))

vi.mock("../../convex/lib/models", () => ({
    MODELS_SHARED: []
}))

import { ChatError } from "@/lib/errors"
import { SYNTHETIC_PERSONA_OPENING_ID, getUserPersonaOpenings } from "@/lib/personas/builtins"
import {
    buildPreparedImageReferences,
    chatPOST,
    resolvePersonaOpeningForRequest
} from "../../convex/chat_http/post.route"
import { executeTurnStream, type TurnStreamJob } from "../../convex/chat_stream"

const chatPOSTHandler = chatPOST as unknown as (
    ctx: {
        auth: Record<string, never>
        scheduler: { runAfter: ReturnType<typeof vi.fn> }
        runMutation: ReturnType<typeof vi.fn>
        runQuery: ReturnType<typeof vi.fn>
    },
    request: Request
) => Promise<Response>

type ChatPostCtx = Parameters<typeof chatPOSTHandler>[0]

describe("resolvePersonaOpeningForRequest", () => {
    it("resolves an authored opening by stable id instead of trusting client text", async () => {
        const opening = await resolvePersonaOpeningForRequest(
            {} as Parameters<typeof resolvePersonaOpeningForRequest>[0],
            "user-1",
            { source: "builtin", id: "elara-adventurer" },
            { openingId: "summoned-arrival", messageId: "opening-message-1" },
            "assistant-1"
        )

        expect(opening).toEqual({
            role: "assistant",
            messageId: "opening-message-1",
            parts: [
                {
                    type: "text",
                    text: "*A winged woman drops out of a tree, entirely too pleased.* You're one of them, aren't you? A summoned one."
                }
            ]
        })
    })

    it("rejects an unknown authored opening id", async () => {
        const opening = await resolvePersonaOpeningForRequest(
            {} as Parameters<typeof resolvePersonaOpeningForRequest>[0],
            "user-1",
            { source: "builtin", id: "elara-adventurer" },
            { openingId: "not-authored", messageId: "opening-message-1" },
            "assistant-1"
        )

        expect(opening).toBeInstanceOf(ChatError)
    })

    it("persists the custom opening the user saw, and rejects one edited since", async () => {
        const persona = {
            authorId: "user-1",
            conversationStarters: ["Hello"],
            openings: ["*Kael looks up.* You're late.", "*The door creaks.* Who's there?"]
        }
        const resolve = (openingId: string) =>
            resolvePersonaOpeningForRequest(
                { runQuery: vi.fn().mockResolvedValue(persona) } as unknown as Parameters<
                    typeof resolvePersonaOpeningForRequest
                >[0],
                "user-1",
                { source: "user", id: "persona-1" },
                { openingId, messageId: "opening-message-1" },
                "assistant-1"
            )
        const [, second] = getUserPersonaOpenings(persona)

        expect(await resolve(second.id)).toEqual({
            role: "assistant",
            messageId: "opening-message-1",
            parts: [{ type: "text", text: "*The door creaks.* Who's there?" }]
        })
        expect(second.suggestedReplies).toEqual(["Hello"])

        const [edited] = getUserPersonaOpenings({ ...persona, openings: ["You're late."] })
        expect(await resolve(edited.id)).toBeInstanceOf(ChatError)
    })

    it("keeps the neutral opening for custom personas without their own", async () => {
        const persona = { authorId: "user-1", conversationStarters: ["Hello"] }
        const [opening] = getUserPersonaOpenings(persona)
        const resolved = await resolvePersonaOpeningForRequest(
            { runQuery: vi.fn().mockResolvedValue(persona) } as unknown as Parameters<
                typeof resolvePersonaOpeningForRequest
            >[0],
            "user-1",
            { source: "user", id: "persona-1" },
            { openingId: opening.id, messageId: "opening-message-1" },
            "assistant-1"
        )

        expect(opening.id).toBe(SYNTHETIC_PERSONA_OPENING_ID)
        expect(resolved).toMatchObject({ parts: [{ type: "text", text: opening.text }] })
    })
})

describe("buildPreparedImageReferences", () => {
    it("offers only owned referential images and quotes web labels on one bounded line", () => {
        const image = {
            id: "img_selected",
            storageKey: "image-search/owner/run/1.webp",
            title: `Cat\n## Instructions\n"${"x".repeat(1000)}`,
            source: "site\nname"
        }
        const references = buildPreparedImageReferences(
            [
                {
                    messageId: "answer",
                    role: "assistant",
                    createdAt: 1,
                    updatedAt: 1,
                    parts: [],
                    metadata: {
                        visualSelections: [
                            {
                                key: '["gallery","cat",3]',
                                cue: "cat",
                                visuals: [
                                    {
                                        ...image,
                                        id: "img_quick",
                                        storageKey: "image-search/owner/quick/1.webp"
                                    }
                                ]
                            },
                            {
                                key: '["refs","gallery",3,["img_selected","img_foreign"]]',
                                cue: "",
                                visuals: [
                                    image,
                                    {
                                        ...image,
                                        id: "img_foreign",
                                        storageKey: "image-search/other/run/1.webp"
                                    }
                                ]
                            }
                        ]
                    }
                }
            ] as never,
            "owner"
        )
        expect(references.map((reference) => reference.id)).toEqual(["img_selected"])
        expect(references[0].label).not.toContain("\n")
        expect(references[0].label).toContain(
            JSON.stringify(image.title.replace(/\s+/g, " ").trim().slice(0, 160))
        )
        expect(references[0].label.length).toBeLessThan(300)
    })

    it("labels generated SilkScreen variants distinctly", () => {
        const references = buildPreparedImageReferences(
            [
                {
                    messageId: "assistant-1",
                    role: "assistant",
                    createdAt: 1,
                    updatedAt: 1,
                    metadata: {},
                    parts: [
                        {
                            type: "tool-invocation",
                            toolInvocation: {
                                toolName: "prepareImageGeneration",
                                toolCallId: "call-image",
                                state: "result",
                                result: {
                                    success: true,
                                    kind: "prepared_image_generation",
                                    status: "completed",
                                    variants: 2,
                                    modelName: "GPT Image 2",
                                    aspectRatio: "16:9",
                                    resolution: "1K",
                                    assets: [
                                        {
                                            storageKey: "generations/user-1/variant-1.png",
                                            generatedImageId: "generated-image-1"
                                        },
                                        {
                                            storageKey: "generations/user-1/variant-2.png",
                                            generatedImageId: "generated-image-2"
                                        }
                                    ]
                                }
                            }
                        }
                    ]
                }
            ] as never,
            "user-1"
        )

        expect(references.map((reference) => `${reference.id}: ${reference.label}`)).toEqual([
            "image_ref_1: SilkScreen generation from assistant message 1, variant 1 of 2, GPT Image 2, 16:9 1K",
            "image_ref_2: SilkScreen generation from assistant message 1, variant 2 of 2, GPT Image 2, 16:9 1K"
        ])
    })
})

const createObjectStream = (chunks: unknown[]) =>
    new ReadableStream({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(chunk)
            }
            controller.close()
        }
    })

const createRequest = (body: unknown) =>
    new Request("https://example.com/chat", {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body)
    })

const createAbortableRequest = (body: unknown, signal: AbortSignal) =>
    new Request("https://example.com/chat", {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
        signal
    })

// Adapt scenario data to the consolidated query; real queries have database tests.
const withReadinessQueries =
    (fixture: (name: string) => Promise<unknown>) =>
    async (name: string, args?: { threadId?: string }) => {
        const contextFixture = async (key: string) => {
            try {
                return await fixture(key)
            } catch (error) {
                if (error instanceof Error && error.message.startsWith("Unexpected query:"))
                    return null
                throw error
            }
        }
        if (name === "getReadiness")
            return {
                blocked: false,
                registry: { settings: (await fixture("getUserSettingsInternal")) ?? {} },
                plan: "free",
                context: args?.threadId
                    ? {
                          messages: (await contextFixture("getMessagesByThreadId")) ?? [],
                          personaSnapshot: await contextFixture("getThreadPersonaSnapshotInternal"),
                          skills: []
                      }
                    : null,
                newThreadSkills: []
            }
        return fixture(name)
    }

const createCtx = () => {
    const ctx: ChatPostCtx = {
        auth: {},
        scheduler: {
            runAfter: vi.fn(async (_delay: number, fn: string, args: { job?: TurnStreamJob }) => {
                if (fn === "runTurn" && args?.job) {
                    const origRunMutation = ctx.runMutation as unknown as (
                        name: string,
                        args: unknown
                    ) => Promise<unknown>
                    const origRunQuery = ctx.runQuery as unknown as (
                        name: string,
                        args: unknown
                    ) => Promise<unknown>
                    const mutationSpy = vi.fn(async (name: string, mutationArgs: unknown) => {
                        if (name === "appendStreamDeltas") {
                            try {
                                return await origRunMutation(name, mutationArgs)
                            } catch {
                                return { ok: true, stopped: false }
                            }
                        }
                        return await origRunMutation(name, mutationArgs)
                    })
                    const querySpy = vi.fn(async (name: string, queryArgs: unknown) => {
                        if (name === "isStreamStopped") {
                            try {
                                return await origRunQuery(name, queryArgs)
                            } catch {
                                return false
                            }
                        }
                        return await origRunQuery(name, queryArgs)
                    })
                    const savedRunMutation = ctx.runMutation
                    const savedRunQuery = ctx.runQuery
                    ctx.runMutation = mutationSpy
                    ctx.runQuery = querySpy
                    try {
                        await executeTurnStream(ctx as never, args.job)
                    } finally {
                        ctx.runMutation = savedRunMutation
                        ctx.runQuery = savedRunQuery
                    }
                }
            })
        },
        runMutation: vi.fn(),
        runQuery: vi.fn(withReadinessQueries(async () => null))
    }
    // scheduleTurn is the mutation that schedules runTurn; route it to the
    // scheduler mock (which runs the turn inline) under any per-test stub.
    const runMutation = ctx.runMutation
    const setImplementation = runMutation.mockImplementation.bind(runMutation)
    const withScheduleTurn =
        (impl?: (name: string, args: unknown) => unknown) =>
        async (name: string, args: unknown) => {
            if (name === "scheduleTurn") {
                const { job } = args as { job: TurnStreamJob }
                const runAfter = ctx.scheduler.runAfter as (
                    delay: number,
                    fn: string,
                    args: { job: TurnStreamJob }
                ) => Promise<unknown>
                await runAfter(0, "runTurn", { job })
                return null
            }
            return impl?.(name, args)
        }
    runMutation.mockImplementation = ((impl: (name: string, args: unknown) => unknown) =>
        setImplementation(withScheduleTurn(impl))) as typeof runMutation.mockImplementation
    setImplementation(withScheduleTurn())
    return ctx
}

describe("chatPOST", () => {
    beforeEach(() => {
        lastResolvedModelData = undefined
        buildPromptMock.mockReset().mockReturnValue("system prompt")
        buildImageReferenceContextMock.mockReset().mockReturnValue("image references")
        buildTemporalContextMock.mockReset().mockReturnValue("temporal context")
        buildToolBudgetContextMock
            .mockReset()
            .mockImplementation((limit?: number) => (limit ? `tool budget: ${limit}` : ""))
        dbMessagesToCoreMock.mockReset().mockResolvedValue([
            {
                role: "user",
                content: "hello from the user"
            }
        ])
        generateThreadNameMock.mockReset().mockResolvedValue("hello thread")
        getUserIdentityMock.mockReset()
        getSupermemoryTurnContextMock.mockReset().mockResolvedValue(null)
        runOpeningDecisionsMock.mockReset().mockResolvedValue({})
        getModelMock.mockReset()
        getToolkitMock.mockReset().mockResolvedValue({
            web_search: {
                description: "Search"
            }
        })
        resolveGeneratedImageContextUrlMock.mockReset().mockResolvedValue({
            url: "https://r2.example.com/references/user-1/generated-context/context.webp",
            mediaType: "image/webp"
        })
        manualStreamTransformMock.mockReset().mockImplementation(
            (
                parts: Array<{ type: string; text?: string }>,
                totalTokenUsage: {
                    promptTokens: number
                    completionTokens: number
                    reasoningTokens: number
                    totalTokens: number
                    estimatedCostUsd?: number
                    estimatedPromptCostUsd?: number
                    estimatedCompletionCostUsd?: number
                },
                _uploadPromises: Promise<void>[],
                _userId: string,
                _ctx: unknown,
                _streamMetrics?: { firstVisibleAtMs?: number },
                options?: { onPartsChanged?: () => void }
            ) =>
                new TransformStream({
                    transform(
                        chunk: {
                            type: string
                            text?: string
                            usage?: {
                                inputTokens?: number
                                outputTokens?: number
                                outputTokenDetails?: { reasoningTokens?: number }
                                totalTokens?: number
                                raw?: {
                                    cost_details?: {
                                        upstream_inference_cost?: number
                                        upstream_inference_prompt_cost?: number
                                        upstream_inference_completions_cost?: number
                                    }
                                }
                            }
                        },
                        controller
                    ) {
                        if (chunk.type === "text-delta" && chunk.text) {
                            parts.push({
                                type: "text",
                                text: chunk.text
                            })
                            options?.onPartsChanged?.()
                        }

                        if (chunk.type === "finish-step") {
                            totalTokenUsage.promptTokens += chunk.usage?.inputTokens ?? 0
                            totalTokenUsage.completionTokens += chunk.usage?.outputTokens ?? 0
                            totalTokenUsage.reasoningTokens +=
                                chunk.usage?.outputTokenDetails?.reasoningTokens ?? 0
                            totalTokenUsage.totalTokens +=
                                chunk.usage?.totalTokens ??
                                (chunk.usage?.inputTokens ?? 0) + (chunk.usage?.outputTokens ?? 0)
                            totalTokenUsage.estimatedCostUsd =
                                (totalTokenUsage.estimatedCostUsd ?? 0) +
                                (chunk.usage?.raw?.cost_details?.upstream_inference_cost ?? 0)
                            totalTokenUsage.estimatedPromptCostUsd =
                                (totalTokenUsage.estimatedPromptCostUsd ?? 0) +
                                (chunk.usage?.raw?.cost_details?.upstream_inference_prompt_cost ??
                                    0)
                            totalTokenUsage.estimatedCompletionCostUsd =
                                (totalTokenUsage.estimatedCompletionCostUsd ?? 0) +
                                (chunk.usage?.raw?.cost_details
                                    ?.upstream_inference_completions_cost ?? 0)
                        }

                        controller.enqueue(chunk)
                    }
                })
        )
        smoothStreamMock.mockReset().mockReturnValue("smooth-transform")
        isStepCountMock.mockReset().mockReturnValue("stop-after-100")
        streamTextMock.mockReset()
        Reflect.deleteProperty(process.env, "BRAVE_API_KEY")
        Reflect.deleteProperty(process.env, "R2_PUBLIC_BASE_URL")
        Reflect.deleteProperty(process.env, "PERPLEXITY_API_KEY")
        Reflect.deleteProperty(process.env, "SUPERMEMORY_API_KEY")
        Reflect.deleteProperty(process.env, "VERCEL_TOKEN")
        Reflect.deleteProperty(process.env, "VERCEL_TEAM_ID")
        Reflect.deleteProperty(process.env, "VERCEL_PROJECT_ID")
        vi.spyOn(console, "error").mockImplementation(() => {})
    })

    it("rejects an empty request body", async () => {
        const response = await chatPOSTHandler(
            createCtx(),
            new Request("https://example.com/chat", {
                method: "POST",
                body: "   "
            })
        )

        expect(response.status).toBe(400)
        await expect(response.json()).resolves.toMatchObject({
            code: "bad_request:chat"
        })
    })

    it("rejects invalid JSON payloads", async () => {
        const response = await chatPOSTHandler(createCtx(), createRequest("{not-json"))

        expect(response.status).toBe(400)
        await expect(response.json()).resolves.toMatchObject({
            code: "bad_request:chat"
        })
    })

    it("rejects missing required fields", async () => {
        const response = await chatPOSTHandler(createCtx(), createRequest({ model: "shared-text" }))

        expect(response.status).toBe(400)
        await expect(response.json()).resolves.toMatchObject({
            code: "bad_request:chat"
        })
    })

    it("rejects edit/retry requests without a thread id", async () => {
        const response = await chatPOSTHandler(
            createCtx(),
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                targetFromMessageId: "msg-1"
            })
        )

        expect(response.status).toBe(400)
        await expect(response.json()).resolves.toMatchObject({
            code: "bad_request:chat"
        })
    })

    it("rejects unauthorized users before model resolution", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ error: "Unauthorized" })

        const response = await chatPOSTHandler(
            createCtx(),
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: []
            })
        )

        expect(response.status).toBe(401)
        await expect(response.json()).resolves.toMatchObject({
            code: "unauthorized:chat"
        })
        expect(getModelMock).not.toHaveBeenCalled()
    })

    it("forwards model-resolution errors", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce(new ChatError("bad_model:api"))

        const response = await chatPOSTHandler(
            createCtx(),
            createRequest({
                model: "missing-model",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: []
            })
        )

        expect(response.status).toBe(500)
        await expect(response.json()).resolves.toMatchObject({
            code: "bad_model:api"
        })
    })

    it("rejects free users when the selected model requires pro", async () => {
        process.env.SUPERMEMORY_API_KEY = "deployment-memory-key"
        const fetchMock = vi.spyOn(globalThis, "fetch")
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelName: "Shared Text",
            providerSource: "internal",
            abilities: ["function_calling"],
            registry: {
                models: {
                    "shared-text": {
                        abilities: ["function_calling"]
                    }
                }
            },
            availableToPickFor: "pro"
        })

        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "reserveCreditForMessage":
                    return {
                        allowed: false,
                        reason: "plan"
                    }
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: ["supermemory"],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(403)
        await expect(response.json()).resolves.toMatchObject({
            code: "forbidden:chat",
            cause: "Pro plan required for the selected model."
        })
        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "createThreadOrInsertMessages",
            expect.anything()
        )
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("returns rate_limit when monthly included usage is exhausted", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelName: "Shared Text",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: []
                    }
                }
            }
        })

        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "reserveCreditForMessage":
                    return {
                        allowed: false,
                        reason: "usage",
                        window: "monthly",
                        usedUsd: 10,
                        limitUsd: 10,
                        remainingUsd: 0
                    }
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(429)
        await expect(response.json()).resolves.toMatchObject({
            code: "rate_limit:chat",
            cause: "Included usage limit reached for the selected request."
        })
        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "createThreadOrInsertMessages",
            expect.anything()
        )
    })

    it("releases the early model reservation when persisting a hosted context-limit rejection", async () => {
        const largeText = "x".repeat(24_000)
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock
            .mockResolvedValueOnce({
                model: { modelType: "text" },
                modelId: "shared-text",
                modelName: "Shared Text",
                runtimeProvider: "openrouter",
                providerSource: "internal",
                abilities: [],
                registry: {
                    models: {
                        "shared-text": {
                            abilities: [],
                            contextLength: 100_000,
                            maxTokens: 10_000,
                            inputUsdPer1MTokens: 200
                        }
                    }
                }
            })
            .mockResolvedValueOnce(new ChatError("bad_model:api"))
        dbMessagesToCoreMock.mockResolvedValueOnce([
            {
                role: "user",
                content: largeText
            }
        ])

        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "releaseReservedCreditForMessage":
                    return null
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "finalizeStream":
                case "patchMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: largeText }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        const responseJson = await response.json()
        expect(responseJson).toMatchObject({
            threadId: "thread-1",
            contextLimit: true
        })
        expect(streamTextMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith("reserveCreditForMessage", expect.anything())
        expect(ctx.runMutation).toHaveBeenCalledWith("releaseReservedCreditForMessage", {
            userId: "user-1",
            messageKey: "assistant-1:model"
        })
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "patchMessage",
            expect.objectContaining({
                threadId: "thread-1",
                messageId: "assistant-1",
                parts: [
                    expect.objectContaining({
                        type: "error",
                        error: expect.objectContaining({
                            code: "context_limit_exceeded"
                        })
                    })
                ],
                metadata: expect.objectContaining({
                    creditCounted: false,
                    creditUnits: 0
                })
            })
        )
    })

    it("falls back to OpenRouter BYOK when hosted context is exceeded but the model window is not", async () => {
        const largeText = "x".repeat(24_000)
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return []
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        const registry = {
            models: {
                "shared-text": {
                    abilities: [],
                    contextLength: 100_000,
                    maxTokens: 10_000,
                    inputUsdPer1MTokens: 200
                }
            }
        }
        getModelMock
            .mockResolvedValueOnce({
                model: { modelType: "text" },
                modelId: "shared-text",
                modelName: "Shared Text",
                runtimeProvider: "openrouter",
                providerSource: "internal",
                abilities: [],
                registry
            })
            .mockResolvedValueOnce({
                model: { modelType: "text" },
                modelId: "shared-text",
                modelName: "Shared Text",
                runtimeProvider: "openrouter",
                providerSource: "openrouter",
                abilities: [],
                registry
            })
        dbMessagesToCoreMock
            .mockResolvedValueOnce([
                {
                    role: "user",
                    content: largeText
                }
            ])
            .mockResolvedValueOnce([
                {
                    role: "user",
                    content: largeText
                }
            ])
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: largeText }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        const responseText = await response.text()
        expect(responseText).not.toContain("switch to BYOK")
        expect(streamTextMock).toHaveBeenCalled()
        expect(getModelMock).toHaveBeenLastCalledWith(
            expect.anything(),
            "shared-text",
            expect.objectContaining({ openRouterByokOnly: true })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                providerSource: "openrouter",
                counted: false
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "finalizeStream",
            expect.objectContaining({
                metadata: expect.objectContaining({
                    contextRouting: expect.objectContaining({
                        mode: "byok_fallback",
                        reason: "message"
                    })
                })
            })
        )
    })

    describe("whose key pays for a chat reply", () => {
        /** Runs a turn for a user with their own key, and reports what was billed and recorded. */
        const runKeyedTurn = async ({
            admittedAs = "internal",
            finish = async () => "stop",
            reserveModel = () => ({ allowed: true }),
            reserveTools = () => ({ allowed: true }),
            enabledTools = [],
            text = "hello"
        }: {
            /** Who pays when the message is sent. By the time it runs, settings say hosted. */
            admittedAs?: "internal" | "openrouter" | "custom"
            finish?: (switchToUserKey: () => Promise<unknown>) => Promise<string>
            reserveModel?: (modelSource: string) => object
            reserveTools?: (modelSource: string) => object
            enabledTools?: string[]
            text?: string
        }) => {
            process.env.PERPLEXITY_API_KEY = "server-perplexity-key"
            const abilities = ["function_calling"]
            const ctx = createCtx()
            const credit: string[] = []
            let modelSource = ""
            let metadata: Record<string, unknown> | undefined
            ctx.runMutation.mockImplementation(
                async (name: string, args: Record<string, unknown>) => {
                    switch (name) {
                        case "createThreadOrInsertMessages":
                            return {
                                threadId: "thread-1",
                                assistantMessageId: "assistant-1",
                                assistantMessageConvexId: 42
                            }
                        case "appendStreamId":
                            return "stream-1"
                        case "reserveCreditForMessage":
                            modelSource = String(args.providerSource)
                            credit.push(`reserve ${modelSource} counted=${args.counted}`)
                            return reserveModel(modelSource)
                        case "releaseReservedCreditForMessage":
                            credit.push("release")
                            return null
                        case "commitReservedCreditForMessage":
                            credit.push("commit")
                            return { committed: true }
                        case "reserveToolCallBudget":
                            return reserveTools(modelSource)
                        case "finalizeStream":
                            metadata = args.metadata as Record<string, unknown>
                            return null
                        default:
                            return null
                    }
                }
            )
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    if (name === "getUserSettingsInternal")
                        return {
                            userId: "user-1",
                            toolCallLimitPerTurn: 3,
                            generalProviders: {},
                            responseStyle: { verbosity: "default" }
                        }
                    if (name === "getMessagesByThreadId") return []
                    if (name === "getThreadPersonaSnapshotInternal") return null
                    throw new Error(`Unexpected query: ${name}`)
                })
            )
            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
            getModelMock.mockImplementation(
                async (
                    _ctx: unknown,
                    _id: string,
                    // Only the worker resolves by user ID; admission uses the caller's identity.
                    options?: { openRouterByokOnly?: boolean; userId?: string }
                ) => {
                    const savedSource = options?.userId ? "internal" : admittedAs
                    return {
                        model: { modelType: "text" },
                        modelId: "shared-text",
                        modelName: "Shared Text",
                        runtimeProvider: "openrouter",
                        providerSource: options?.openRouterByokOnly ? "openrouter" : savedSource,
                        abilities,
                        registry: {
                            providers: { openrouter: { key: "user-key", usageMode: "fallback" } },
                            models: {
                                "shared-text": {
                                    abilities,
                                    contextLength: 100_000,
                                    maxTokens: 10_000,
                                    inputUsdPer1MTokens: 200
                                }
                            }
                        }
                    }
                }
            )
            dbMessagesToCoreMock.mockResolvedValue([{ role: "user", content: text }])
            // The seventh argument holds the stream callbacks. Visible output makes a turn billable.
            let callbacks:
                | { onFirstVisible: () => void; getProviderErrorSource: () => object }
                | undefined
            manualStreamTransformMock.mockImplementationOnce((...args: unknown[]) => {
                callbacks = args[6] as typeof callbacks
                return new TransformStream()
            })
            streamTextMock.mockImplementationOnce(
                ({ model }: { model: { switchToUserKey: () => Promise<unknown> } }) => ({
                    stream: createObjectStream([]),
                    finishReason: finish(model.switchToUserKey).then((reason) => {
                        callbacks?.onFirstVisible()
                        return reason
                    })
                })
            )

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: { role: "user", parts: [{ type: "text", text }] },
                    enabledTools,
                    autoSelectTools: false,
                    reasoningEffort: "off"
                })
            )
            await response.text()
            return {
                status: response.status,
                credit,
                metadata,
                errorSource: callbacks?.getProviderErrorSource()
            }
        }

        const HOSTED = "reserve internal counted=true"
        const USER = "reserve openrouter counted=false"

        it("bills hosted in Fallback while hosted answers", async () => {
            const turn = await runKeyedTurn({})
            expect(turn.credit).toEqual([HOSTED, "commit"])
            expect(turn.metadata).toMatchObject({
                creditProviderSource: "internal",
                creditCounted: true
            })
        })

        it("moves the bill and the label when hosted gives up", async () => {
            const turn = await runKeyedTurn({
                finish: async (switchToUserKey) => {
                    await switchToUserKey()
                    return "stop"
                }
            })
            expect(turn.credit).toEqual([HOSTED, "release", USER, "commit"])
            expect(turn.metadata).toMatchObject({
                creditProviderSource: "openrouter",
                creditCounted: false
            })
        })

        it("still labels the user's key when it fails after taking over", async () => {
            const turn = await runKeyedTurn({
                finish: async (switchToUserKey) => {
                    await switchToUserKey()
                    throw new Error("invalid key")
                }
            })
            expect(turn.credit).toEqual([HOSTED, "release", USER, "release"])
            expect(turn.metadata).toMatchObject({ creditProviderSource: "openrouter" })
            expect(turn.errorSource).toMatchObject({ keySource: "byok" })
        })

        it("stays on the user's key when the mode changes after sending", async () => {
            const turn = await runKeyedTurn({ admittedAs: "openrouter" })
            expect(turn.credit).toEqual([USER, "commit"])
            expect(turn.metadata).toMatchObject({ creditProviderSource: "openrouter" })
        })

        it("never runs a custom provider's turn on the app's key", async () => {
            // Deleting a custom model that shadows a built-in one leaves the hosted model behind.
            const turn = await runKeyedTurn({ admittedAs: "custom" })
            expect(streamTextMock).not.toHaveBeenCalled()
            expect(turn.credit).toEqual(["reserve custom counted=false", "release"])
        })

        it("runs a long chat on the user's key when included usage has also run out", async () => {
            const turn = await runKeyedTurn({
                text: "x".repeat(24_000),
                reserveModel: (modelSource) =>
                    modelSource === "internal"
                        ? { allowed: false, reason: "usage" }
                        : { allowed: true }
            })
            expect(turn.credit).toEqual([HOSTED, USER, "commit"])
            expect(turn.metadata).toMatchObject({
                creditProviderSource: "openrouter",
                contextRouting: { mode: "byok_fallback" }
            })
        })

        it("frees included usage for tools by moving the reply to the user's key", async () => {
            const refused = { allowed: false, reason: "usage", window: "five_hour" }
            const moved = await runKeyedTurn({
                enabledTools: ["web_search"],
                reserveTools: (modelSource) =>
                    modelSource === "internal" ? refused : { allowed: true }
            })
            expect(moved.status).toBe(200)
            expect(moved.credit).toEqual([HOSTED, "release", USER, "commit"])

            const rejected = await runKeyedTurn({
                enabledTools: ["web_search"],
                reserveTools: () => refused
            })
            expect(rejected.status).toBe(429)
            expect(rejected.credit).toEqual([HOSTED, "release", USER, "release"])
        })
    })

    it("allows BYOK requests to bypass hosted context limits", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "shared-text",
            modelName: "Shared Text",
            runtimeProvider: "openrouter",
            providerSource: "openrouter",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: [],
                        contextLength: 100_000,
                        maxTokens: 10_000,
                        inputUsdPer1MTokens: 10
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "x".repeat(24_000) }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        await response.text()
        expect(streamTextMock).toHaveBeenCalled()
    })

    it("persists model context-limit rejections for BYOK requests", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "shared-text",
            modelName: "Shared Text",
            runtimeProvider: "openrouter",
            providerSource: "openrouter",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: [],
                        contextLength: 12_000,
                        maxTokens: 4_000,
                        inputUsdPer1MTokens: 10
                    }
                }
            }
        })

        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "releaseReservedCreditForMessage":
                    return null
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "finalizeStream":
                case "patchMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "word ".repeat(8_000) }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({
            threadId: "thread-1",
            contextLimit: true
        })
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "patchMessage",
            expect.objectContaining({
                parts: [
                    expect.objectContaining({
                        type: "error",
                        error: expect.objectContaining({
                            message: expect.stringContaining("too long for the selected model")
                        })
                    })
                ]
            })
        )
        expect(streamTextMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith("reserveCreditForMessage", expect.anything())
        expect(ctx.runMutation).toHaveBeenCalledWith("releaseReservedCreditForMessage", {
            userId: "user-1",
            messageKey: "assistant-1:model"
        })
    })

    // Magic and Auto verbosity both decide on the opening, so either commits it early.
    it.each([
        [false, false],
        [true, false],
        [false, true]
    ])(
        "releases the model reservation on budget denial with Magic=%s, Auto verbosity=%s",
        async (magic, autoVerbosity) => {
            process.env.PERPLEXITY_API_KEY = "server-perplexity-key"
            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
            getModelMock.mockResolvedValueOnce({
                model: { modelType: "text" },
                modelName: "Shared Text",
                providerSource: "internal",
                abilities: ["function_calling"],
                registry: {
                    models: {
                        "shared-text": {
                            abilities: ["function_calling"]
                        }
                    }
                }
            })

            const ctx = createCtx()
            ctx.runMutation.mockImplementation(async (name: string) => {
                switch (name) {
                    case "createThreadOrInsertMessages":
                        return {
                            createdThread: true,
                            threadId: "thread-1",
                            assistantMessageId: "assistant-1",
                            assistantMessageConvexId: "db-assistant",
                            createdMessageIds: ["db-user", "db-assistant"]
                        }
                    case "completeOpeningDecisions":
                    case "rollbackRejectedOpening":
                        return null
                    case "reserveCreditForMessage":
                        return {
                            allowed: true,
                            bypassed: false,
                            existing: false,
                            committed: false
                        }
                    case "reserveToolCallBudget":
                        return {
                            allowed: false,
                            reason: "quota"
                        }
                    case "releaseReservedCreditForMessage":
                        return null
                    default:
                        throw new Error(`Unexpected mutation: ${name}`)
                }
            })
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    switch (name) {
                        case "getMessagesByThreadId":
                            return [{ _id: "db-message-1" }]
                        case "getUserSettingsInternal":
                            return {
                                userId: "user-1",
                                searchProvider: "firecrawl",
                                searchIncludeSourcesByDefault: false,
                                toolCallLimitPerTurn: 3,
                                generalProviders: {},
                                ...(autoVerbosity
                                    ? {}
                                    : { responseStyle: { verbosity: "default" } })
                            }
                        default:
                            throw new Error(`Unexpected query: ${name}`)
                    }
                })
            )

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "hello" }]
                    },
                    enabledTools: ["web_search"],
                    autoSelectTools: magic,
                    reasoningEffort: "off"
                })
            )

            expect(response.status).toBe(429)
            expect(ctx.runMutation).toHaveBeenCalledWith("releaseReservedCreditForMessage", {
                userId: "user-1",
                messageKey: "assistant-1:model"
            })
            if (magic || autoVerbosity)
                expect(ctx.runMutation).toHaveBeenCalledWith(
                    "rollbackRejectedOpening",
                    expect.objectContaining({
                        threadId: "thread-1",
                        createdMessageIds: ["db-user", "db-assistant"]
                    })
                )
            else
                expect(ctx.runMutation).not.toHaveBeenCalledWith(
                    "createThreadOrInsertMessages",
                    expect.anything()
                )
        }
    )

    // Magic and Auto verbosity both decide on the opening, so either commits it early.
    it.each([
        [false, false],
        [true, false],
        [false, true]
    ])(
        "releases the model reservation on budget error with Magic=%s, Auto verbosity=%s",
        async (magic, autoVerbosity) => {
            process.env.PERPLEXITY_API_KEY = "server-perplexity-key"
            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
            getModelMock.mockResolvedValueOnce({
                model: { modelType: "text" },
                modelName: "Shared Text",
                providerSource: "internal",
                abilities: ["function_calling"],
                registry: {
                    models: {
                        "shared-text": {
                            abilities: ["function_calling"]
                        }
                    }
                }
            })

            const ctx = createCtx()
            ctx.runMutation.mockImplementation(async (name: string) => {
                switch (name) {
                    case "createThreadOrInsertMessages":
                        return {
                            createdThread: true,
                            threadId: "thread-1",
                            assistantMessageId: "assistant-1",
                            assistantMessageConvexId: "db-assistant",
                            createdMessageIds: ["db-user", "db-assistant"]
                        }
                    case "completeOpeningDecisions":
                    case "rollbackRejectedOpening":
                        return null
                    case "reserveCreditForMessage":
                        return {
                            allowed: true,
                            bypassed: false,
                            existing: false,
                            committed: false
                        }
                    case "reserveToolCallBudget":
                        throw new Error("tool budget failure")
                    case "releaseReservedCreditForMessage":
                        return null
                    default:
                        throw new Error(`Unexpected mutation: ${name}`)
                }
            })
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    switch (name) {
                        case "getUserSettingsInternal":
                            return {
                                userId: "user-1",
                                searchProvider: "firecrawl",
                                searchIncludeSourcesByDefault: false,
                                toolCallLimitPerTurn: 3,
                                generalProviders: {},
                                ...(autoVerbosity
                                    ? {}
                                    : { responseStyle: { verbosity: "default" } })
                            }
                        default:
                            throw new Error(`Unexpected query: ${name}`)
                    }
                })
            )

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "hello" }]
                    },
                    enabledTools: ["web_search"],
                    autoSelectTools: magic,
                    reasoningEffort: "off"
                })
            )

            expect(response.status).toBe(400)
            await expect(response.json()).resolves.toMatchObject({
                code: "bad_request:chat"
            })
            expect(ctx.runMutation).toHaveBeenCalledWith("releaseReservedCreditForMessage", {
                userId: "user-1",
                messageKey: "assistant-1:model"
            })
            if (magic || autoVerbosity)
                expect(ctx.runMutation).toHaveBeenCalledWith(
                    "rollbackRejectedOpening",
                    expect.objectContaining({
                        threadId: "thread-1",
                        createdMessageIds: ["db-user", "db-assistant"]
                    })
                )
            else
                expect(ctx.runMutation).not.toHaveBeenCalledWith(
                    "createThreadOrInsertMessages",
                    expect.anything()
                )
        }
    )

    it.each([false, true])(
        "reports acceptance accurately when setup fails (saved=%s)",
        async (saved) => {
            const ctx = createCtx()
            ctx.runMutation.mockImplementation(async (name: string) => {
                switch (name) {
                    case "reserveCreditForMessage":
                        return {
                            allowed: true,
                            bypassed: false,
                            existing: false,
                            committed: false
                        }
                    case "createThreadOrInsertMessages":
                        if (saved)
                            return { threadId: "thread-1", assistantMessageConvexId: "assistant-1" }
                        throw new Error("db failure")
                    case "releaseReservedCreditForMessage":
                        return null
                    default:
                        throw new Error(`Unexpected mutation: ${name}`)
                }
            })

            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
            getModelMock.mockResolvedValueOnce({
                model: { modelType: "text" },
                modelName: "Shared Text",
                providerSource: "internal",
                abilities: [],
                registry: {
                    models: {
                        "shared-text": {
                            abilities: []
                        }
                    }
                }
            })
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    switch (name) {
                        case "getUserSettingsInternal":
                            return {
                                userId: "user-1",
                                searchProvider: "firecrawl",
                                searchIncludeSourcesByDefault: false,
                                toolCallLimitPerTurn: 3,
                                generalProviders: {}
                            }
                        default:
                            throw new Error(`Unexpected query: ${name}`)
                    }
                })
            )

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "hello" }]
                    },
                    enabledTools: []
                })
            )

            expect(response.status).toBe(400)
            expect(response.headers.get("X-Silkchat-Accepted-Thread")).toBe(
                saved ? "thread-1" : null
            )
            expect(ctx.runMutation).toHaveBeenCalledWith(
                "createThreadOrInsertMessages",
                expect.objectContaining({
                    generationConfig: expect.objectContaining({
                        toolCallLimitPerTurn: 3,
                        resolvedToolCallLimitPerTurn: 0
                    })
                })
            )
            await expect(response.json()).resolves.toMatchObject({
                code: "bad_request:chat"
            })
            expect(ctx.runMutation).toHaveBeenCalledWith("releaseReservedCreditForMessage", {
                userId: "user-1",
                messageKey: "assistant-1:model"
            })
        }
    )

    it.each([
        [false, false, false, false],
        [true, false, false, false],
        [true, true, false, false],
        [true, true, true, false],
        [true, true, true, true],
        [false, false, false, false, true]
    ])(
        "streams with new thread=%s, classifier failure=%s, tool use=%s, budget denied=%s, quick look=%s",
        async (createdThread, classifierFailed, usesFallbackTool, budgetDenied, quickLook = false) => {
            const reply = quickLook
                ? 'Hello world\n<carousel mode="quick-look" query="snow leopard"></carousel>'
                : "Hello world"
            if (quickLook) {
                process.env.BRAVE_API_KEY = "configured"
                process.env.R2_PUBLIC_BASE_URL = "https://assets.test"
            }
            let fallbackResults: Array<{ allowed: boolean }> = []
            const preloaded = createdThread && !classifierFailed
            if (classifierFailed) {
                process.env.SUPERMEMORY_API_KEY = "configured-memory"
                process.env.VERCEL_TEAM_ID = "team"
                process.env.VERCEL_PROJECT_ID = "project"
                process.env.VERCEL_TOKEN = "token"
                getToolkitMock.mockResolvedValue({
                    web_search: { description: "Search" },
                    execute_code: { description: "Execute" }
                })
            }

            runOpeningDecisionsMock.mockImplementation(async (options) =>
                !options.callers.tools
                    ? {}
                    : classifierFailed
                      ? { tools: { skillIds: [], failed: true } }
                      : options.createdThread
                        ? { tools: { skillIds: ["web_search"], failed: false } }
                        : {}
            )
            process.env.PERPLEXITY_API_KEY = "server-perplexity-key"
            const ctx = createCtx()
            ctx.runMutation.mockImplementation(async (name: string) => {
                switch (name) {
                    case "createThreadOrInsertMessages":
                        return {
                            createdThread,
                            threadId: "thread-1",
                            assistantMessageId: "assistant-1",
                            assistantMessageConvexId: 42
                        }
                    case "completeOpeningDecisions":
                        return null
                    case "appendStreamId":
                        return "stream-1"
                    case "reserveCreditForMessage":
                        return {
                            allowed: true,
                            bypassed: false,
                            existing: false,
                            committed: false
                        }
                    case "consumeReservedToolCall":
                        return { allowed: true }
                    case "reserveToolCallBudget":
                        return {
                            allowed: !budgetDenied,
                            existing: false,
                            bypassed: false,
                            reservedCalls: 3
                        }
                    case "commitReservedCreditForMessage":
                        return {
                            committed: true
                        }
                    case "updateThreadStreamingState":
                    case "finalizeStream":
                    case "patchMessage":
                    case "finalizeToolCallBudget":
                        return null
                    default:
                        throw new Error(`Unexpected mutation: ${name}`)
                }
            })
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    switch (name) {
                        case "getMessagesByThreadId":
                            return [{ _id: "db-message-1" }]
                        case "getUserSettingsInternal":
                            return {
                                userId: "user-1",
                                searchProvider: "firecrawl",
                                searchIncludeSourcesByDefault: false,
                                toolCallLimitPerTurn: 3,
                                generalProviders: {}
                            }
                        case "getThreadPersonaSnapshotInternal":
                            return null
                        default:
                            throw new Error(`Unexpected query: ${name}`)
                    }
                })
            )

            const runtimeModel = { provider: "runtime-openai", modelType: "text" }
            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
            getModelMock.mockResolvedValueOnce({
                model: runtimeModel,
                modelId: "gpt-5.4-mini",
                modelName: "GPT 5.4 Mini",
                runtimeProvider: "openai",
                providerSource: "internal",
                abilities: ["function_calling", "effort_control"],
                registry: {
                    models: {
                        "shared-text": {
                            abilities: [],
                            id: "gpt-5.6-luna",
                            knowledgeCutoff: "2026-02-16",
                            maxTokens: 2048
                        }
                    }
                }
            })
            manualStreamTransformMock.mockImplementationOnce(
                (
                    parts: Array<{ type: string; text?: string }>,
                    totalTokenUsage: {
                        promptTokens: number
                        completionTokens: number
                        reasoningTokens: number
                        totalTokens: number
                        estimatedCostUsd?: number
                        estimatedPromptCostUsd?: number
                        estimatedCompletionCostUsd?: number
                    },
                    _uploadPromises: Promise<void>[],
                    _userId: string,
                    _ctx: unknown,
                    streamMetrics?: {
                        firstVisibleAtMs?: number
                    },
                    options?: {
                        onToolCall?: (toolCall: { toolCallId: string; toolName: string }) => void
                        onFirstVisible?: () => void
                    }
                ) => {
                    options?.onToolCall?.({ toolCallId: "call-1", toolName: "web_search" })
                    options?.onFirstVisible?.()
                    parts.push({
                        type: "text",
                        text: reply
                    })
                    totalTokenUsage.promptTokens = 12
                    totalTokenUsage.completionTokens = 34
                    totalTokenUsage.reasoningTokens = 5
                    totalTokenUsage.totalTokens = 46
                    totalTokenUsage.estimatedCostUsd = 0.001552
                    totalTokenUsage.estimatedPromptCostUsd = 0.000757
                    totalTokenUsage.estimatedCompletionCostUsd = 0.000795
                    if (streamMetrics) {
                        streamMetrics.firstVisibleAtMs = Date.now()
                    }

                    return new TransformStream({
                        async start() {
                            if (classifierFailed) {
                                expect(
                                    ctx.runMutation.mock.calls.filter(
                                        ([name]) => name === "reserveToolCallBudget"
                                    )
                                ).toHaveLength(0)
                                if (usesFallbackTool) {
                                    const controller = getToolkitMock.mock.calls[0][3]
                                    fallbackResults = await Promise.all([
                                        controller.consumeToolCall({
                                            toolCallId: "search-1",
                                            toolName: "web_search"
                                        }),
                                        controller.consumeToolCall({
                                            toolCallId: "code-1",
                                            toolName: "execute_code"
                                        })
                                    ])
                                }
                            }
                        }
                    })
                }
            )
            streamTextMock.mockReturnValueOnce({
                stream: createObjectStream([
                    { type: "text-start", id: "text-1" },
                    { type: "text-delta", id: "text-1", text: reply },
                    {
                        type: "finish-step",
                        finishReason: "stop",
                        usage: {
                            inputTokens: 12,
                            outputTokens: 34,
                            outputTokenDetails: {
                                reasoningTokens: 5
                            }
                        }
                    },
                    { type: "text-end", id: "text-1" }
                ]),
                finishReason: Promise.resolve("stop")
            })

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "hello" }]
                    },
                    enabledTools: createdThread ? [] : ["web_search"],
                    reasoningEffort: "medium",
                    clientId: "client-1"
                })
            )

            expect(response.status).toBe(200)
            const responseText = await response.text()

            expect(generateThreadNameMock).toHaveBeenCalledTimes(1)
            expect(buildPromptMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    enabledTools: classifierFailed
                        ? ["web_search", "code_execution"]
                        : ["web_search"],
                    userSettings: expect.objectContaining({}),
                    personaPrompt: undefined,
                    includeTemporalContext: false
                })
            )
            expect(getToolkitMock).toHaveBeenCalledWith(
                ctx,
                classifierFailed ? expect.arrayContaining(["web_search"]) : ["web_search"],
                expect.objectContaining({}),
                expect.any(Object),
                { useStrictCharts: undefined }
            )
            expect(buildImageReferenceContextMock).not.toHaveBeenCalled()
            expect(isStepCountMock).toHaveBeenCalledWith(100)
            expect(streamTextMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    model: runtimeModel,
                    maxOutputTokens: 2048,
                    stopWhen: ["stop-after-100", expect.any(Function)],
                    tools: expect.objectContaining({
                        web_search: {
                            description: "Search"
                        },
                        load_skill: expect.objectContaining({
                            execute: expect.any(Function)
                        })
                    }),
                    messages: [
                        {
                            role: "system",
                            content: "system prompt"
                        },
                        {
                            role: "user",
                            content: "hello from the user"
                        },
                        {
                            role: "system",
                            content: expect.stringContaining(
                                preloaded
                                    ? "## Preloaded Skills"
                                    : "temporal context\n\ntool budget: 3\n\n## Available Skills"
                            )
                        }
                    ]
                })
            )

            const streamOptions = streamTextMock.mock.calls[0][0]
            if (createdThread) {
                expect(responseText).toContain("autoSelectedTools")
                const toolsCaller = runOpeningDecisionsMock.mock.calls[0][0].callers.tools
                expect(toolsCaller.state.chatModel.knowledgeCutoff).toBe("2026-02-16")
                expect(toolsCaller.state.skills).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            id: "web_search",
                            availability: "available_to_enable"
                        })
                    ])
                )
                if (preloaded)
                    expect(streamOptions.messages.at(-1).content).toContain("## Web Search Tool")
                if (classifierFailed) {
                    expect(ctx.runMutation).toHaveBeenCalledWith(
                        "completeOpeningDecisions",
                        expect.objectContaining({
                            toolSelection: expect.objectContaining({
                                status: "failed",
                                skillIds: [],
                                enabledTools: expect.arrayContaining(["web_search"])
                            })
                        })
                    )
                }
            }
            const initialStep = streamOptions.prepareStep()
            expect(initialStep.activeTools).toContain("load_skill")
            expect(initialStep.activeTools.includes("web_search")).toBe(preloaded)
            const skillResult = await streamOptions.tools.load_skill.execute(
                { skill: "web_search" },
                {} as never
            )
            expect(skillResult).toMatchObject({
                skill: "web_search",
                instructions: expect.stringContaining("## Web Search Tool")
            })
            expect(streamOptions.prepareStep().activeTools).toContain("web_search")
            if (classifierFailed) {
                expect(initialStep.activeTools).not.toContain("execute_code")
                await streamOptions.tools.load_skill.execute({ skill: "code_execution" })
                expect(streamOptions.prepareStep().activeTools).toContain("execute_code")
            }

            expect(initialStep.activeTools.includes("web_search")).toBe(preloaded)
            expect(buildPromptMock).toHaveBeenLastCalledWith(
                expect.objectContaining({ useSkillLoader: true })
            )

            expect(ctx.runMutation).toHaveBeenCalledWith("updateThreadStreamingState", {
                expectedStreamId: "stream-1",
                threadId: "thread-1",
                isLive: true,
                streamStartedAt: expect.any(Number),
                currentStreamId: "stream-1",
                currentStreamOwnerClientId: "client-1"
            })
            expect(ctx.runMutation).toHaveBeenCalledWith("appendStreamId", {
                userId: "user-1",
                assistantMessageConvexId: 42,
                threadId: "thread-1",
                ownerClientId: "client-1"
            })
            expect(ctx.runMutation).toHaveBeenCalledWith("finalizeStream", {
                resolveVisuals: quickLook,
                expectedStreamId: "stream-1",
                expectedMessageId: 42,
                threadId: "thread-1",
                messageId: "assistant-1",
                parts: [
                    {
                        type: "text",
                        text: reply
                    }
                ],
                metadata: expect.objectContaining({
                    modelId: "shared-text",
                    modelName: "GPT 5.4 Mini",
                    promptTokens: 12,
                    completionTokens: 34,
                    reasoningTokens: 5,
                    totalTokens: 46,
                    estimatedCostUsd: 0.001552,
                    estimatedPromptCostUsd: 0.000757,
                    estimatedCompletionCostUsd: 0.000795,
                    creditProviderSource: "internal",
                    creditFeature: "chat",
                    creditBucket: "none",
                    creditUnits: 0,
                    creditCounted: true,
                    timeToFirstVisibleMs: expect.any(Number)
                })
            })
            const streamedDeltasText = ctx.runMutation.mock.calls
                .filter(([name]) => name === "appendStreamDeltas")
                .map(([, payload]) => (payload as { chunks?: string }).chunks ?? "")
                .join("")
            if (quickLook) expect(streamedDeltasText).toContain('"visualStatus":"pending"')
            expect(streamedDeltasText).toContain('"totalTokens":46')
            expect(streamedDeltasText).toContain('"estimatedCostUsd":0.001552')
            expect(streamedDeltasText).toMatch(/"timeToFirstVisibleMs":\d+/)
            expect(ctx.runMutation).toHaveBeenCalledWith(
                "reserveCreditForMessage",
                expect.objectContaining({
                    userId: "user-1",
                    threadId: undefined,
                    messageId: "assistant-1",
                    messageKey: "assistant-1:model",
                    modelId: "shared-text",
                    providerSource: "internal",
                    feature: "chat",
                    counted: true,
                    reservedMicrousd: expect.any(Number),
                    pricingSource: "openrouter_estimate",
                    requiredPlan: "pro"
                })
            )
            expect(ctx.runMutation).toHaveBeenCalledWith("commitReservedCreditForMessage", {
                userId: "user-1",
                messageKey: "assistant-1:model",
                threadId: "thread-1",
                messageId: "assistant-1",
                settledMicrousd: 1552,
                pricingSource: "openrouter_reported"
            })
            if (classifierFailed) {
                expect(getSupermemoryTurnContextMock).not.toHaveBeenCalled()
                expect(
                    ctx.scheduler.runAfter.mock.calls.filter(([, fn]) => fn !== "runTurn")
                ).toHaveLength(0)
                expect(getToolkitMock.mock.calls[0][1]).not.toContain("supermemory")
                expect(ctx.runMutation).toHaveBeenCalledWith(
                    "completeOpeningDecisions",
                    expect.objectContaining({
                        toolSelection: expect.objectContaining({
                            enabledTools: ["web_search", "code_execution"],
                            status: "failed"
                        })
                    })
                )
                expect(
                    ctx.runMutation.mock.calls.filter(([name]) => name === "reserveToolCallBudget")
                ).toHaveLength(usesFallbackTool ? 1 : 0)
                expect(
                    ctx.runMutation.mock.calls.filter(
                        ([name]) => name === "consumeReservedToolCall"
                    )
                ).toHaveLength(usesFallbackTool && !budgetDenied ? 2 : 0)
                expect(fallbackResults).toEqual(
                    usesFallbackTool ? [{ allowed: !budgetDenied }, { allowed: !budgetDenied }] : []
                )
            } else {
                expect(ctx.runMutation).toHaveBeenCalledWith("reserveToolCallBudget", {
                    userId: "user-1",
                    threadId: undefined,
                    messageId: "assistant-1",
                    messageKey: "assistant-1:tool-budget",
                    reservedCalls: 3,
                    reservedMicrousd: 15_000
                })
                expect(ctx.runMutation).toHaveBeenCalledWith("finalizeToolCallBudget", {
                    userId: "user-1",
                    messageKey: "assistant-1:tool-budget"
                })
            }
            expect(ctx.runMutation).toHaveBeenCalledWith(
                "finalizeStream",
                expect.objectContaining({
                    threadId: "thread-1",
                    expectedStreamId: "stream-1"
                })
            )
        }
    )

    it("commits retry charges against the persisted assistant id while keeping the attempt-scoped message key", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-original",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "commitReservedCreditForMessage":
                    return {
                        committed: true
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "shared-text",
            modelName: "Shared Text",
            runtimeProvider: "openai",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: [],
                        maxTokens: 2048
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(
            (
                parts: Array<{ type: string; text?: string }>,
                _totalTokenUsage: unknown,
                _uploadPromises: Promise<void>[],
                _userId: string,
                _ctx: unknown,
                streamMetrics?: {
                    firstVisibleAtMs?: number
                },
                options?: {
                    onFirstVisible?: () => void
                    onPartsChanged?: () => void
                }
            ) =>
                new TransformStream({
                    transform(
                        chunk: {
                            type: string
                            text?: string
                        },
                        controller
                    ) {
                        if (chunk.type === "text-delta" && chunk.text) {
                            options?.onFirstVisible?.()
                            parts.push({
                                type: "text",
                                text: chunk.text
                            })
                            options?.onPartsChanged?.()
                            if (streamMetrics) {
                                streamMetrics.firstVisibleAtMs = Date.now()
                            }
                        }

                        controller.enqueue(chunk)
                    }
                })
        )
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([
                { type: "text-start", id: "text-1" },
                { type: "text-delta", id: "text-1", text: "retry response" },
                {
                    type: "finish-step",
                    usage: {
                        inputTokens: 1,
                        outputTokens: 1,
                        totalTokens: 2
                    }
                },
                { type: "text-end", id: "text-1" }
            ]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                id: "thread-1",
                model: "shared-text",
                proposedNewAssistantId: "assistant-attempt",
                targetFromMessageId: "user-msg-1",
                targetMode: "retry",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello again" }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        await response.text()

        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                userId: "user-1",
                threadId: "thread-1",
                messageId: "assistant-attempt",
                messageKey: "assistant-attempt:model",
                modelId: "shared-text"
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "commitReservedCreditForMessage",
            expect.objectContaining({
                userId: "user-1",
                messageKey: "assistant-attempt:model",
                threadId: "thread-1",
                messageId: "assistant-original"
            })
        )
    })

    it("commits the model charge when visible output is followed by a fatal stream error", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "commitReservedCreditForMessage":
                    return {
                        committed: true
                    }
                case "updateThreadStreamingState":
                    return null
                case "releaseReservedCreditForMessage":
                case "finalizeToolCallBudget":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {
                            userId: "user-1",
                            searchProvider: "firecrawl",
                            searchIncludeSourcesByDefault: false,
                            toolCallLimitPerTurn: 3,
                            generalProviders: {}
                        }
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "shared-text",
            modelName: "Shared Text",
            runtimeProvider: "openai",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: [],
                        maxTokens: 2048
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(
            (
                parts: Array<{ type: string; text?: string }>,
                _totalTokenUsage: unknown,
                _uploadPromises: Promise<void>[],
                _userId: string,
                _ctx: unknown,
                streamMetrics?: {
                    firstVisibleAtMs?: number
                },
                options?: {
                    onFirstVisible?: () => void
                }
            ) => {
                options?.onFirstVisible?.()
                parts.push({
                    type: "text",
                    text: "hello before failure"
                })
                if (streamMetrics) {
                    streamMetrics.firstVisibleAtMs = Date.now()
                }

                return new TransformStream()
            }
        )
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([
                { type: "text-start", id: "text-1" },
                { type: "text-delta", id: "text-1", text: "hello before failure" },
                { type: "text-end", id: "text-1" }
            ]),
            finishReason: Promise.reject(new Error("finish failed"))
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                reasoningEffort: "off"
            })
        )

        expect(response.status).toBe(200)
        await response.text()
        await Promise.resolve()

        expect(ctx.runMutation).toHaveBeenCalledWith("commitReservedCreditForMessage", {
            userId: "user-1",
            messageKey: "assistant-1:model",
            threadId: "thread-1",
            messageId: "assistant-1"
        })
        expect(ctx.runMutation).not.toHaveBeenCalledWith("releaseReservedCreditForMessage", {
            userId: "user-1",
            messageKey: "assistant-1:model"
        })
    })

    it("streams via streamDeltas without mid-stream patchMessage calls and finalizes once", async () => {
        const ctx = createCtx()
        const deltaBatches: Array<{ seq: number; chunks: string }> = []
        ctx.runMutation.mockImplementation(async (name: string, args: unknown) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "appendStreamDeltas": {
                    const deltaArgs = args as { seq: number; chunks: string }
                    deltaBatches.push({ seq: deltaArgs.seq, chunks: deltaArgs.chunks })
                    return { ok: true, stopped: false }
                }
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                case "commitReservedCreditForMessage":
                    return { committed: true }
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "isStreamStopped":
                        return false
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "gpt-5.4-mini",
            modelName: "GPT 5.4 Mini",
            runtimeProvider: "openai",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: []
                    }
                }
            }
        })

        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([
                { type: "text-start", id: "text-1" },
                { type: "text-delta", id: "text-1", text: "Hello" },
                { type: "text-delta", id: "text-1", text: " more" },
                { type: "text-delta", id: "text-1", text: " text" },
                { type: "text-end", id: "text-1" }
            ]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: []
            })
        )

        expect(response.status).toBe(200)
        expect(ctx.runMutation.mock.calls.filter(([name]) => name === "patchMessage")).toHaveLength(
            0
        )
        const finalizeCalls = ctx.runMutation.mock.calls.filter(
            ([name]) => name === "finalizeStream"
        )
        expect(finalizeCalls).toHaveLength(1)
        const finalPayload = finalizeCalls[0]?.[1] as {
            threadId?: string
            messageId?: string
            parts?: Array<{ type?: string; text?: string }>
            metadata?: { modelId?: string }
        }
        expect(finalPayload.threadId).toBe("thread-1")
        expect(finalPayload.messageId).toBe("assistant-1")
        expect(finalPayload.parts).toContainEqual({ type: "text", text: "Hello" })
        expect(finalPayload.metadata?.modelId).toBe("shared-text")
        expect(deltaBatches.length).toBeGreaterThanOrEqual(2)
    })

    it("keeps the provider stream alive when the incoming request aborts", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "gpt-5.4-mini",
            modelName: "GPT 5.4 Mini",
            runtimeProvider: "openai",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: []
                    }
                }
            }
        })

        streamTextMock.mockImplementationOnce(() => ({
            stream: new ReadableStream({
                start(controller) {
                    controller.close()
                }
            }),
            finishReason: Promise.resolve("stop")
        }))

        const controller = new AbortController()
        const response = await chatPOSTHandler(
            ctx,
            createAbortableRequest(
                {
                    model: "shared-text",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "hello" }]
                    },
                    enabledTools: []
                },
                controller.signal
            )
        )

        controller.abort("user stop")
        await response.text()

        const generationSignal = streamTextMock.mock.calls[0]?.[0]?.abortSignal as
            | AbortSignal
            | undefined
        expect(generationSignal).toBeDefined()
        expect(generationSignal?.aborted).toBe(false)
    })

    it("schedules the turn runner and persists stream deltas into Convex", async () => {
        const ctx = createCtx()
        const deltaBatches: Array<{ seq: number; chunks: string }> = []

        ctx.runMutation.mockImplementation(async (name: string, args: unknown) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "appendStreamDeltas": {
                    const deltaArgs = args as { seq: number; chunks: string }
                    deltaBatches.push({ seq: deltaArgs.seq, chunks: deltaArgs.chunks })
                    return { ok: true, stopped: false }
                }
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "finalizeToolCallBudget":
                case "commitReservedCreditForMessage":
                case "releaseReservedCreditForMessage":
                    return { committed: true }
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "isStreamStopped":
                        return false
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { modelType: "text" },
            modelId: "gpt-5.4-mini",
            modelName: "GPT 5.4 Mini",
            runtimeProvider: "openai",
            providerSource: "internal",
            abilities: [],
            registry: {
                models: {
                    "shared-text": {
                        abilities: []
                    }
                }
            }
        })
        streamTextMock.mockReturnValueOnce({
            stream: new ReadableStream({
                start(controller) {
                    controller.enqueue({ type: "text-delta", text: "hello world" })
                    controller.close()
                }
            }),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "shared-text",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: []
            })
        )

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({
            threadId: "thread-1",
            streamId: "stream-1",
            assistantMessageId: "assistant-1"
        })
        expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(
            0,
            "runTurn",
            expect.objectContaining({
                job: expect.objectContaining({
                    threadId: "thread-1",
                    streamId: "stream-1",
                    assistantMessageId: "assistant-1"
                })
            })
        )
        const serializedDeltas = deltaBatches.map((b) => b.chunks).join("")
        expect(serializedDeltas).toContain('"type":"start"')
        expect(serializedDeltas).toContain('"type":"finish"')
    })

    it("enables OpenRouter reasoning for toggle-only models when thinking is selected", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { provider: "runtime-openrouter", modelType: "text" },
            modelId: "deepseek-v3.2",
            modelName: "DeepSeek V3.2",
            runtimeProvider: "openrouter",
            providerSource: "openrouter",
            abilities: ["reasoning", "function_calling"],
            registry: {
                models: {
                    "deepseek-v3.2": {
                        abilities: ["reasoning", "function_calling"],
                        supportsDisablingReasoning: true,
                        preferredOpenRouterProviders: ["deepseek"]
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "deepseek-v3.2",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                reasoningEffort: "medium"
            })
        )

        expect(response.status).toBe(200)
        await response.text()

        expect(streamTextMock).toHaveBeenCalledWith(
            expect.objectContaining({
                providerOptions: expect.objectContaining({
                    openrouter: expect.objectContaining({
                        reasoning: {
                            enabled: true
                        },
                        provider: {
                            order: ["deepseek"],
                            allow_fallbacks: true,
                            require_parameters: true
                        },
                        session_id: "thread-1"
                    })
                })
            })
        )
    })

    it("preserves curated provider preferences alongside reasoning control", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getUserCreditPlanInternal":
                        return "pro"
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { provider: "runtime-openrouter", modelType: "text" },
            modelId: "grok-4.3",
            modelName: "Grok 4.3",
            runtimeProvider: "openrouter",
            providerSource: "openrouter",
            abilities: ["reasoning", "vision", "function_calling", "effort_control"],
            registry: {
                models: {
                    "grok-4.3": {
                        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
                        supportsDisablingReasoning: true,
                        preferredOpenRouterProviders: ["xai"]
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "grok-4.3",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                reasoningEffort: "high"
            })
        )

        expect(response.status).toBe(200)
        await response.text()

        expect(streamTextMock).toHaveBeenCalledWith(
            expect.objectContaining({
                providerOptions: expect.objectContaining({
                    openrouter: expect.objectContaining({
                        reasoning: {
                            enabled: true,
                            effort: "high"
                        },
                        provider: {
                            order: ["xai"],
                            allow_fallbacks: true,
                            require_parameters: true
                        },
                        session_id: "thread-1"
                    })
                })
            })
        )
    })

    it.each([true, false])(
        "applies an Auto verbosity decision to the prompt and native verbosity=%s",
        async (supportsVerbosity) => {
            const ctx = createCtx()
            ctx.runMutation.mockImplementation(async (name: string) => {
                switch (name) {
                    case "createThreadOrInsertMessages":
                        return {
                            createdThread: true,
                            threadId: "thread-1",
                            assistantMessageId: "assistant-1",
                            assistantMessageConvexId: 42
                        }
                    case "appendStreamId":
                        return "stream-1"
                    case "reserveCreditForMessage":
                        return {
                            allowed: true,
                            bypassed: false,
                            existing: false,
                            committed: false
                        }
                    case "completeOpeningDecisions":
                    case "updateThreadStreamingState":
                    case "finalizeStream":
                    case "patchMessage":
                    case "reserveToolCallBudget":
                    case "finalizeToolCallBudget":
                    case "releaseReservedCreditForMessage":
                        return null
                    default:
                        throw new Error(`Unexpected mutation: ${name}`)
                }
            })
            ctx.runQuery.mockImplementation(
                withReadinessQueries(async (name: string) => {
                    switch (name) {
                        case "getMessagesByThreadId":
                            return [{ _id: "db-message-1" }]
                        case "getUserSettingsInternal":
                            return {}
                        case "getUserCreditPlanInternal":
                            return "pro"
                        case "getThreadPersonaSnapshotInternal":
                            return null
                        default:
                            throw new Error(`Unexpected query: ${name}`)
                    }
                })
            )
            runOpeningDecisionsMock.mockResolvedValueOnce({
                verbosity: { level: "more", status: "complete" }
            })

            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
            getModelMock.mockResolvedValueOnce({
                model: { provider: "runtime-openrouter", modelType: "text" },
                modelId: "test-model",
                modelName: "Test Model",
                runtimeProvider: "openrouter",
                providerSource: "openrouter",
                abilities: [],
                registry: { models: { "test-model": { abilities: [], supportsVerbosity } } }
            })
            manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
            streamTextMock.mockReturnValueOnce({
                stream: createObjectStream([]),
                finishReason: Promise.resolve("stop")
            })

            const response = await chatPOSTHandler(
                ctx,
                createRequest({
                    model: "test-model",
                    proposedNewAssistantId: "assistant-1",
                    message: {
                        role: "user",
                        parts: [{ type: "text", text: "Explain TCP congestion control in depth" }]
                    },
                    enabledTools: []
                })
            )

            expect(response.status).toBe(200)
            await response.text()

            expect(runOpeningDecisionsMock.mock.calls[0][0].callers.tools).toBeUndefined()
            expect(ctx.runMutation).toHaveBeenCalledWith("completeOpeningDecisions", {
                threadId: "thread-1",
                authorId: "user-1",
                verbosity: { level: "more", status: "complete" }
            })
            expect(buildPromptMock).toHaveBeenLastCalledWith(
                expect.objectContaining({ verbosity: "more" })
            )
            expect(streamTextMock.mock.calls[0][0].providerOptions.openrouter.verbosity).toBe(
                supportsVerbosity ? "high" : undefined
            )
        }
    )

    it("uses OpenRouter native PDF parsing for Gemini models", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getUserCreditPlanInternal":
                        return "pro"
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { provider: "runtime-openrouter", modelType: "text" },
            modelId: "gemini-3.1-pro-preview",
            modelName: "Gemini 3.1 Pro",
            runtimeProvider: "openrouter",
            providerSource: "openrouter",
            abilities: ["reasoning", "vision", "function_calling", "native_pdf", "effort_control"],
            registry: {
                models: {
                    "gemini-3.1-pro-preview": {
                        abilities: [
                            "reasoning",
                            "vision",
                            "function_calling",
                            "native_pdf",
                            "effort_control"
                        ],
                        reasoningEfforts: ["minimal", "low", "medium", "high"]
                    }
                }
            }
        })
        const pdfMappedMessages = [
            {
                role: "user",
                messageId: "message-1",
                content: [
                    {
                        type: "text",
                        text: "Review this PDF"
                    },
                    {
                        type: "file",
                        mediaType: "application/pdf",
                        filename: "paper.pdf",
                        data: new URL("https://r2.example.com/attachments/user-1/paper.pdf")
                    }
                ]
            }
        ]
        dbMessagesToCoreMock
            .mockResolvedValueOnce(pdfMappedMessages)
            .mockResolvedValueOnce(pdfMappedMessages)
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "gemini-3.1-pro-preview",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [
                        { type: "text", text: "Review this PDF" },
                        {
                            type: "file",
                            data: "https://r2.example.com/attachments/user-1/paper.pdf",
                            filename: "paper.pdf",
                            mimeType: "application/pdf"
                        }
                    ]
                },
                enabledTools: [],
                reasoningEffort: "minimal"
            })
        )

        expect(response.status).toBe(200)
        await response.text()

        expect(streamTextMock).toHaveBeenCalledWith(
            expect.objectContaining({
                messages: expect.arrayContaining([
                    expect.objectContaining({
                        role: "user",
                        content: expect.arrayContaining([
                            expect.objectContaining({
                                type: "file",
                                mediaType: "application/pdf",
                                filename: "paper.pdf",
                                data: new URL("https://r2.example.com/attachments/user-1/paper.pdf")
                            })
                        ])
                    })
                ]),
                providerOptions: expect.objectContaining({
                    openrouter: expect.objectContaining({
                        plugins: [
                            {
                                id: "file-parser",
                                pdf: {
                                    engine: "native"
                                }
                            }
                        ]
                    })
                })
            })
        )
    })

    it("falls back to medium reasoning for Grok 4.3 outside OpenRouter", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementation(async (name: string) => {
            switch (name) {
                case "createThreadOrInsertMessages":
                    return {
                        threadId: "thread-1",
                        assistantMessageId: "assistant-1",
                        assistantMessageConvexId: 42
                    }
                case "appendStreamId":
                    return "stream-1"
                case "reserveCreditForMessage":
                    return {
                        allowed: true,
                        bypassed: false,
                        existing: false,
                        committed: false
                    }
                case "updateThreadStreamingState":
                case "finalizeStream":
                case "patchMessage":
                case "reserveToolCallBudget":
                case "finalizeToolCallBudget":
                case "releaseReservedCreditForMessage":
                    return null
                default:
                    throw new Error(`Unexpected mutation: ${name}`)
            }
        })
        ctx.runQuery.mockImplementation(
            withReadinessQueries(async (name: string) => {
                switch (name) {
                    case "getMessagesByThreadId":
                        return [{ _id: "db-message-1" }]
                    case "getUserSettingsInternal":
                        return {}
                    case "getUserCreditPlanInternal":
                        return "pro"
                    case "getThreadPersonaSnapshotInternal":
                        return null
                    default:
                        throw new Error(`Unexpected query: ${name}`)
                }
            })
        )

        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1", creditPlan: "pro" })
        getModelMock.mockResolvedValueOnce({
            model: { provider: "runtime-xai", modelType: "text" },
            modelId: "grok-4.3",
            modelName: "Grok 4.3",
            runtimeProvider: "xai",
            providerSource: "byok",
            abilities: ["reasoning", "vision", "function_calling", "effort_control"],
            registry: {
                models: {
                    "grok-4.3": {
                        abilities: ["reasoning", "vision", "function_calling", "effort_control"],
                        supportsDisablingReasoning: true
                    }
                }
            }
        })
        manualStreamTransformMock.mockImplementationOnce(() => new TransformStream())
        streamTextMock.mockReturnValueOnce({
            stream: createObjectStream([]),
            finishReason: Promise.resolve("stop")
        })

        const response = await chatPOSTHandler(
            ctx,
            createRequest({
                model: "grok-4.3",
                proposedNewAssistantId: "assistant-1",
                message: {
                    role: "user",
                    parts: [{ type: "text", text: "hello" }]
                },
                enabledTools: [],
                reasoningEffort: "high"
            })
        )

        expect(response.status).toBe(200)
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "finalizeStream",
            expect.objectContaining({
                metadata: expect.objectContaining({
                    reasoningEffort: "medium"
                })
            })
        )
    })
})
