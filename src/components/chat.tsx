import { getThreadDraftKey } from "@/lib/thread-drafts"
import { Messages, type MessagesHandle } from "@/components/messages"
import { PersonaAvatar } from "@/components/persona-avatar"
import {
    RoleplayPersonaProvider,
    RoleplayPortraitsProvider,
    RoleplayUserImageProvider
} from "@/components/roleplay-persona-context"
import { selectRoleplayPersona } from "@/lib/roleplay-persona"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useSession } from "@/hooks/auth-hooks"
import { useChatActions } from "@/hooks/use-chat-actions"
import { useChatDataProcessor } from "@/hooks/use-chat-data-processor"
import { useChatIntegration } from "@/hooks/use-chat-integration"
import { useDynamicTitle } from "@/hooks/use-dynamic-title"
import {
    notifyModelReplacement,
    resolveAvailableModelReplacement,
    useSelectedModelLifecycleMigration
} from "@/hooks/use-model-lifecycle-migration"
import { useGreetingSettings } from "@/hooks/use-greeting-settings"
import { useMediaQuery } from "@/hooks/use-media-query"
import { usePandaGreeting } from "@/hooks/use-panda-greeting"
import { useThreadComposerHydration } from "@/hooks/use-thread-composer-hydration"
import { useThreadSync } from "@/hooks/use-thread-sync"
import { hasPdfAttachmentInMessages } from "@/lib/attachment-support"
import { useChatHydrationStore } from "@/lib/chat-hydration-store"
import { type ChatMessage, type UploadedFile, useChatStore } from "@/lib/chat-store"
import type { ComposerIntentId } from "@/lib/composer-intents"
import { publishComposerHeight } from "@/lib/composer-expand"
import { useDiskCachedQuery } from "@/lib/convex-cached-query"
import { DefaultSettings } from "@/lib/default-user-settings"
import { resolveDeferredChatMessages } from "@/lib/deferred-chat-messages"
import { type ThreadPersonaInfo, usePublishThreadDiagnostics } from "@/lib/dev-thread-diagnostics"
import { canUseDevTools } from "@/lib/dev-tools"
import { useModelStore } from "@/lib/model-store"
import { useAvailableModels, useDefaultModelId } from "@/lib/models-providers-shared"
import type { PandaCostume, PandaLook } from "@/lib/panda-calendar"
import {
    clearPersonaOnboardingHandoff,
    peekPersonaOnboardingHandoff
} from "@/lib/persona-onboarding"
import { useSharedModels } from "@/lib/shared-models"
import { willSubmitComposerMessage } from "@/lib/send-scroll-animation"
import { useThemeStore } from "@/lib/theme-store"
import { cn } from "@/lib/utils"
import { useQuery as useConvexQuery } from "convex-helpers/react/cache"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import {
    type ReactNode,
    memo,
    useCallback,
    useDeferredValue,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState
} from "react"
import { FullPageDropOverlay } from "./full-page-drop-overlay"
import {
    ChatRouteActiveProvider,
    MultimodalInput,
    type MultimodalInputRef
} from "./multimodal-input"
import { PandaMascot } from "./panda-mascot"
import { SignupMessagePrompt } from "./signup-message-prompt"
import { StickToBottomButton } from "./stick-to-bottom-button"
import { TemporaryChatKeepChip } from "./temporary-chat-control"
import { useTemporaryChatStore } from "@/lib/temporary-chat"

// The Keep pill (h-8) plus the margin under its row, so the last message's footer sits as
// far above the pill as it otherwise sits above the composer.
const KEEP_PILL_SPACE = "2.5rem"

interface ChatProps {
    threadId: string | undefined
    folderId?: Id<"projects">
    isActiveRoute?: boolean
}

