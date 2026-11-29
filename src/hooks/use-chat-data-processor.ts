import { getCanonicalChatRouteTarget } from "@/lib/canonical-chat-route"
import { useChatStore } from "@/lib/chat-store"
import { suppressNextChatTransitionForPath } from "@/lib/chat-transition-override"
import { useSkillDraftStore } from "@/lib/skill-draft-store"
import { useTemporaryChatStore } from "@/lib/temporary-chat"
import { useNavigate } from "@tanstack/react-router"
import type { UIMessage } from "ai"
import { useEffect } from "react"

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
}

export function useChatDataProcessor({
    messages,
    status,
    clientId,
    folderId,
    routeThreadId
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

    useEffect(() => {
        const latestMessage = messages[messages.length - 1]
        const latestAssistant = [...messages]
            .reverse()
            .find((message) => message.role === "assistant")

        const metadataThreadId = latestAssistant?.metadata?.threadId
        const effectiveThreadId = metadataThreadId ?? threadId
        // Adopting a thread ID only applies to a page without one in its route (a new
        // chat) or one already on that thread. While switching threads, the store and
        // the previous thread's messages lag the route for a render; following them
        // would navigate back and loop between the two threads.
        const mayAdoptThread =
            effectiveThreadId !== undefined &&
            (routeThreadId === undefined || routeThreadId === effectiveThreadId)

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

        if (effectiveThreadId && mayAdoptThread) {
            const canonicalRouteTarget =
                typeof window === "undefined"
                    ? null
                    : getCanonicalChatRouteTarget({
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
        routeThreadId
    ])
}
