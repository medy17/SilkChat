// @vitest-environment jsdom

import { observeChatSubmission } from "@/lib/chat-submission"
import { useChatStore } from "@/lib/chat-store"
import { createInlineDocumentDataUrl } from "@/lib/document-context"
import { useModelStore } from "@/lib/model-store"
import { useSkillDraftStore } from "@/lib/skill-draft-store"
import { useTemporaryChatStore } from "@/lib/temporary-chat"
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const {
    browserEnvMock,
    nanoidMock,
    requestStopMutationMock,
    resolveJwtTokenMock,
    useConvexAuthMock,
    useConvexQueryMock,
    useLiveQueryMock,
    useMutationMock,
    useTokenMock
} = vi.hoisted(() => ({
    browserEnvMock: vi.fn(),
    nanoidMock: vi.fn(),
    requestStopMutationMock: vi.fn(),
    resolveJwtTokenMock: vi.fn(),
    useConvexAuthMock: vi.fn(),
    useConvexQueryMock: vi.fn(),
    useLiveQueryMock: vi.fn(),
    useMutationMock: vi.fn(),
    useTokenMock: vi.fn()
}))

vi.mock("@/convex/_generated/api", () => ({
    api: {
        streams: {
            getStreamDeltas: "getStreamDeltas",
            requestStop: "requestStop"
        },
        threads: {
            getThread: "getThread",
            getThreadMessages: "getThreadMessages",
            getSharedThread: "getSharedThread"
        }
    }
}))

vi.mock("@/hooks/auth-hooks", () => ({
    useToken: useTokenMock
}))

vi.mock("@/lib/auth-token", () => ({
    resolveJwtToken: resolveJwtTokenMock
}))

vi.mock("@/lib/browser-env", () => ({
    browserEnv: browserEnvMock,
    optionalBrowserEnv: vi.fn(() => undefined)
}))

vi.mock("@/lib/user-country", () => ({
    getUserCountry: () => "MY"
}))

vi.mock("convex-helpers/react/cache", () => ({
    useQuery: useConvexQueryMock
}))

vi.mock("convex/react", () => ({
    useConvexAuth: useConvexAuthMock,
    useQuery: useLiveQueryMock,
    useMutation: useMutationMock
}))

vi.mock("nanoid", () => ({
    nanoid: nanoidMock
}))

import { useChatIntegration } from "@/hooks/use-chat-integration"

const resetStores = () => {
    useChatStore.setState({
        threadId: undefined,
        rerenderTrigger: "rerender-1",
        lastProcessedDataIndex: -1,
        shouldUpdateQuery: false,
        skipNextDataCheck: true,
        attachedStreamIds: {},
        pendingStreams: {},
        pendingStreamOwnerClientIds: {},
        manuallyStoppedThreads: {},
        targetFromMessageId: undefined,
        targetMode: "normal",
        selectedPersona: { source: "default" },
        pendingPersonaOpening: undefined,
        lastLocalMutationAt: 0,
        pendingBranchRetry: undefined,
        pendingBranchHydration: undefined,
        pendingBranchGenerations: {}
    })
    useModelStore.setState({
        selectedModel: "gpt-5.4",
        reasoningEffort: "medium",
        enabledTools: [],
        autoSelectTools: true,
        conversationTools: {},
        toolRevision: 0,
        toolDraftGeneration: 0
    })
    useTemporaryChatStore.setState({
        draftEnabled: false,
        pendingMessageId: undefined
    })
    useSkillDraftStore.setState({
        picked: null,
        pendingMessageId: undefined
    })
}

const makeBackendMessage = (
    messageId: string,
    role: "user" | "assistant",
    text: string,
    metadata: Record<string, unknown> = {}
) => ({
    threadId: "thread-1",
    messageId,
    role,
    parts: text ? [{ type: "text" as const, text }] : [],
    metadata,
    createdAt: 1,
    updatedAt: 1
})

