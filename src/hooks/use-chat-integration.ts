import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { backendToUiMessages } from "@/convex/lib/backend_to_ui_messages"
import type { SharedThread, Thread } from "@/convex/schema"
import { useToken } from "@/hooks/auth-hooks"
import { useStreamDeltas } from "@/hooks/use-stream-deltas"
import type { GenerationConfig } from "@/lib/assistant-config"
import { resolveJwtToken } from "@/lib/auth-token"
import { browserEnv } from "@/lib/browser-env"
import { type ChatMessage, useChatStore } from "@/lib/chat-store"
import { CHAT_ACCEPTED_HEADER, settleChatSubmission } from "@/lib/chat-submission"
import { getActiveDevContextOverride } from "@/lib/dev-overrides"
import { decodeInlineDocumentDataUrl } from "@/lib/document-context"
import { type ReasoningEffort, useModelStore } from "@/lib/model-store"
import { resolvePublicFileUrl } from "@/lib/r2-public-url"
import { useSkillDraftStore } from "@/lib/skill-draft-store"
import { useTemporaryChatStore } from "@/lib/temporary-chat"
import { ABILITIES, type AbilityId } from "@/lib/tool-abilities"
import { getUserCountry } from "@/lib/user-country"
import type { ChatStatus, UIMessage } from "ai"
import { useQuery as useConvexQuery } from "convex-helpers/react/cache"
import { useConvexAuth, useQuery as useLiveQuery, useMutation } from "convex/react"
import type { Infer } from "convex/values"
import { nanoid } from "nanoid"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

type BackendMessagePart =
    | { type: "text"; text: string }
    | { type: "file"; data: string; filename?: string; mimeType?: string }

type SendableUserMessage = {
    id: string
    role: "user"
    parts: ChatMessage["parts"]
}

type TurnRequestBodyOverrides = Record<string, unknown> & {
    submissionId?: string
    targetMode?: "normal" | "edit" | "retry"
    targetFromMessageId?: string
    modelIdOverride?: string
    reasoningEffortOverride?: ReasoningEffort
    generationConfigOverride?: GenerationConfig
    toolCallLimitFloorOverride?: number
}

type ChatPostSuccessResponse = {
    threadId: string
    streamId?: string
    userMessageId?: string
    assistantMessageId?: string
    createdThread?: boolean
    autoSelectedTools?: AbilityId[]
    contextLimit?: boolean
}

type AcceptedStream = {
    threadId: string
    streamId: string
    assistantMessageId?: string
}

type LocalOverride = {
    threadId: string | undefined
    messages: ChatMessage[]
    /** Keeps the optimistic snapshot until Convex pushes a new messages snapshot after commit. */
    waitForBackendChangeFrom?: unknown
}

const normalizeAttachmentData = (url: string) => {
    if (url.startsWith("data:")) return url
    return resolvePublicFileUrl(url)
}

const normalizeUserMessageParts = (
    parts: UIMessage["parts"] | undefined
): BackendMessagePart[] | undefined => {
    if (!parts) return undefined

    return parts.reduce<BackendMessagePart[]>((normalizedParts, part) => {
        if (part.type === "text") {
            normalizedParts.push({ type: "text", text: part.text })
            return normalizedParts
        }

        if (part.type === "file") {
            const inlineDocument = decodeInlineDocumentDataUrl(part.url)
            if (inlineDocument) {
                normalizedParts.push({ type: "text", text: inlineDocument })
                return normalizedParts
            }

            normalizedParts.push({
                type: "file",
                data: normalizeAttachmentData(part.url),
                filename: part.filename,
                mimeType: part.mediaType
            })
        }

        return normalizedParts
    }, [])
}