// Keep viewport-height media queries inside small empty-chat components so keyboard
// height changes on active threads never re-render ChatContent or Messages.
function EmptyChatPandaMascot({
    isCurious,
    isIncognito,
    isPhotographing,
    isListening,
    cheerCount,
    look,
    costume
}: {
    isCurious: boolean
    isIncognito: boolean
    isPhotographing: boolean
    isListening: boolean
    cheerCount: number
    look: PandaLook | undefined
    costume: PandaCostume | undefined
}) {
    // Short screens, such as a phone with its keyboard up, show only the panda's head.
    const isShortViewport = useMediaQuery("(max-height: 620px)", { initializeWithValue: false })
    const isTallViewport = useMediaQuery("(min-height: 820px)", { initializeWithValue: false })

    return (
        <PandaMascot
            variant={isShortViewport ? "face" : "full"}
            isCurious={isCurious}
            isIncognito={isIncognito}
            isPhotographing={isPhotographing}
            isListening={isListening}
            cheerCount={cheerCount}
            look={look}
            costume={costume}
            className={
                isShortViewport
                    ? "mb-1 h-14 w-20"
                    : isTallViewport
                      ? "mb-3 size-32 sm:mb-5"
                      : "mb-3 size-24 sm:mb-5 sm:size-28"
            }
        />
    )
}

function EmptyChatGreeting({ children }: { children: ReactNode }) {
    const isVeryShortViewport = useMediaQuery("(max-height: 480px)", {
        initializeWithValue: false
    })

    return (
        <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={cn("text-center", isVeryShortViewport && "hidden")}
        >
            {children}
        </motion.div>
    )
}

// Keep the pill LayoutGroup isolated from ChatContent re-renders (such as Chat <-> Library
// route activation flips) so Framer Motion never measures on swap while retaining all
// original layout="position" animations on any real pill or companion change.
const ChatBottomPillRow = memo(function ChatBottomPillRow({
    threadId,
    isTemporaryThread,
    isJumpToBottomVisible,
    onKept,
    onScrollToBottom
}: {
    threadId: string | undefined
    isTemporaryThread: boolean
    isJumpToBottomVisible: boolean
    onKept: () => void
    onScrollToBottom: () => void
}) {
    return (
        <LayoutGroup>
            <div className="pointer-events-auto relative flex items-center justify-center gap-2">
                <TemporaryChatKeepChip
                    threadId={threadId}
                    isTemporary={isTemporaryThread}
                    onKept={onKept}
                />
                <StickToBottomButton
                    isVisible={isJumpToBottomVisible}
                    scrollToBottom={onScrollToBottom}
                    inPillRow
                    splitsFromCompanion={isTemporaryThread}
                />
            </div>
        </LayoutGroup>
    )
})

function ChatComposerOverlay({ isEmpty, children }: { isEmpty: boolean; children: ReactNode }) {
    const isTallViewport = useMediaQuery("(min-height: 820px)", {
        enabled: isEmpty,
        initializeWithValue: false
    })

    return (
        <motion.div
            initial={false}
            className={
                isEmpty
                    ? cn(
                          "scrollbar-hide absolute inset-x-0 top-0 z-[10] flex flex-col items-center overflow-y-auto overscroll-contain px-4 pt-3 before:min-h-[calc(var(--app-header-height)-0.75rem)] before:flex-1 after:flex-1",
                          isTallViewport ? "gap-8" : "gap-4 sm:gap-6"
                      )
                    : "pointer-events-none absolute inset-x-0 z-[10] flex flex-col items-center justify-center pb-6 md:-bottom-10"
            }
            // Both layouts reach past the column to the bottom of the screen. The empty one pads
            // that stretch back out, so it centers in the column but is never cut off at its
            // edge when a keyboard leaves little room. Its spacers split the free space to
            // center it, but the top one never gets shorter than the floating header, so a
            // hero too tall for the screen starts below the header's buttons, not under them.
            style={{
                bottom: "calc(-1 * var(--chat-composer-overlap))",
                paddingBottom: isEmpty ? "calc(0.75rem + var(--chat-composer-overlap))" : undefined
            }}
        >
            {children}
        </motion.div>
    )
}