describe("useChatIntegration (Convex streamDeltas)", () => {
    let fetchMock: ReturnType<typeof vi.fn>
    let idCounter = 0

    beforeEach(() => {
        resetStores()
        idCounter = 0
        nanoidMock.mockImplementation(() => `id-${++idCounter}`)
        browserEnvMock.mockImplementation((key: string) =>
            key === "VITE_CONVEX_API_URL" ? "https://api.silkchat.test" : ""
        )
        useTokenMock.mockReturnValue({ token: "jwt-token" })
        resolveJwtTokenMock.mockResolvedValue("jwt-token")
        useConvexAuthMock.mockReturnValue({ isLoading: false, isAuthenticated: true })
        requestStopMutationMock.mockReset().mockResolvedValue({ stopped: true })
        useMutationMock.mockReturnValue(requestStopMutationMock)
        useConvexQueryMock.mockReturnValue(undefined)
        useLiveQueryMock.mockReturnValue(undefined)
        fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("keeps two tabs / refreshed tabs monotonically synced via streamDeltas without clobbering", () => {
        let threadState: Record<string, unknown> = {
            _id: "thread-1",
            isLive: true,
            currentStreamId: "stream-1",
            lastStreamId: "stream-1"
        }
        let messagesState = [
            makeBackendMessage("u1", "user", "Explain Convex"),
            makeBackendMessage("a1", "assistant", "")
        ]
        let deltasState: Record<string, unknown> | null = {
            streamId: "stream-1",
            assistantMessageId: "a1",
            deltas: [
                {
                    seq: 0,
                    chunks: JSON.stringify([
                        { type: "start", messageId: "a1", messageMetadata: { modelId: "gpt-5.4" } },
                        { type: "text-start", id: "t1" },
                        { type: "text-delta", id: "t1", delta: "First half " }
                    ])
                }
            ]
        }

        useConvexQueryMock.mockImplementation((query: string) =>
            query === "getThread" ? threadState : undefined
        )
        useLiveQueryMock.mockImplementation((query: string, args: unknown) => {
            if (args === "skip") return undefined
            if (query === "getThreadMessages") return messagesState
            if (query === "getStreamDeltas") return deltasState
            return undefined
        })

        // Simulate a backgrounded/hidden tab so smooth reveal snaps immediately in jsdom.
        Object.defineProperty(document, "hidden", { configurable: true, value: true })

        const { result, rerender } = renderHook(() => useChatIntegration({ threadId: "thread-1" }))

        expect(result.current.status).toBe("streaming")
        expect(result.current.composerStatus).toBe("streaming")
        expect(result.current.messages).toHaveLength(2)
        expect(result.current.messages[1]?.parts).toEqual([
            { type: "text", text: "First half ", state: "streaming" }
        ])

        // Second delta batch lands — appends smoothly.
        deltasState = {
            ...deltasState,
            deltas: [
                ...(deltasState.deltas as unknown[]),
                {
                    seq: 1,
                    chunks: JSON.stringify([
                        { type: "text-delta", id: "t1", delta: "and second half." },
                        { type: "text-end", id: "t1" }
                    ])
                }
            ]
        }
        rerender()

        expect(result.current.messages[1]?.parts).toEqual([
            { type: "text", text: "First half and second half.", state: "done" }
        ])

        // Atomic finalization in Convex: thread.isLive -> false + finalized messages arrive together.
        threadState = {
            _id: "thread-1",
            isLive: false,
            currentStreamId: undefined,
            lastStreamId: "stream-1"
        }
        messagesState = [
            makeBackendMessage("u1", "user", "Explain Convex"),
            makeBackendMessage("a1", "assistant", "First half and second half.", {
                modelId: "gpt-5.4",
                totalTokens: 25
            })
        ]
        deltasState = null
        rerender()

        expect(result.current.status).toBe("ready")
        expect(result.current.messages[1]?.parts).toEqual([
            { type: "text", text: "First half and second half." }
        ])
        expect(result.current.messages[1]?.metadata).toMatchObject({ totalTokens: 25 })
    })

    it("submits JSON POST /chat, adopts new thread + autoSelectedTools, and settles submission", async () => {
        const inlineDoc = createInlineDocumentDataUrl(
            '<file name="notes.md" converted-by="anydoc-wasm">Doc body</file>'
        )
        fetchMock.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    threadId: "thread-new",
                    streamId: "stream-new",
                    userMessageId: "u1",
                    assistantMessageId: "id-2",
                    createdThread: true,
                    autoSelectedTools: ["web_search"]
                }),
                {
                    status: 200,
                    headers: {
                        "content-type": "application/json",
                        "X-Silkchat-Accepted-Thread": "thread-new"
                    }
                }
            )
        )

        const { result } = renderHook(() => useChatIntegration({ threadId: undefined }))

        let submissionResult: unknown
        await act(async () => {
            submissionResult = await observeChatSubmission("sub-1", () =>
                result.current.sendMessage(
                    {
                        id: "u1",
                        role: "user",
                        parts: [
                            {
                                type: "file",
                                url: inlineDoc,
                                filename: "notes.md",
                                mediaType: "text/markdown"
                            },
                            { type: "text", text: "Summarize this" }
                        ]
                    },
                    { body: { submissionId: "sub-1" } }
                )
            )
        })

        expect(submissionResult).toEqual({ accepted: true, threadId: "thread-new" })
        expect(useChatStore.getState().threadId).toBe("thread-new")
        expect(useModelStore.getState().conversationTools["thread-new"]).toEqual(["web_search"])

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        const sentBody = JSON.parse(String(init.body))
        expect(sentBody.message.parts).toEqual([
            { type: "text", text: expect.stringContaining("Doc body") },
            { type: "text", text: "Summarize this" }
        ])
        expect(sentBody.userCountry).toBe("MY")
    })

    it("surfaces HTTP rejection errors and settles submission as rejected", async () => {
        const errorBody = JSON.stringify({
            code: "rate_limit:chat",
            message: "Included usage limit reached"
        })
        fetchMock.mockResolvedValueOnce(new Response(errorBody, { status: 429 }))

        const { result } = renderHook(() => useChatIntegration({ threadId: "thread-1" }))

        let submissionResult: unknown
        await act(async () => {
            submissionResult = await observeChatSubmission("sub-err", () =>
                result.current.sendMessage(
                    { id: "u1", role: "user", parts: [{ type: "text", text: "Hello" }] },
                    { body: { submissionId: "sub-err" } }
                )
            )
        })

        expect(submissionResult).toEqual({ accepted: false })
        expect(result.current.status).toBe("error")
        expect(result.current.error?.message).toBe(errorBody)
    })

    it("stops an active stream via Convex requestStop mutation and flips status to ready immediately", () => {
        useConvexQueryMock.mockImplementation((query: string) =>
            query === "getThread"
                ? { _id: "thread-1", isLive: true, currentStreamId: "stream-1" }
                : undefined
        )
        useLiveQueryMock.mockImplementation((query: string, args: unknown) => {
            if (args === "skip") return undefined
            if (query === "getThreadMessages") {
                return [
                    makeBackendMessage("u1", "user", "Hi"),
                    makeBackendMessage("a1", "assistant", "")
                ]
            }
            if (query === "getStreamDeltas") {
                return {
                    streamId: "stream-1",
                    assistantMessageId: "a1",
                    deltas: [
                        {
                            seq: 0,
                            chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: "Hi!" }])
                        }
                    ]
                }
            }
            return undefined
        })

        const { result } = renderHook(() => useChatIntegration({ threadId: "thread-1" }))
        expect(result.current.status).toBe("streaming")

        act(() => {
            result.current.stop()
            // Deduplicated even if stopRemoteStream is also invoked by useChatActions.
            result.current.stopRemoteStream()
        })

        expect(requestStopMutationMock).toHaveBeenCalledTimes(1)
        expect(requestStopMutationMock).toHaveBeenCalledWith({ threadId: "thread-1" })
        expect(result.current.status).toBe("ready")
    })

    it("renders shared thread snapshots read-only without subscribing to live deltas", () => {
        useConvexQueryMock.mockImplementation((query: string) =>
            query === "getSharedThread"
                ? {
                      _id: "shared-1",
                      title: "Shared",
                      messages: [makeBackendMessage("u1", "user", "Shared question")]
                  }
                : undefined
        )

        const { result } = renderHook(() =>
            useChatIntegration({
                threadId: undefined,
                sharedThreadId: "shared-1",
                isShared: true
            })
        )

        expect(result.current.status).toBe("ready")
        expect(result.current.messages).toHaveLength(1)
        expect(result.current.messages[0]?.parts).toEqual([
            { type: "text", text: "Shared question" }
        ])
        expect(useLiveQueryMock).toHaveBeenCalledWith("getStreamDeltas", "skip")
    })

    it("honors Stop pressed before POST /chat returns streamId", async () => {
        let resolveFetch!: (response: Response) => void
        fetchMock.mockReturnValueOnce(
            new Promise<Response>((resolve) => {
                resolveFetch = resolve
            })
        )

        const { result } = renderHook(() => useChatIntegration({ threadId: "thread-1" }))

        let sendPromise!: Promise<void>
        act(() => {
            sendPromise = result.current.sendMessage({
                id: "u1",
                role: "user",
                parts: [{ type: "text", text: "Cancel me quickly" }]
            })
        })

        // User hits Stop while POST /chat is still in flight.
        act(() => {
            result.current.stop()
        })

        expect(requestStopMutationMock).not.toHaveBeenCalled()

        await act(async () => {
            resolveFetch(
                new Response(
                    JSON.stringify({
                        threadId: "thread-1",
                        streamId: "stream-early-stop",
                        assistantMessageId: "a1"
                    }),
                    {
                        status: 200,
                        headers: {
                            "content-type": "application/json",
                            "X-Silkchat-Accepted-Thread": "thread-1"
                        }
                    }
                )
            )
            await sendPromise
        })

        expect(requestStopMutationMock).toHaveBeenCalledTimes(1)
        expect(requestStopMutationMock).toHaveBeenCalledWith({ threadId: "thread-1" })
        expect(result.current.status).toBe("ready")
    })

    it("does not flicker stopped state when streamDeltas briefly returns undefined on cursor advance", () => {
        const threadState = {
            _id: "thread-1",
            isLive: true,
            currentStreamId: "stream-1"
        }
        const messagesState = [
            makeBackendMessage("u1", "user", "Hi"),
            makeBackendMessage("a1", "assistant", "")
        ]
        let deltasState: Record<string, unknown> | undefined = {
            streamId: "stream-1",
            assistantMessageId: "a1",
            stopRequestedAt: 12345,
            deltas: [
                {
                    seq: 0,
                    chunks: JSON.stringify([
                        { type: "text-delta", id: "t1", delta: "Stopped text" }
                    ])
                }
            ]
        }

        useConvexQueryMock.mockImplementation((query: string) =>
            query === "getThread" ? threadState : undefined
        )
        useLiveQueryMock.mockImplementation((query: string, args: unknown) => {
            if (args === "skip") return undefined
            if (query === "getThreadMessages") return messagesState
            if (query === "getStreamDeltas") return deltasState
            return undefined
        })

        const { result, rerender } = renderHook(() => useChatIntegration({ threadId: "thread-1" }))
        expect(result.current.status).toBe("ready")

        // Simulate cursor advance causing useLiveQuery to briefly return undefined.
        deltasState = undefined
        rerender()

        expect(result.current.status).toBe("ready")
    })
})
