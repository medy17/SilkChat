import { getCanonicalChatRouteTarget } from "@/lib/canonical-chat-route"
import { useChatStore } from "@/lib/chat-store"
import { suppressNextChatTransitionForPath } from "@/lib/chat-transition-override"
import { isNewChatPath } from "@/lib/last-chat-route"
import { useSkillDraftStore } from "@/lib/skill-draft-store"
import { useTemporaryChatStore } from "@/lib/temporary-chat"
import { useNavigate } from "@tanstack/react-router"
import type { UIMessage } from "ai"
import { useEffect, useRef } from "react"

interface UseChatDataProcessorProps {
    messages: UIMessage<{
        threadId?: string
        streamId?: string
    }>[]
    status: "submitted" | "streaming" | "ready" | "error" | string
    clientId?: string
    folderId?: string
    /** The thread in the current route, if any. */
    routeThreadId?: string
    /** Whether this chat is the page on screen. It stays mounted behind the Library. */
    isActive?: boolean
}

export function useChatDataProcessor({
    messages,
    status,
    clientId,
    folderId,
    routeThreadId,
    isActive = true
}: UseChatDataProcessorProps) {
    const {
        setThreadId,
        setShouldUpdateQuery,
        setAttachedStreamId,
        threadId,
        setPendingStream,
        shouldUpdateQuery,
        attachedStreamIds,
        pendingStreams,
        pendingStreamOwnerClientIds
    } = useChatStore()
    const navigate = useNavigate()
    // The last thread this page had in its route. Once the route drops it, that thread was left.
    const lastRouteThreadIdRef = useRef(routeThreadId)

    useEffect(() => {
        if (routeThreadId) lastRouteThreadIdRef.current = routeThreadId
        const latestMessage = messages[messages.length - 1]
        const latestAssistant = [...messages]
            .reverse()
            .find((message) => message.role === "assistant")

        const metadataThreadId = latestAssistant?.metadata?.threadId
        // Read live: opening a page without a thread resets the store earlier in this same
        // commit, and the rendered value would still name the thread being left.
        const effectiveThreadId = metadataThreadId ?? useChatStore.getState().threadId
        // Adopting a thread ID only applies to a page without one in its route (a new
        // chat) or one already on that thread. While switching threads, the store and
        // the previous thread's messages lag the route for a render; following them
        // would navigate back and loop between the two threads. The same goes for a thread
        // left for a new chat, whose messages can also outlast the route.
        const mayAdoptThread =
            effectiveThreadId !== undefined &&
            (routeThreadId === undefined
                ? effectiveThreadId !== lastRouteThreadIdRef.current
                : effectiveThreadId === routeThreadId)

        if (metadataThreadId && latestAssistant && mayAdoptThread) {
            useTemporaryChatStore.getState().claimThread(latestAssistant.id, metadataThreadId)
            useSkillDraftStore.getState().claimThread(latestAssistant.id)
            if (threadId !== metadataThreadId) {
                setThreadId(metadataThreadId)
            }
            if (!shouldUpdateQuery) {
                setShouldUpdateQuery(true)
            }
        }

        // Only a new chat still on screen needs its thread's URL. From anywhere else, such as the
        // Library or on the way to settings, navigating would pull the user back to the chat.
        if (
            effectiveThreadId &&
            mayAdoptThread &&
            routeThreadId === undefined &&
            isActive &&
            isNewChatPath(window.location.pathname)
        ) {
            const canonicalRouteTarget = getCanonicalChatRouteTarget({
                pathname: window.location.pathname,
                threadId: effectiveThreadId,
                folderId
            })

            if (status !== "submitted" && status !== "streaming" && canonicalRouteTarget) {
                suppressNextChatTransitionForPath(canonicalRouteTarget.pathname)
                void navigate({
                    to: canonicalRouteTarget.to,
                    params: canonicalRouteTarget.params,
                    replace: true
                })
            }
        }

        if (threadId && latestAssistant?.metadata) {
            const currentKnownStreams = attachedStreamIds[threadId] || []
            const newStreamsFound: string[] = []

            for (const message of messages) {
                if (message.role === "assistant" && message.metadata?.streamId) {
                    const streamId = message.metadata.streamId as string
                    if (
                        !currentKnownStreams.includes(streamId) &&
                        !newStreamsFound.includes(streamId)
                    ) {
                        newStreamsFound.push(streamId)
                    }
                }
            }

            if (newStreamsFound.length > 0) {
                newStreamsFound.forEach((streamId) => {
                    setAttachedStreamId(threadId, streamId)
                })
            }

            if (
                status === "streaming" &&
                latestMessage?.id === latestAssistant.id &&
                latestAssistant.metadata.streamId
            ) {
                const targetThreadId = latestAssistant.metadata.threadId ?? threadId
                if (targetThreadId) {
                    const currentStreams = attachedStreamIds[targetThreadId] || []
                    const latestStreamId = latestAssistant.metadata.streamId as string
                    if (!currentStreams.includes(latestStreamId)) {
                        const isLocalPendingOwner =
                            !clientId ||
                            !pendingStreamOwnerClientIds[targetThreadId] ||
                            pendingStreamOwnerClientIds[targetThreadId] === clientId

                        if (isLocalPendingOwner && pendingStreams[targetThreadId] !== false) {
                            setPendingStream(targetThreadId, false)
                        }
                    }
                }
            }
        }
    }, [
        messages,
        setThreadId,
        setShouldUpdateQuery,
        setAttachedStreamId,
        threadId,
        setPendingStream,
        shouldUpdateQuery,
        attachedStreamIds,
        pendingStreams,
        pendingStreamOwnerClientIds,
        status,
        navigate,
        clientId,
        folderId,
        routeThreadId,
        isActive
    ])
}