const ChatContent = ({ threadId: routeThreadId, folderId, isActiveRoute = true }: ChatProps) => {
    const { selectedModel, setSelectedModel, reasoningEffort, setReasoningEffort } = useModelStore()
    const { threadId } = useThreadSync({ routeThreadId })
    const messagesRef = useRef<MessagesHandle>(null)
    const [isAtBottom, setIsAtBottom] = useState(true)
    const [isJumpToBottomVisible, setIsJumpToBottomVisible] = useState(false)
    const { themeState } = useThemeStore()
    const mode = themeState.currentMode
    const { data: session, isPending } = useSession()
    const defaultModelId = useDefaultModelId()
    const userSettings = useCurrentUserSettings(session?.user?.id, isPending)
    const resolvedUserSettings =
        "error" in userSettings ? DefaultSettings(session?.user?.id ?? "") : userSettings
    const { availableModels } = useAvailableModels(resolvedUserSettings)
    const { models: sharedModels } = useSharedModels()
    const multimodalInputRef = useRef<MultimodalInputRef>(null)
    const [isComposerActive, setIsComposerActive] = useState(false)
    const [composerIntent, setComposerIntent] = useState<ComposerIntentId | null>(null)
    const [isRecordingVoice, setIsRecordingVoice] = useState(false)
    const [filesAddedCount, setFilesAddedCount] = useState(0)
    const handleFilesAdded = useCallback(() => setFilesAddedCount((count) => count + 1), [])
    const [isComposerExpanded, setIsComposerExpanded] = useState(false)

    useDynamicTitle({ threadId, enabled: isActiveRoute })

    useEffect(() => {
        if (!selectedModel && defaultModelId) {
            setSelectedModel(defaultModelId)
        }
    }, [defaultModelId, selectedModel, setSelectedModel])

    useSelectedModelLifecycleMigration({
        selectedModel,
        setSelectedModel,
        sharedModels,
        availableModels,
        fallbackModelId: defaultModelId
    })

    const isComposerHydrated = useThreadComposerHydration({
        threadId,
        sharedModels,
        availableModels,
        fallbackModelId: defaultModelId,
        selectedModel,
        reasoningEffort,
        setSelectedModel,
        setReasoningEffort
    })

    const projects = useDiskCachedQuery(
        api.folders.getUserProjects,
        {
            key: "projects",
            default: []
        },
        session?.user?.id ? {} : "skip"
    )
    const project =
        "error" in projects ? null : projects?.find((project) => project._id === folderId)

    const chat = useChatIntegration({
        threadId,
        isActive: isActiveRoute,
        folderId
    })
    const { status, composerStatus, messages, ...chatHelpers } = chat
    const {
        resetChat,
        selectedPersona,
        setSelectedPersona,
        pendingPersonaOpening,
        setPendingPersonaOpening
    } = useChatStore()
    const syntheticOpeningMessage = useMemo<ChatMessage | undefined>(() => {
        if (!pendingPersonaOpening || threadId) return undefined
        return {
            id: pendingPersonaOpening.messageId,
            role: "assistant",
            parts: [{ type: "text", text: pendingPersonaOpening.text }]
        }
    }, [pendingPersonaOpening, threadId])
    const displayMessages = useMemo(
        () =>
            syntheticOpeningMessage
                ? [
                      syntheticOpeningMessage,
                      ...messages.filter((message) => message.id !== syntheticOpeningMessage.id)
                  ]
                : messages,
        [messages, syntheticOpeningMessage]
    )
    const deferredMessageCandidate = useDeferredValue(displayMessages)
    const isLiveMessageStream =
        status === "submitted" ||
        status === "streaming" ||
        Boolean(chat.thread && "isLive" in chat.thread && chat.thread.isLive === true)
    const deferredMessages = isLiveMessageStream
        ? displayMessages
        : resolveDeferredChatMessages(displayMessages, deferredMessageCandidate)
    const messageRenderStatus =
        status === "submitted" ? "submitted" : isLiveMessageStream ? "streaming" : status
    // Signal the route-transition overlay once the thread's data is in, the
    // composer has adopted its model/tools, and the deferred message render has
    // caught up. Keyed off the route props so it matches the key `_chat.tsx`
    // derives from the current route target.
    const hydrationKey = routeThreadId ?? folderId?.toString() ?? "chat"
    const isHydrationSettled =
        chat.isThreadDataReady && isComposerHydrated && deferredMessages === displayMessages
    useEffect(() => {
        useChatHydrationStore
            .getState()
            .setHydratedChatKey(isHydrationSettled ? hydrationKey : null)
    }, [hydrationKey, isHydrationSettled])
    const threadHasPdfAttachments = useMemo(() => hasPdfAttachmentInMessages(messages), [messages])
    const setMessagesRef = useRef(chatHelpers.setMessages)

    const { handleInputSubmit, handleRetry, handleEditAndRetry, handleBranch } = useChatActions({
        isActive: isActiveRoute,
        threadId,
        folderId,
        sharedModels,
        availableModels,
        fallbackModelId: defaultModelId,
        chat
    })

    const pendingBranchRetry = useChatStore((state) => state.pendingBranchRetry)
    const setPendingBranchRetry = useChatStore((state) => state.setPendingBranchRetry)
    const pendingBranchHydration = useChatStore((state) => state.pendingBranchHydration)
    const setPendingBranchHydration = useChatStore((state) => state.setPendingBranchHydration)

    useLayoutEffect(() => {
        if (!pendingBranchHydration || pendingBranchHydration.threadId !== threadId) return

        chatHelpers.setMessages(pendingBranchHydration.messages)
        setPendingBranchHydration(undefined)
    }, [chatHelpers.setMessages, pendingBranchHydration, setPendingBranchHydration, threadId])

    useEffect(() => {
        if (!pendingBranchRetry || pendingBranchRetry.threadId !== threadId) return
        if (status !== "ready") return

        const targetMessage = messages.find(
            (message) => message.id === pendingBranchRetry.messageId && message.role === "user"
        )
        if (!targetMessage) return

        setPendingBranchRetry(undefined)
        handleRetry(targetMessage)
    }, [handleRetry, messages, pendingBranchRetry, setPendingBranchRetry, status, threadId])

    useChatDataProcessor({
        messages,
        status,
        clientId: chat.clientId,
        folderId,
        routeThreadId,
        isActive: isActiveRoute
    })

    // The opening is display-only until the user replies. The first send carries
    // its authoritative id to the server, which persists it with the reply.
    const awaitingFirstReply =
        Boolean(pendingPersonaOpening) && !threadId && messages.length === 0 && status === "ready"

    const handleInputSubmitWithScrollImplRef =
        useRef<
            (
                inputValue?: string,
                fileValues?: UploadedFile[]
            ) => ReturnType<typeof handleInputSubmit>
        >(handleInputSubmit)
    handleInputSubmitWithScrollImplRef.current = (
        inputValue?: string,
        fileValues?: UploadedFile[]
    ) => {
        // The synthetic opening disappears once the send creates the thread. Seed it
        // into the local history so it stays in place until the persisted copy (same
        // id, same position) replaces it. Only the last message is sent to the server.
        if (
            awaitingFirstReply &&
            syntheticOpeningMessage &&
            pendingPersonaOpening?.source === selectedPersona.source &&
            pendingPersonaOpening.personaId === selectedPersona.id &&
            (inputValue?.trim() || fileValues?.length)
        ) {
            chatHelpers.setMessages([syntheticOpeningMessage])
        }
        if (
            willSubmitComposerMessage({
                composerStatus,
                inputValue,
                fileCount: fileValues?.length ?? 0
            })
        ) {
            messagesRef.current?.prepareSendScroll()
        }
        return handleInputSubmit(inputValue, fileValues)
    }
    const handleInputSubmitWithScroll = useCallback(
        (inputValue?: string, fileValues?: UploadedFile[]) =>
            handleInputSubmitWithScrollImplRef.current(inputValue, fileValues),
        []
    )
    const suggestedReplies = awaitingFirstReply
        ? (pendingPersonaOpening?.suggestedReplies ?? [])
        : []

    const handleFileDrop = useCallback((files: File[]) => {
        multimodalInputRef.current?.handleFileUpload(files)
    }, [])

    const handleQuoteSelection = useCallback((selection: string) => {
        multimodalInputRef.current?.insertQuote(selection)
    }, [])

    const handleTemporaryChatKept = useCallback(() => {
        multimodalInputRef.current?.focus()
    }, [])

    const handleScrollToBottom = useCallback(() => {
        messagesRef.current?.scrollToBottom("smooth")
    }, [])

    const isEmpty = displayMessages.length === 0 && !threadId
    const isTemporaryDraft =
        useTemporaryChatStore((state) => state.draftEnabled) && !threadId && !folderId
    // A temporary chat can't be branched until it is kept.
    const isTemporaryThread = Boolean(
        chat.thread && "temporaryExpiresAt" in chat.thread && chat.thread.temporaryExpiresAt
    )
    // Once a temporary chat shows its Keep pill, the thread makes room for it so the last
    // message's footer clears the pill. The room stays after keeping, so nothing drops.
    const [keepPillSpaceThreadId, setKeepPillSpaceThreadId] = useState<string>()
    if (isTemporaryThread && threadId && keepPillSpaceThreadId !== threadId) {
        setKeepPillSpaceThreadId(threadId)
    }
    const reservesKeepPillSpace = Boolean(threadId) && keepPillSpaceThreadId === threadId
    const chatColumnRef = useRef<HTMLDivElement>(null)
    const isAtBottomRef = useRef(isAtBottom)
    isAtBottomRef.current = isAtBottom
    const isLiveMessageStreamRef = useRef(isLiveMessageStream)
    isLiveMessageStreamRef.current = isLiveMessageStream
    useLayoutEffect(() => {
        const column = chatColumnRef.current
        if (!column || !reservesKeepPillSpace) return
        const target = column.querySelector<HTMLElement>("[data-chat-messages-padding]") ?? column
        target.style.setProperty("--chat-keep-pill-space", KEEP_PILL_SPACE)
        // Growing the room doesn't scroll, so an idle reader at the bottom is carried down to it.
        // Skip during an active send/stream so we never hijack the send glide or response auto-scroll.
        if (isAtBottomRef.current && !isLiveMessageStreamRef.current) {
            messagesRef.current?.scrollToBottom("smooth")
        }
        return () => {
            target.style.removeProperty("--chat-keep-pill-space")
        }
    }, [reservesKeepPillSpace])
    const personaOptions = useDiskCachedQuery(
        api.personas.listPersonaPickerOptions,
        {
            key: "persona-picker-options",
            default: { builtIns: [], userPersonas: [] }
        },
        session?.user?.id ? {} : "skip"
    )

    const greetingSettings = useGreetingSettings(session?.user?.id, session?.user?.name, isPending)
    const greetingName = greetingSettings?.name
    const pandaGreeting = usePandaGreeting({
        settings: greetingSettings,
        accountCreatedAt: session?.user?.createdAt,
        isEnabled: isEmpty
    })

    // Handoff from /personas/start. Re-applied (not one-shot) because resetChat
    // wipes selectedPersona on any ChatContent remount; it stays active until a
    // thread starts, the user picks a persona manually, or it expires. Waits for
    // the model list so the persona's default model can be applied like the
    // persona selector does.
    useEffect(() => {
        if (!isActiveRoute || !session?.user?.id) return
        if (availableModels.length === 0) return
        const handoff = peekPersonaOnboardingHandoff()
        if (!handoff) return

        if (threadId) {
            clearPersonaOnboardingHandoff()
        } else {
            if (selectedPersona.source !== handoff.source || selectedPersona.id !== handoff.id) {
                setSelectedPersona({ source: handoff.source, id: handoff.id })
            }
            setPendingPersonaOpening({
                source: handoff.source,
                personaId: handoff.id,
                openingId: handoff.opening.id,
                messageId: handoff.opening.messageId,
                text: handoff.opening.text,
                suggestedReplies: handoff.opening.suggestedReplies
            })
        }

        if (!handoff.defaultModelId) return
        const availableModelIds = new Set(availableModels.map((model) => model.id))
        const replacement = resolveAvailableModelReplacement({
            modelId: handoff.defaultModelId,
            sharedModels,
            availableModels
        })
        const targetModelId = availableModelIds.has(handoff.defaultModelId)
            ? handoff.defaultModelId
            : replacement.replacementId

        if (targetModelId && availableModelIds.has(targetModelId)) {
            setSelectedModel(targetModelId)
            if (
                targetModelId !== handoff.defaultModelId &&
                replacement.originalModel &&
                replacement.replacement
            ) {
                notifyModelReplacement(replacement.originalModel, replacement.replacement)
            }
        }
    }, [
        isActiveRoute,
        threadId,
        session?.user?.id,
        selectedPersona,
        setSelectedPersona,
        setPendingPersonaOpening,
        availableModels,
        sharedModels,
        setSelectedModel
    ])

    useEffect(() => {
        if (!threadId) return
        clearPersonaOnboardingHandoff()
        setPendingPersonaOpening(undefined)
    }, [setPendingPersonaOpening, threadId])
    const selectedPersonaOption =
        selectedPersona.source === "default" || "error" in personaOptions
            ? null
            : ([...personaOptions.builtIns, ...personaOptions.userPersonas].find(
                  (persona) =>
                      persona.source === selectedPersona.source && persona.id === selectedPersona.id
              ) ?? null)
    // The thread's saved display identity binds id="persona" in roleplay scenes.
    // Primitive dependencies keep the context stable across unrelated thread updates.
    const savedPersona = chat.thread && "personaName" in chat.thread ? chat.thread : undefined
    const savedPersonaName = savedPersona?.personaName
    const savedPersonaAvatarKind = savedPersona?.personaAvatarKind
    const savedPersonaAvatarValue = savedPersona?.personaAvatarValue
    const hasThread = Boolean(threadId ?? routeThreadId)
    const roleplayPersona = useMemo(
        () =>
            selectRoleplayPersona({
                hasThread,
                saved: savedPersonaName
                    ? {
                          name: savedPersonaName,
                          avatarKind: savedPersonaAvatarKind,
                          avatarValue: savedPersonaAvatarValue
                      }
                    : undefined,
                selected: selectedPersonaOption
            }),
        [
            hasThread,
            savedPersonaName,
            savedPersonaAvatarKind,
            savedPersonaAvatarValue,
            selectedPersonaOption
        ]
    )
    // Keyed by content: the thread document changes on every streamed update, and a new
    // array each time would re-render every scene in the conversation.
    const savedPortraitsKey = JSON.stringify(
        (chat.thread && "roleplayPortraits" in chat.thread && chat.thread.roleplayPortraits) || []
    )
    const portraitThreadId = threadId ?? routeThreadId
    const roleplayPortraits = useMemo(
        () =>
            portraitThreadId
                ? { threadId: portraitThreadId, portraits: JSON.parse(savedPortraitsKey) }
                : undefined,
        [portraitThreadId, savedPortraitsKey]
    )
    const hasSelectedPersonaAvatar = Boolean(
        selectedPersonaOption?.avatarKind && selectedPersonaOption.avatarValue
    )

    // Dev-only: publish thread diagnostics (persona, attachments, token/cost stats) for the dock.
    // Skipped entirely outside local dev builds.
    const devEnabled = canUseDevTools()
    const devThreadDoc = useConvexQuery(
        api.threads.getThread,
        devEnabled && threadId ? { threadId: threadId as Id<"threads"> } : "skip"
    )
    const personaDiagnostics = useMemo<ThreadPersonaInfo>(() => {
        const options =
            "error" in personaOptions
                ? []
                : [...personaOptions.builtIns, ...personaOptions.userPersonas]

        // Existing thread: trust the persona snapshot stored on the thread, not the composer.
        if (devThreadDoc?.personaSource) {
            const option = options.find(
                (persona) =>
                    persona.source === devThreadDoc.personaSource &&
                    persona.id === devThreadDoc.personaSourceId
            )
            return {
                isPersonaThread: true,
                name: devThreadDoc.personaName ?? option?.name ?? null,
                kind: devThreadDoc.personaSource,
                defaultModelId: option?.defaultModelId ?? null,
                currentModelId: selectedModel ?? null,
                avatarKey: devThreadDoc.personaAvatarValue ?? option?.avatarValue ?? null,
                id: devThreadDoc.personaSourceId ?? null,
                description: option?.description ?? null
            }
        }

        // New/unsaved thread: fall back to the composer selection.
        return {
            isPersonaThread: selectedPersona.source !== "default",
            name: selectedPersonaOption?.name ?? null,
            kind: selectedPersonaOption?.source ?? null,
            defaultModelId: selectedPersonaOption?.defaultModelId ?? null,
            currentModelId: selectedModel ?? null,
            avatarKey: selectedPersonaOption?.avatarValue ?? null,
            id: selectedPersona.source === "default" ? null : (selectedPersona.id ?? null),
            description: selectedPersonaOption?.description ?? null
        }
    }, [devThreadDoc, personaOptions, selectedPersona, selectedPersonaOption, selectedModel])
    // Context numbers come from the composer, which publishes what the ring and server use.
    usePublishThreadDiagnostics({
        threadId: threadId ?? null,
        messages: deferredMessages,
        persona: personaDiagnostics
    })

    useEffect(() => {
        setMessagesRef.current = chatHelpers.setMessages
    }, [chatHelpers.setMessages])

    const resetAll = useCallback(() => {
        console.log("[chat] resetAll")
        // A deliberate New Chat leaves persona onboarding behind. Clear the
        // durable handoff before resetting Zustand so the handoff effect cannot
        // immediately restore the synthetic opening.
        clearPersonaOnboardingHandoff()
        setMessagesRef.current([])
        resetChat()
    }, [resetChat])

    useEffect(() => {
        if (!isActiveRoute) {
            return
        }

        document.addEventListener("new_chat", resetAll)
        return () => {
            document.removeEventListener("new_chat", resetAll)
        }
    }, [isActiveRoute, resetAll])

    if (!session?.user && !isPending) {
        return (
            <div className="relative flex h-[calc(100dvh-var(--app-header-height))] items-center justify-center">
                <SignupMessagePrompt />
            </div>
        )
    }

    return (
        <div
            ref={chatColumnRef}
            data-chat-column
            className="relative flex h-[calc(100dvh-var(--app-header-height))] flex-col"
        >
            <FullPageDropOverlay
                onDrop={handleFileDrop}
                enabled={isActiveRoute}
                scopeKey={getThreadDraftKey({ threadId, folderId })}
            />

            <RoleplayPersonaProvider value={roleplayPersona}>
                <RoleplayUserImageProvider value={session?.user?.image || undefined}>
                    <RoleplayPortraitsProvider value={roleplayPortraits}>
                        <Messages
                            ref={messagesRef}
                            messages={deferredMessages}
                            onRetry={handleRetry}
                            onBranch={isTemporaryThread ? undefined : handleBranch}
                            onEditAndRetry={handleEditAndRetry}
                            onQuoteSelection={handleQuoteSelection}
                            status={messageRenderStatus}
                            error={chatHelpers.error}
                            onBottomStateChange={setIsAtBottom}
                            onJumpToBottomVisibleChange={setIsJumpToBottomVisible}
                            threadKey={threadId ?? routeThreadId ?? folderId?.toString() ?? "chat"}
                            threadId={threadId ?? routeThreadId}
                            folderId={folderId}
                        />
                    </RoleplayPortraitsProvider>
                </RoleplayUserImageProvider>
            </RoleplayPersonaProvider>

            <ChatComposerOverlay isEmpty={isEmpty}>
                <AnimatePresence initial={false} mode="sync">
                    {isEmpty ? (
                        // An expanded composer takes the whole column, so the hero steps aside.
                        isComposerExpanded ? null : (
                            <motion.div
                                key="composer-hero"
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                transition={{ duration: 0.2, ease: "easeInOut" }}
                                className="flex flex-col items-center"
                            >
                                {hasSelectedPersonaAvatar && selectedPersonaOption ? (
                                    <PersonaAvatar
                                        name={selectedPersonaOption.name}
                                        avatarKind={selectedPersonaOption.avatarKind}
                                        avatarValue={selectedPersonaOption.avatarValue}
                                        className="mb-6 size-16 border-2 border-border shadow-sm"
                                        rounded="full"
                                    />
                                ) : (
                                    <EmptyChatPandaMascot
                                        isCurious={isComposerActive}
                                        isIncognito={isTemporaryDraft}
                                        isPhotographing={composerIntent === "image"}
                                        isListening={isRecordingVoice}
                                        cheerCount={filesAddedCount}
                                        look={
                                            selectedPersonaOption ? undefined : pandaGreeting?.look
                                        }
                                        costume={
                                            selectedPersonaOption
                                                ? undefined
                                                : pandaGreeting?.costume
                                        }
                                    />
                                )}
                                <EmptyChatGreeting>
                                    {!selectedPersonaOption && (
                                        <div className="space-y-2 px-4">
                                            {/* Until the name's source is known the line
                                                keeps its height but stays blank. */}
                                            <h1
                                                className={cn(
                                                    "text-balance font-medium text-3xl text-foreground",
                                                    !isTemporaryDraft &&
                                                        greetingName === undefined &&
                                                        "invisible"
                                                )}
                                            >
                                                {isTemporaryDraft
                                                    ? "Incognito Chat"
                                                    : greetingName === undefined
                                                      ? " "
                                                      : (pandaGreeting?.text ??
                                                        (greetingName
                                                            ? `What's up, ${greetingName}?`
                                                            : "What do you want to explore?"))}
                                            </h1>
                                            {/* Held either way, so switching never moves the
                                                hero or the starter row that was just clicked. */}
                                            <p className="mx-auto min-h-10 max-w-md text-muted-foreground text-sm sm:min-h-5">
                                                {isTemporaryDraft
                                                    ? "It won't be saved, and personalization and memory are off."
                                                    : pandaGreeting?.note}
                                            </p>
                                        </div>
                                    )}
                                    {selectedPersonaOption && (
                                        <div className="mt-4 space-y-4 px-4">
                                            <div className="mx-auto max-w-2xl space-y-1">
                                                <p className="font-medium text-lg">
                                                    {selectedPersonaOption.name}
                                                </p>
                                                <p className="text-muted-foreground text-sm">
                                                    {selectedPersonaOption.description}
                                                </p>
                                            </div>
                                            {selectedPersonaOption.conversationStarters.length >
                                                0 && (
                                                <div className="mx-auto flex max-w-3xl flex-wrap justify-center gap-2">
                                                    {selectedPersonaOption.conversationStarters.map(
                                                        (starter) => (
                                                            <button
                                                                key={starter}
                                                                type="button"
                                                                className="rounded-full border border-border bg-background/70 px-3 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                                                                onClick={() => {
                                                                    multimodalInputRef.current?.setValue(
                                                                        starter
                                                                    )
                                                                }}
                                                            >
                                                                {starter}
                                                            </button>
                                                        )
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </EmptyChatGreeting>
                            </motion.div>
                        )
                    ) : (
                        <motion.div
                            key="bottom-controls"
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 20 }}
                            transition={{ duration: 0.2, ease: "easeInOut" }}
                            className="pointer-events-none absolute inset-x-0 bottom-full mb-2 flex flex-col items-center gap-2"
                        >
                            {suggestedReplies.length > 0 && (
                                <div className="pointer-events-auto flex max-w-3xl flex-wrap justify-center gap-2 px-4">
                                    {suggestedReplies.map((reply) => (
                                        <button
                                            key={reply}
                                            type="button"
                                            className="glass-surface rounded-[var(--radius-xl)] border px-3 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                                            onClick={() => handleInputSubmitWithScroll(reply, [])}
                                        >
                                            {reply}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {/* Keep and Scroll to bottom share a row: the second splits off
                                the first and they make room for each other. */}
                            <ChatBottomPillRow
                                threadId={threadId}
                                isTemporaryThread={isTemporaryThread}
                                isJumpToBottomVisible={isJumpToBottomVisible}
                                onKept={handleTemporaryChatKept}
                                onScrollToBottom={handleScrollToBottom}
                            />
                        </motion.div>
                    )}
                </AnimatePresence>

                <div
                    ref={publishComposerHeight}
                    className={isEmpty ? "w-full max-w-4xl" : "relative z-10 w-full"}
                >
                    <ChatRouteActiveProvider value={isActiveRoute}>
                        <MultimodalInput
                            ref={multimodalInputRef}
                            onSubmit={handleInputSubmitWithScroll}
                            status={composerStatus}
                            threadId={threadId}
                            folderId={folderId}
                            showIntentShortcuts={isEmpty && selectedPersona.source === "default"}
                            showTemporaryChatOption={isEmpty && !threadId && !folderId}
                            threadHasPdfAttachments={threadHasPdfAttachments}
                            messages={deferredMessages}
                            isThreadHydrated={isHydrationSettled}
                            onInputActivityChange={isEmpty ? setIsComposerActive : undefined}
                            onIntentChange={isEmpty ? setComposerIntent : undefined}
                            onFilesAdded={isEmpty ? handleFilesAdded : undefined}
                            onRecordingChange={isEmpty ? setIsRecordingVoice : undefined}
                            onExpandedChange={isEmpty ? setIsComposerExpanded : undefined}
                        />
                    </ChatRouteActiveProvider>
                </div>
                {!isEmpty && (
                    <div
                        aria-hidden="true"
                        className="glass-fade pointer-events-none absolute inset-x-0 top-1/2 bottom-0 z-0"
                    />
                )}
            </ChatComposerOverlay>
        </div>
    )
}

export const Chat = memo(function Chat({ threadId, folderId, isActiveRoute = true }: ChatProps) {
    return <ChatContent threadId={threadId} folderId={folderId} isActiveRoute={isActiveRoute} />
})
import { useCurrentUserSettings } from "@/hooks/use-current-user-settings"