const mergeLiveAssistantMessage = (
    baseMessages: ChatMessage[],
    liveMessage: ChatMessage | null,
    expectedAssistantId: string | undefined
): ChatMessage[] => {
    if (!liveMessage) return baseMessages
    const targetId = liveMessage.id || expectedAssistantId
    if (!targetId) return baseMessages

    const existingIndex = baseMessages.findIndex(
        (message) => message.role === "assistant" && message.id === targetId
    )
    if (existingIndex !== -1) {
        const existing = baseMessages[existingIndex]
        const next = [...baseMessages]
        next[existingIndex] = {
            ...existing,
            parts: liveMessage.parts,
            metadata: {
                ...existing.metadata,
                ...liveMessage.metadata
            }
        }
        return next
    }

    return [...baseMessages, { ...liveMessage, id: targetId }]
}

export function useChatIntegration<IsShared extends boolean>({
    threadId,
    sharedThreadId,
    isShared,
    isActive = true,
    folderId
}: {
    threadId: string | undefined
    sharedThreadId?: string
    isShared?: IsShared
    isActive?: boolean
    folderId?: Id<"projects">
}) {
    const auth = useConvexAuth()
    const { token } = useToken()
    const clientIdRef = useRef<string | undefined>(undefined)
    if (!clientIdRef.current) {
        clientIdRef.current = nanoid()
    }
    const clientId = clientIdRef.current

    const requestStopMutation = useMutation(api.streams.requestStop)
    const pendingBranchHydration = useChatStore((state) => state.pendingBranchHydration)
    const { setThreadId, setShouldUpdateQuery, setPendingStream } = useChatStore()

    const seededNextId = useRef<string | null>(null)
    const previousThreadIdRef = useRef<string | undefined>(threadId)
    const openingToolRequestsRef = useRef(
        new Map<string, { revision: number; generation: number }>()
    )
    const appliedAutoToolsStreamRef = useRef<string | null>(null)
    const activeTurnSubmissionRef = useRef<{ createdThreadId?: string } | null>(null)
    const submittingRef = useRef(false)
    const stopRequestedWhileSubmittingRef = useRef(false)

    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<Error | undefined>(undefined)
    const [acceptedStream, setAcceptedStream] = useState<AcceptedStream | null>(null)
    const [stoppedStreamId, setStoppedStreamId] = useState<string | null>(null)
    const stoppedStreamIdRef = useRef<string | null>(null)
    const [localOverride, setLocalOverride] = useState<LocalOverride | null>(null)

    // History subscription stays live across every tab because `messages` is never
    // patched mid-stream — it only updates on turn admission and finalization.
    const threadMessages = useLiveQuery(
        api.threads.getThreadMessages,
        !isShared && threadId && !auth.isLoading ? { threadId: threadId as Id<"threads"> } : "skip"
    )

    const sharedThread = useConvexQuery(
        api.threads.getSharedThread,
        isShared && sharedThreadId
            ? { sharedThreadId: sharedThreadId as Id<"sharedThreads"> }
            : "skip"
    )

    const thread = useConvexQuery(
        api.threads.getThread,
        !isShared && threadId && !auth.isLoading ? { threadId: threadId as Id<"threads"> } : "skip"
    )

    const threadMessagesRef = useRef(threadMessages)
    threadMessagesRef.current = threadMessages

    const latestContextRef = useRef({ folderId, threadId, token })
    latestContextRef.current = { folderId, threadId, token }

    // Clear per-thread local state when navigating to a different thread
    // (but preserve continuity when a root new chat adopts its newly created threadId).
    useEffect(() => {
        const previousThreadId = previousThreadIdRef.current
        previousThreadIdRef.current = threadId
        const adoptedOwnNewThread =
            previousThreadId === undefined &&
            threadId !== undefined &&
            activeTurnSubmissionRef.current?.createdThreadId === threadId

        if (adoptedOwnNewThread) return

        setLocalOverride(null)
        setAcceptedStream(null)
        setStoppedStreamId(null)
        stoppedStreamIdRef.current = null
        setError(undefined)
        setSubmitting(false)
        submittingRef.current = false
        stopRequestedWhileSubmittingRef.current = false
        activeTurnSubmissionRef.current = null
    }, [threadId])

    // Sync saved opening tools into the model store when opening a thread.
    useLayoutEffect(() => {
        if (isShared || !isActive) return
        const savedTools =
            thread && "openingToolSelection" in thread
                ? thread.openingToolSelection?.status !== "pending"
                    ? thread.openingToolSelection?.enabledTools
                    : undefined
                : undefined
        useModelStore.getState().activateToolThread(threadId ?? null, savedTools)
    }, [threadId, thread, isShared, isActive])

    const serverLiveStreamId =
        !isShared &&
        thread &&
        "isLive" in thread &&
        thread.isLive === true &&
        thread.currentStreamId
            ? thread.currentStreamId
            : undefined

    // Once Convex has confirmed our accepted stream (or moved past it), let the
    // server `thread.isLive` state be the sole driver for active streaming.
    useEffect(() => {
        if (!acceptedStream) return
        if (threadId && acceptedStream.threadId !== threadId) {
            setAcceptedStream(null)
            return
        }
        if (
            thread &&
            "lastStreamId" in thread &&
            thread.lastStreamId === acceptedStream.streamId &&
            thread.isLive === false
        ) {
            setAcceptedStream(null)
        }
    }, [acceptedStream, thread, threadId])

    const activeStreamThreadId =
        serverLiveStreamId && threadId
            ? threadId
            : acceptedStream && (!threadId || acceptedStream.threadId === threadId)
              ? acceptedStream.threadId
              : undefined

    const activeStreamId =
        serverLiveStreamId ??
        (acceptedStream && (!threadId || acceptedStream.threadId === threadId)
            ? acceptedStream.streamId
            : undefined)

    const liveStream = useStreamDeltas({
        threadId: activeStreamThreadId,
        streamId: activeStreamId,
        enabled: !isShared && Boolean(activeStreamId)
    })

    // Sync auto-selected tools received over streamDeltas (for secondary tabs/devices).
    useEffect(() => {
        const autoTools = liveStream.autoSelectedTools
        if (!autoTools || !activeStreamId) return
        if (appliedAutoToolsStreamRef.current === activeStreamId) return
        appliedAutoToolsStreamRef.current = activeStreamId
        const snapshot = autoTools.requestId
            ? openingToolRequestsRef.current.get(autoTools.requestId)
            : undefined
        useModelStore
            .getState()
            .restoreConversationTools(
                autoTools.threadId,
                autoTools.enabledTools,
                snapshot?.revision,
                snapshot?.generation
            )
        if (autoTools.requestId) {
            openingToolRequestsRef.current.delete(autoTools.requestId)
        }
    }, [activeStreamId, liveStream.autoSelectedTools])

    // Release the local optimistic override once Convex has pushed fresh backend messages.
    useEffect(() => {
        if (!localOverride) return
        if (!threadId || !threadMessages || "error" in threadMessages) return
        if (
            localOverride.waitForBackendChangeFrom !== undefined &&
            threadMessages === localOverride.waitForBackendChangeFrom
        ) {
            return
        }
        if (submitting) return
        setLocalOverride(null)
    }, [localOverride, submitting, threadId, threadMessages])

    const backendMessages = useMemo<ChatMessage[]>(() => {
        if (isShared) {
            if (!sharedThread?.messages) return []
            return backendToUiMessages(sharedThread.messages)
        }

        if (!threadMessages || "error" in threadMessages) return []
        return backendToUiMessages(threadMessages)
    }, [isShared, sharedThread, threadMessages])

    const messages = useMemo<ChatMessage[]>(() => {
        if (isShared) return backendMessages

        let base: ChatMessage[]
        if (
            threadId &&
            pendingBranchHydration?.threadId === threadId &&
            pendingBranchHydration.messages.length > 0 &&
            backendMessages.length === 0
        ) {
            base = pendingBranchHydration.messages as ChatMessage[]
        } else if (localOverride) {
            base = localOverride.messages
        } else {
            base = backendMessages
        }

        if (activeStreamId && liveStream.liveMessage) {
            const expectedAssistantId =
                liveStream.assistantMessageId ??
                (acceptedStream?.streamId === activeStreamId
                    ? acceptedStream.assistantMessageId
                    : undefined)
            return mergeLiveAssistantMessage(base, liveStream.liveMessage, expectedAssistantId)
        }

        return base
    }, [
        isShared,
        backendMessages,
        threadId,
        pendingBranchHydration,
        localOverride,
        activeStreamId,
        liveStream.liveMessage,
        liveStream.assistantMessageId,
        acceptedStream
    ])

    const latestMessagesRef = useRef<ChatMessage[]>(messages)
    latestMessagesRef.current = messages

    const setMessages = useCallback(
        (next: ChatMessage[] | ((current: ChatMessage[]) => ChatMessage[])) => {
            const resolved = typeof next === "function" ? next(latestMessagesRef.current) : next
            latestMessagesRef.current = resolved
            setLocalOverride({
                threadId: latestContextRef.current.threadId,
                messages: resolved,
                waitForBackendChangeFrom: threadMessagesRef.current
            })
        },
        []
    )

    const isLocallyStopped = Boolean(activeStreamId && stoppedStreamId === activeStreamId)
    const isStreamActivelyLive =
        !isShared &&
        Boolean(activeStreamId) &&
        !liveStream.isStopped &&
        !liveStream.isFinished &&
        !isLocallyStopped

    const status: ChatStatus = submitting
        ? "submitted"
        : isStreamActivelyLive
          ? liveStream.hasDeltas
              ? "streaming"
              : "submitted"
          : error
            ? "error"
            : "ready"

    const composerStatus: ChatStatus = status

    const submitTurn = useCallback(
        async ({
            userMessage,
            bodyOverrides
        }: {
            userMessage: Pick<ChatMessage, "id" | "role" | "parts">
            bodyOverrides?: TurnRequestBodyOverrides
        }) => {
            const currentContext = latestContextRef.current
            const submissionId = bodyOverrides?.submissionId
            const { selectedModel, enabledTools, autoSelectTools, reasoningEffort } =
                useModelStore.getState()
            const { selectedPersona, pendingPersonaOpening } = useChatStore.getState()

            setError(undefined)
            setSubmitting(true)
            submittingRef.current = true
            stopRequestedWhileSubmittingRef.current = false

            const proposedNewAssistantId = nanoid()
            seededNextId.current = proposedNewAssistantId

            const isTemporaryRequest =
                !currentContext.threadId &&
                !currentContext.folderId &&
                useTemporaryChatStore.getState().draftEnabled

            if (isTemporaryRequest) {
                useTemporaryChatStore.getState().beginRequest(proposedNewAssistantId)
            }
            if (!currentContext.threadId) {
                useSkillDraftStore.getState().beginRequest(proposedNewAssistantId)
                const modelState = useModelStore.getState()
                openingToolRequestsRef.current.set(proposedNewAssistantId, {
                    revision: modelState.toolRevision,
                    generation: modelState.toolDraftGeneration
                })
            }

            const editConfig = bodyOverrides?.generationConfigOverride
            const requestPayload = {
                ...bodyOverrides,
                id: currentContext.threadId,
                proposedNewAssistantId,
                model: bodyOverrides?.modelIdOverride ?? selectedModel,
                message: {
                    parts: normalizeUserMessageParts(userMessage.parts),
                    role: userMessage.role,
                    messageId: userMessage.id
                },
                enabledTools: editConfig
                    ? editConfig.enabledTools
                    : currentContext.threadId
                      ? useModelStore.getState().conversationTools[currentContext.threadId]
                      : enabledTools,
                autoSelectTools: editConfig?.autoSelectTools ?? autoSelectTools,
                toolCallLimitPerTurn: editConfig?.toolCallLimitPerTurn,
                folderId: currentContext.folderId,
                reasoningEffort: bodyOverrides?.reasoningEffortOverride ?? reasoningEffort,
                clientId,
                userCountry: getUserCountry(),
                personaSelection: currentContext.threadId ? undefined : selectedPersona,
                personaOpening:
                    !currentContext.threadId &&
                    selectedPersona.source !== "default" &&
                    pendingPersonaOpening?.source === selectedPersona.source &&
                    pendingPersonaOpening.personaId === selectedPersona.id
                        ? {
                              openingId: pendingPersonaOpening.openingId,
                              messageId: pendingPersonaOpening.messageId
                          }
                        : undefined,
                temporary: isTemporaryRequest || undefined,
                skills: currentContext.threadId
                    ? undefined
                    : (useSkillDraftStore.getState().picked ?? undefined),
                devContextOverride: getActiveDevContextOverride()
            }

            try {
                const jwt = await resolveJwtToken(currentContext.token)
                if (!jwt) {
                    throw new Error("Authentication token unavailable")
                }

                const response = await fetch(`${browserEnv("VITE_CONVEX_API_URL")}/chat`, {
                    method: "POST",
                    headers: {
                        authorization: `Bearer ${jwt}`,
                        "content-type": "application/json"
                    },
                    body: JSON.stringify(requestPayload)
                })

                const acceptedThreadId = response.headers.get(CHAT_ACCEPTED_HEADER) ?? undefined

                if (!response.ok) {
                    const errorText = await response.text().catch(() => "")
                    const responseError = new Error(errorText || "Failed to send message")
                    setError(responseError)
                    if (!acceptedThreadId) {
                        useTemporaryChatStore.getState().cancelRequest()
                        setLocalOverride(null)
                    }
                    if (currentContext.threadId) {
                        setPendingStream(currentContext.threadId, false)
                    }
                    if (submissionId) {
                        settleChatSubmission(submissionId, {
                            accepted: Boolean(acceptedThreadId),
                            ...(acceptedThreadId ? { threadId: acceptedThreadId } : {}),
                            ...(acceptedThreadId ? { streamSetupFailed: true } : {})
                        })
                    }
                    return
                }

                const data = (await response.json()) as ChatPostSuccessResponse
                const resolvedThreadId = data.threadId ?? acceptedThreadId

                if (resolvedThreadId) {
                    activeTurnSubmissionRef.current = {
                        createdThreadId: data.createdThread ? resolvedThreadId : undefined
                    }
                    useTemporaryChatStore
                        .getState()
                        .claimThread(proposedNewAssistantId, resolvedThreadId)
                    useSkillDraftStore.getState().claimThread(proposedNewAssistantId)

                    if (Array.isArray(data.autoSelectedTools)) {
                        const tools = [
                            ...new Set(
                                data.autoSelectedTools.filter(
                                    (id): id is AbilityId =>
                                        typeof id === "string" &&
                                        ABILITIES.includes(id as AbilityId)
                                )
                            )
                        ]
                        const snapshot = openingToolRequestsRef.current.get(proposedNewAssistantId)
                        useModelStore
                            .getState()
                            .restoreConversationTools(
                                resolvedThreadId,
                                tools,
                                snapshot?.revision,
                                snapshot?.generation
                            )
                        openingToolRequestsRef.current.delete(proposedNewAssistantId)
                    }

                    if (!currentContext.threadId) {
                        setThreadId(resolvedThreadId)
                        setShouldUpdateQuery(true)
                    }

                    if (data.streamId) {
                        if (stopRequestedWhileSubmittingRef.current) {
                            stopRequestedWhileSubmittingRef.current = false
                            stoppedStreamIdRef.current = data.streamId
                            setStoppedStreamId(data.streamId)
                            void requestStopMutation({
                                threadId: resolvedThreadId as Id<"threads">
                            }).catch((err) => {
                                console.warn("[UCI:stop] Failed to stop newly started stream", err)
                            })
                        } else {
                            setAcceptedStream({
                                threadId: resolvedThreadId,
                                streamId: data.streamId,
                                assistantMessageId:
                                    data.assistantMessageId ?? proposedNewAssistantId
                            })
                        }
                    }
                    setPendingStream(resolvedThreadId, false)
                }

                if (submissionId) {
                    settleChatSubmission(submissionId, {
                        accepted: Boolean(resolvedThreadId),
                        ...(resolvedThreadId ? { threadId: resolvedThreadId } : {})
                    })
                }
            } catch (requestError) {
                const normalizedError =
                    requestError instanceof Error ? requestError : new Error(String(requestError))
                setError(normalizedError)
                useTemporaryChatStore.getState().cancelRequest()
                setLocalOverride(null)
                if (currentContext.threadId) {
                    setPendingStream(currentContext.threadId, false)
                }
                if (submissionId) {
                    settleChatSubmission(submissionId, { accepted: false })
                }
            } finally {
                submittingRef.current = false
                setSubmitting(false)
            }
        },
        [clientId, requestStopMutation, setPendingStream, setShouldUpdateQuery, setThreadId]
    )

    const sendMessage = useCallback(
        async (message: SendableUserMessage, options?: { body?: TurnRequestBodyOverrides }) => {
            const optimisticUserMessage: ChatMessage = {
                id: message.id,
                role: "user",
                parts: message.parts
            }
            const nextOptimisticMessages = [...latestMessagesRef.current, optimisticUserMessage]
            latestMessagesRef.current = nextOptimisticMessages
            setLocalOverride({
                threadId: latestContextRef.current.threadId,
                messages: nextOptimisticMessages,
                waitForBackendChangeFrom: threadMessagesRef.current
            })

            await submitTurn({
                userMessage: optimisticUserMessage,
                bodyOverrides: options?.body
            })
        },
        [submitTurn]
    )

    const regenerate = useCallback(
        async (options?: { messageId?: string; body?: TurnRequestBodyOverrides }) => {
            const targetId = options?.body?.targetFromMessageId ?? options?.messageId
            const currentMessages = latestMessagesRef.current
            const targetMessage = targetId
                ? currentMessages.find((candidate) => candidate.id === targetId)
                : [...currentMessages].reverse().find((candidate) => candidate.role === "user")

            if (!targetMessage) {
                if (options?.body?.submissionId) {
                    settleChatSubmission(options.body.submissionId, { accepted: false })
                }
                return
            }

            await submitTurn({
                userMessage: targetMessage,
                bodyOverrides: options?.body
            })
        },
        [submitTurn]
    )

    const triggerStop = useCallback(() => {
        if (isShared) return
        if (submittingRef.current && !activeStreamId) {
            stopRequestedWhileSubmittingRef.current = true
            return
        }
        const targetThreadId = activeStreamThreadId ?? latestContextRef.current.threadId
        if (!targetThreadId) return
        if (
            activeStreamId &&
            (stoppedStreamIdRef.current === activeStreamId || stoppedStreamId === activeStreamId)
        ) {
            return
        }

        if (activeStreamId) {
            stoppedStreamIdRef.current = activeStreamId
            setStoppedStreamId(activeStreamId)
        }
        void requestStopMutation({ threadId: targetThreadId as Id<"threads"> }).catch((err) => {
            console.warn("[UCI:stop] Failed to stop backend stream", err)
        })
    }, [activeStreamId, activeStreamThreadId, isShared, requestStopMutation, stoppedStreamId])

    const isThreadDataReady =
        isShared ||
        !threadId ||
        (thread !== undefined &&
            (threadMessages !== undefined || Boolean(localOverride) || Boolean(acceptedStream)))

    return {
        id: threadId ?? "new",
        messages,
        setMessages,
        status,
        composerStatus,
        error,
        sendMessage,
        regenerate,
        stop: triggerStop,
        stopRemoteStream: triggerStop,
        clientId,
        seededNextId,
        isThreadDataReady,
        thread: (thread || sharedThread) as unknown as IsShared extends true
            ? Infer<typeof SharedThread>
            : Infer<typeof Thread>
    }
}
