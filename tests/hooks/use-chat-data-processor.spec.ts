// @vitest-environment jsdom

import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { useNavigateMock } = vi.hoisted(() => ({
    useNavigateMock: vi.fn()
}))

vi.mock("@tanstack/react-router", () => ({
    useNavigate: useNavigateMock
}))

import { useChatDataProcessor } from "@/hooks/use-chat-data-processor"
import { useThreadSync } from "@/hooks/use-thread-sync"
import { useChatStore } from "@/lib/chat-store"

type ProcessorMessages = Parameters<typeof useChatDataProcessor>[0]["messages"]

const resetChatStore = () => {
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
        pendingBranchRetry: undefined,
        pendingBranchHydration: undefined,
        pendingBranchGenerations: {}
    })
}

describe("useChatDataProcessor", () => {
    beforeEach(() => {
        resetChatStore()
        useNavigateMock.mockReset()
        vi.spyOn(console, "log").mockImplementation(() => {})
    })

    it("hydrates thread and stream metadata into the real chat store", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/thread/thread-1"
            }
        })

        renderHook(() =>
            useChatDataProcessor({
                status: "ready",
                messages: [
                    {
                        id: "assistant-1",
                        role: "assistant",
                        metadata: {
                            threadId: "thread-1",
                            streamId: "stream-1"
                        }
                    }
                ] as ProcessorMessages,
                folderId: undefined
            })
        )

        expect(useChatStore.getState().threadId).toBe("thread-1")
        expect(useChatStore.getState().shouldUpdateQuery).toBe(true)
        expect(useChatStore.getState().attachedStreamIds).toEqual({
            "thread-1": ["stream-1"]
        })
        expect(navigate).not.toHaveBeenCalled()
    })

    it("does not clear pending state owned by another client", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        useChatStore.getState().setPendingStream("thread-1", true, "client-owner")
        useChatStore.setState({ threadId: "thread-1" })

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/thread/thread-1"
            }
        })

        renderHook(() =>
            useChatDataProcessor({
                status: "ready",
                clientId: "client-observer",
                messages: [
                    {
                        id: "assistant-1",
                        role: "assistant",
                        metadata: {
                            threadId: "thread-1",
                            streamId: "stream-1"
                        }
                    }
                ] as ProcessorMessages,
                folderId: undefined
            })
        )

        expect(useChatStore.getState().pendingStreams["thread-1"]).toBe(true)
        expect(useChatStore.getState().pendingStreamOwnerClientIds["thread-1"]).toBe("client-owner")
    })

    it("canonicalizes a root new chat only after the initial response settles", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/"
            }
        })

        const { rerender } = renderHook(
            (status: string) =>
                useChatDataProcessor({
                    status,
                    messages: [
                        {
                            id: "assistant-1",
                            role: "assistant",
                            metadata: {
                                threadId: "thread-2"
                            }
                        }
                    ] as ProcessorMessages,
                    folderId: undefined
                }),
            {
                initialProps: "streaming"
            }
        )

        expect(navigate).not.toHaveBeenCalled()

        rerender("ready")

        expect(navigate).toHaveBeenCalledWith({
            to: "/thread/$threadId",
            params: { threadId: "thread-2" },
            replace: true
        })
    })

    it("does not navigate back while switching threads and the store still holds the old one", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        useChatStore.setState({ threadId: "thread-a" })

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/thread/thread-b"
            }
        })

        renderHook(() =>
            useChatDataProcessor({
                status: "ready",
                routeThreadId: "thread-b",
                messages: [
                    { id: "assistant-a", role: "assistant", metadata: {} }
                ] as ProcessorMessages,
                folderId: undefined
            })
        )

        expect(navigate).not.toHaveBeenCalled()
        expect(useChatStore.getState().threadId).toBe("thread-a")
    })

    // The page runs both hooks: the sync resets the store in the same commit the processor
    // still sees the thread being left.
    const renderChatPage = (initialProps: {
        routeThreadId: string | undefined
        messages?: ProcessorMessages
        status?: string
        isActive?: boolean
    }) =>
        renderHook(
            ({
                routeThreadId,
                messages = [],
                status = "ready",
                isActive = true
            }: typeof initialProps) => {
                useThreadSync({ routeThreadId })
                useChatDataProcessor({ routeThreadId, messages, status, isActive })
            },
            { initialProps }
        )

    it("stays on the new chat page when leaving a thread for it", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        const location = { pathname: "/thread/thread-a" }
        Object.defineProperty(window, "location", { configurable: true, value: location })

        const { rerender } = renderChatPage({ routeThreadId: "thread-a" })
        location.pathname = "/"
        rerender({ routeThreadId: undefined })

        expect(navigate).not.toHaveBeenCalled()
        expect(useChatStore.getState().threadId).toBeUndefined()
    })

    it("does not follow the reply of a thread that was left mid-stream", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        const location = { pathname: "/thread/thread-a" }
        Object.defineProperty(window, "location", { configurable: true, value: location })
        const replyFrom = (threadId: string) =>
            [
                { id: `assistant-${threadId}`, role: "assistant", metadata: { threadId } }
            ] as ProcessorMessages

        const leftReply = replyFrom("thread-a")
        const { rerender } = renderChatPage({
            routeThreadId: "thread-a",
            messages: leftReply,
            status: "streaming"
        })
        location.pathname = "/"
        rerender({ routeThreadId: undefined, messages: leftReply, status: "streaming" })
        rerender({ routeThreadId: undefined, messages: leftReply })

        expect(navigate).not.toHaveBeenCalled()
        expect(useChatStore.getState().threadId).toBeUndefined()

        rerender({ routeThreadId: undefined, messages: replyFrom("thread-b") })
        expect(navigate).toHaveBeenCalledWith({
            to: "/thread/$threadId",
            params: { threadId: "thread-b" },
            replace: true
        })
    })

    it("does not pull the user out of the library when a thread's reply finishes", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        const location = { pathname: "/thread/thread-a" }
        Object.defineProperty(window, "location", { configurable: true, value: location })

        const { rerender } = renderChatPage({ routeThreadId: "thread-a", status: "streaming" })
        location.pathname = "/library"
        rerender({ routeThreadId: "thread-a", status: "ready", isActive: false })

        expect(navigate).not.toHaveBeenCalled()
    })

    it("gives a new chat its URL on return when its first reply finished in the library", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        const location = { pathname: "/" }
        Object.defineProperty(window, "location", { configurable: true, value: location })
        const messages = [
            { id: "assistant-1", role: "assistant", metadata: { threadId: "thread-a" } }
        ] as ProcessorMessages

        const { rerender } = renderChatPage({
            routeThreadId: undefined,
            messages,
            status: "streaming"
        })
        location.pathname = "/library"
        rerender({ routeThreadId: undefined, messages, isActive: false })
        expect(navigate).not.toHaveBeenCalled()

        location.pathname = "/"
        rerender({ routeThreadId: undefined, messages })
        expect(navigate).toHaveBeenCalledWith({
            to: "/thread/$threadId",
            params: { threadId: "thread-a" },
            replace: true
        })
    })

    it("stays on a page opened without a thread while the store still holds the last one", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        useChatStore.setState({ threadId: "thread-a" })
        Object.defineProperty(window, "location", {
            configurable: true,
            value: { pathname: "/" }
        })

        renderChatPage({ routeThreadId: undefined })

        expect(navigate).not.toHaveBeenCalled()
        expect(useChatStore.getState().threadId).toBeUndefined()
    })

    it("canonicalizes a new chat from the store once its saved reply has no thread metadata", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)
        useChatStore.setState({ threadId: "thread-3" })

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/"
            }
        })

        renderHook(() =>
            useChatDataProcessor({
                status: "ready",
                messages: [
                    { id: "assistant-1", role: "assistant", metadata: {} }
                ] as ProcessorMessages,
                folderId: undefined
            })
        )

        expect(navigate).toHaveBeenCalledWith({
            to: "/thread/$threadId",
            params: { threadId: "thread-3" },
            replace: true
        })
    })

    it("canonicalizes a folder new chat to the folder thread route after settling", () => {
        const navigate = vi.fn()
        useNavigateMock.mockReturnValue(navigate)

        Object.defineProperty(window, "location", {
            configurable: true,
            value: {
                pathname: "/folder/folder-1"
            }
        })

        const { rerender } = renderHook(
            (status: string) =>
                useChatDataProcessor({
                    status,
                    messages: [
                        {
                            id: "assistant-1",
                            role: "assistant",
                            metadata: {
                                threadId: "thread-2"
                            }
                        }
                    ] as ProcessorMessages,
                    folderId: "folder-1"
                }),
            {
                initialProps: "streaming"
            }
        )

        expect(navigate).not.toHaveBeenCalled()

        rerender("ready")

        expect(navigate).toHaveBeenCalledWith({
            to: "/folder/$folderId/thread/$threadId",
            params: { folderId: "folder-1", threadId: "thread-2" },
            replace: true
        })
    })
})
