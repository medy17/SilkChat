import { submitComposerDraft, retainComposerSession } from "@/lib/composer-session"
import type { SubmissionResult } from "@/lib/chat-submission"
import { useStore } from "zustand"
import {
    getComposerSession,
    setComposerText,
    cancelAttachmentJob,
    type AttachmentJob
} from "@/lib/composer-session"
import { prepareComposerMessage } from "@/lib/composer-message"
import { useComposerPaste } from "@/hooks/use-composer-paste"
import { readComposerClipboard } from "@/lib/composer-pasted-text"
import { useComposerAttachments } from "@/hooks/use-composer-attachments"
import { useComposerDropTarget } from "@/hooks/use-composer-drop-target"
import {
    ComposerDesktopActions,
    ComposerMobileMenu,
    useComposerToolbarState,
    type ComposerOverlay
} from "./composer/toolbar"
import { DraftAttachmentTile } from "./composer/draft-attachment-tile"
import { UploadingAttachmentTile } from "./composer/uploading-attachment-tile"
import { ModelNudgeBanner } from "./composer/model-nudge-banner"
import { useModelNudge } from "@/hooks/use-model-nudge"
import { useAvailableModels } from "@/lib/models-providers-shared"
import { useSharedModels } from "@/lib/shared-models"
import {
    AttachmentPreviewDialog,
    type AttachmentPreview
} from "./composer/attachment-preview-dialog"
import { IntentGuide } from "@/components/intent-guide"
import { TemporaryChatStarterRow } from "@/components/temporary-chat-control"
import { ContextUsageRing } from "@/components/context-usage-ring"
import {
    COMPOSER_CONTENT_IN_CLASS,
    COMPOSER_CONTENT_OUT_CLASS,
    COMPOSER_SHAPE_CLASS,
    composerShapeTransition
} from "@/components/composer/morph"
import { ModelSelector, getActiveRuntimeProvider } from "@/components/model-selector"
import { PersonaSelector } from "@/components/persona-selector"
import type { PromptEditorHandle } from "@/components/composer/prompt-editor"
import {
    PromptInput,
    PromptInputAction,
    PromptInputActions,
    PromptInputEditor
} from "@/components/prompt-kit/prompt-input"
import { Button } from "@/components/ui/button"
import { VoiceRecorder } from "@/components/voice-recorder"
import { api } from "@/convex/_generated/api"
import type { Doc } from "@/convex/_generated/dataModel"
import { useSession } from "@/hooks/auth-hooks"
import { useIsMobile } from "@/hooks/use-mobile"
import { useKeyboardSettledValue } from "@/hooks/use-keyboard-settled-value"
import { useIsTouchDevice } from "@/hooks/use-touch-device"
import { useVoiceRecorder } from "@/hooks/use-voice-recorder"
import { hasPdfAttachmentInUploadedFiles } from "@/lib/attachment-support"
import {
    COMPOSER_EXPAND_MIN_LINES,
    type ComposerExpandAnchor,
    getExpandedComposerHeight,
    readRootLengthPx
} from "@/lib/composer-expand"
import { optionalBrowserEnv } from "@/lib/browser-env"
import type { UploadedFile } from "@/lib/chat-store"
import { getChatWidthClass, useChatWidthStore } from "@/lib/chat-width-store"
import {
    COMPOSER_INTENT_PREFIXES,
    type ComposerIntentId,
    resolveIntentGuideStage
} from "@/lib/composer-intents"
import { estimateTokenCount, getFileAcceptAttribute, getFileTypeInfo } from "@/lib/file_constants"
import { getGeneratedImageDirectUrl } from "@/lib/generated-image-urls"
import {
    type WebTrendSuggestion,
    fetchWebTrendSuggestions,
    resolveGoogleTrendsGeo
} from "@/lib/google-trends"
import { useModelStore } from "@/lib/model-store"
import { resolveMultimodalSubmitAction } from "@/lib/multimodal-submit-action"
import { getEnabledToolsForPastedText, mergePastedTextIntoDraft } from "@/lib/pasted-text"
import { hasPendingImageGeneration } from "@/lib/pending-image-generation"
import { appendQuotedSelection } from "@/lib/quote-selection"
import { captureSendHandoffSource } from "@/lib/send-handoff"
import { captureBrowserEvent } from "@/lib/telemetry/browser"
import { TELEMETRY_EVENTS, getErrorType } from "@/lib/telemetry/events"
import { getThreadDraftKey } from "@/lib/thread-drafts"
import type { AbilityId } from "@/lib/tool-abilities"
import { cn } from "@/lib/utils"
import {
    DEFAULT_CONTEXT_RING_LEVELS,
    combineComposerContextUsage,
    estimateComposerDraftTokens,
    estimateComposerThreadContext,
    predictComposerContextRouting,
    resolveByokContextHint,
    resolveContextRing,
    shouldShowContextRing
} from "@/lib/composer-context"
import { useActiveDevContextOverride, useDevContextRingSettings } from "@/lib/dev-overrides"
import { usePublishComposerContextDiagnostics } from "@/lib/dev-thread-diagnostics"
import { useMessageFooterStore } from "@/lib/message-footer-store"
import type { useChat } from "@ai-sdk/react"
import type { UIMessage } from "ai"
import { usePaginatedQuery } from "convex/react"
import { ArrowUp, Loader2, Maximize2, Mic, Minimize2, Paperclip, Square } from "lucide-react"
import { AnimatePresence, type Variants, motion } from "motion/react"
import {
    type RefObject,
    createContext,
    forwardRef,
    memo,
    useCallback,
    useContext,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
    useState
} from "react"
import { toast } from "sonner"
import {
    OPEN_MODEL_PICKER_SHORTCUT_EVENT,
    isEditableShortcutTarget,
    matchesFocusComposerShortcut,
    matchesOpenModelPickerShortcut
} from "@/lib/keyboard-shortcuts"

const getAttachmentTelemetryCategory = (file: Pick<File, "name" | "type">) => {
    const info = getFileTypeInfo(file.name, file.type)
    if (info.isImage) return "image" as const
    if (info.isPdf) return "pdf" as const
    if (info.isDocument) return "document" as const
    if (info.isCode) return "code" as const
    if (info.isText) return "text" as const
    return "other" as const
}

const getAttachmentSizeBucket = (size: number) => {
    if (size < 100 * 1024) return "under_100_kb" as const
    if (size < 1024 * 1024) return "100_kb_to_1_mb" as const
    if (size < 5 * 1024 * 1024) return "1_mb_to_5_mb" as const
    return "over_5_mb" as const
}

export interface MultimodalInputRef {
    handleFileUpload: (files: File[]) => Promise<void>
    setValue: (value: string) => void
    insertQuote: (selection: string) => void
    focus: () => void
}

// The touch composer collapses to [attach] [text] [send] and expands to a toolbar row. The
// attach/model pill and the send button persist across both; the rest of the toolbar unfolds
// from behind them.
const toolbarVariants: Variants = {
    collapsed: { height: 0 },
    expanded: { height: "auto" }
}
const unfoldFromStartVariants: Variants = {
    collapsed: { opacity: 0, x: -12 },
    expanded: { opacity: 1, x: 0 }
}
const unfoldFromEndVariants: Variants = {
    collapsed: { opacity: 0, x: 12 },
    expanded: { opacity: 1, x: 0 }
}

// Whether the mounted chat pane is the active route (false while behind /library). Passed
// through context rather than props so route swaps don't re-render the composer or trigger
// its Framer Motion layout projection.
const ChatRouteActiveContext = createContext(true)
export const ChatRouteActiveProvider = ChatRouteActiveContext.Provider

// Isolated leaf for route-active side effects (shortcuts, drop target, desktop autofocus,
// required-tool sync) so toggling between Chat and Library never re-renders MultimodalInput
// or schedules Framer Motion layout projection measurements on the swap frame.
const MultimodalInputActiveBridge = memo(function MultimodalInputActiveBridge({
    isActiveProp,
    activeRef,
    activateDropTargetRef,
    draftKey,
    draftSession,
    requiredTools,
    threadId,
    isClient,
    isTouchDevice,
    promptInputRef,
    handleFileUpload,
    releaseIntentTool
}: {
    isActiveProp: boolean | undefined
    activeRef: RefObject<boolean>
    activateDropTargetRef: RefObject<() => void>
    draftKey: string
    draftSession: ReturnType<typeof getComposerSession>
    requiredTools: readonly AbilityId[]
    threadId: string | undefined
    isClient: boolean
    isTouchDevice: boolean
    promptInputRef: RefObject<PromptEditorHandle | null>
    handleFileUpload: (files: File[]) => Promise<unknown>
    releaseIntentTool: (tool: AbilityId) => void
}) {
    const routeActive = useContext(ChatRouteActiveContext)
    const isActive = isActiveProp ?? routeActive

    activeRef.current = isActive
    useEffect(() => {
        activeRef.current = isActive
        return () => {
            activeRef.current = false
        }
    }, [activeRef, isActive])

    useEffect(() => {
        if (!isActive || !requiredTools.length) return
        const state = useModelStore.getState()
        if (state.toolThreadId !== (threadId ?? null)) return
        for (const tool of requiredTools) releaseIntentTool(tool)
        if (
            !state.enabledTools.includes("code_execution") &&
            requiredTools.includes("code_execution")
        )
            toast.info("Code execution enabled for this document")
        state.setConversationTools([...new Set([...state.enabledTools, ...requiredTools])])
        draftSession.setState({ requiredTools: [] })
    }, [draftSession, isActive, releaseIntentTool, requiredTools, threadId])

    // The composer only lives on the new chat, folder and thread pages, and is inactive behind the
    // Library, so its shortcuts work exactly there. A slash typed anywhere else is still a slash,
    // and dialogs and menus keep focus.
    useEffect(() => {
        if (!isActive) return
        const handleKeyDown = (event: KeyboardEvent) => {
            if (matchesOpenModelPickerShortcut(event)) {
                event.preventDefault()
                document.dispatchEvent(new CustomEvent(OPEN_MODEL_PICKER_SHORTCUT_EVENT))
                return
            }
            if (
                !matchesFocusComposerShortcut(event) ||
                event.defaultPrevented ||
                isEditableShortcutTarget(event.target) ||
                (event.target instanceof Element &&
                    event.target.closest("[role='dialog'], [role='menu'], [role='listbox']"))
            )
                return
            event.preventDefault()
            promptInputRef.current?.focus()
        }
        document.addEventListener("keydown", handleKeyDown)
        return () => document.removeEventListener("keydown", handleKeyDown)
    }, [isActive, promptInputRef])

    const activateDropTarget = useComposerDropTarget(
        draftKey,
        "compose",
        handleFileUpload,
        isActive
    )
    activateDropTargetRef.current = activateDropTarget

    const activeComposerKey = isActive ? draftKey : null
    useEffect(() => {
        if (!isClient || !activeComposerKey || isTouchDevice) return

        promptInputRef.current?.focus()
    }, [activeComposerKey, isClient, isTouchDevice, promptInputRef])

    return null
})

export const MultimodalInput = memo(
    forwardRef<
        MultimodalInputRef,
        {
            onSubmit: (input?: string, files?: UploadedFile[]) => Promise<SubmissionResult>
            status: ReturnType<typeof useChat>["status"]
            threadId?: string
            folderId?: string
            isActive?: boolean
            showIntentShortcuts?: boolean
            // A new chat outside any folder, which can be started as a temporary chat.
            showTemporaryChatOption?: boolean
            threadHasPdfAttachments?: boolean
            messages?: UIMessage[]
            // False while the thread is still loading behind the route skeleton.
            isThreadHydrated?: boolean
            onInputActivityChange?: (isActive: boolean) => void
            onIntentChange?: (intent: ComposerIntentId | null) => void
            onFilesAdded?: () => void
            onRecordingChange?: (isRecording: boolean) => void
            onExpandedChange?: (isExpanded: boolean) => void
            // Defaults to centered for an empty chat and docked otherwise.
            expandAnchor?: ComposerExpandAnchor
        }
    >(function MultimodalInput(
        {
            onSubmit,
            status,
            threadId,
            folderId,
            isActive,
            showIntentShortcuts = false,
            showTemporaryChatOption = false,
            threadHasPdfAttachments = false,
            messages = [],
            isThreadHydrated = true,
            onInputActivityChange,
            onIntentChange,
            onFilesAdded,
            onRecordingChange,
            onExpandedChange,
            expandAnchor
        },
        ref
    ) {
        const session = useSession()
        const isTouchDevice = useIsTouchDevice()
        const isMobile = useIsMobile()
        const composerToolbar = useComposerToolbarState()
        const {
            creditPlan,
            userSettings,
            selectedSharedModel,
            modelSupportsFunctionCalling,
            modelSupportsVision,
            modelSupportsNativePdf,
            codeExecutionAvailable,
            isImageModel,
            invertSendNewlineBehavior
        } = composerToolbar

        const { selectedModel, setSelectedModel, enabledTools } = useModelStore()
        const {
            models: sharedModels,
            hostedContextPolicy,
            isPending: isSharedModelsPending
        } = useSharedModels()
        const { availableModels } = useAvailableModels(userSettings)
        const modelNudge = useModelNudge({
            selectedModel,
            setSelectedModel,
            sharedModels,
            availableModels,
            creditPlan
        })
        const { chatWidthState } = useChatWidthStore()

        const isLoading = status === "streaming"
        const isImageGenerationPending = useMemo(
            () => hasPendingImageGeneration(messages),
            [messages]
        )
        // One-shot escape hatch: "Send anyway" on the gate toast arms this for a single
        // submit so a generation stuck in a non-terminal status can never lock the thread.
        const imageGenerationGateBypassRef = useRef(false)
        const uploadInputRef = useRef<HTMLInputElement>(null)
        const promptInputRef = useRef<PromptEditorHandle>(null)
        const composerViewportRef = useRef<HTMLDivElement>(null)
        const promptRootRef = useRef<HTMLDivElement>(null)

        const draftScope = useMemo(() => ({ threadId, folderId }), [folderId, threadId])
        const draftKey = getThreadDraftKey(draftScope)

        const draftSession = useMemo(
            () => getComposerSession(draftScope, session.user?.id ?? "anonymous"),
            [draftScope, session.user?.id]
        )
        const draftState = useStore(draftSession)
        const activeSessionRef = useRef(draftSession)
        activeSessionRef.current = draftSession
        const activeRef = useRef(isActive ?? true)
        const activateDropTargetRef = useRef<() => void>(() => {})
        const {
            text: inputValue,
            attachments: uploadedFiles,
            contents: fileContents,
            tokenCounts: fileTokenCounts,
            imageDimensions: fileImageDimensions,
            jobs: localUploadingFiles
        } = draftState
        const setInputValue = useCallback(
            (text: string) => setComposerText(draftSession, text),
            [draftSession]
        )
        const uploading =
            draftState.submitting ||
            draftState.acquiring > 0 ||
            localUploadingFiles.some((file) => file.status !== "error")
        const attachmentsBusy = uploading
        const extendedFiles = uploadedFiles
        const queue = useComposerAttachments(draftSession, {
            mode: "compose",
            support: {
                supportsVision: modelSupportsVision,
                supportsNativePdf: modelSupportsNativePdf
            },
            canReferenceLongTextAttachments: modelSupportsFunctionCalling && codeExecutionAvailable,
            enableTools: (decision) => {
                if (decision.disposition === "url")
                    draftSession.setState({ requiredTools: ["code_execution"] })
            },
            onProcessed: (file, startedAt, stage, error) => {
                const details = {
                    category: getAttachmentTelemetryCategory(file),
                    size_bucket: getAttachmentSizeBucket(file.size),
                    duration_ms: Date.now() - startedAt
                }
                if (error)
                    captureBrowserEvent(TELEMETRY_EVENTS.attachmentProcessingFailed, {
                        ...details,
                        stage: stage === "inline_ingest" ? "conversion" : stage,
                        error_type: stage === "validation" ? "validation" : getErrorType(error)
                    })
                else if (stage === "inline_ingest" || stage === "upload")
                    captureBrowserEvent(TELEMETRY_EVENTS.attachmentProcessingCompleted, {
                        ...details,
                        stage
                    })
            }
        })
        // The tool the active intent switched on, which goes when the intent does. Once a file
        // needs that tool, or the user switches it off, it's no longer the intent's to remove.
        const intentToolRef = useRef<AbilityId | null>(null)
        const releaseIntentTool = useCallback((tool: AbilityId) => {
            if (intentToolRef.current === tool) intentToolRef.current = null
        }, [])
        const revertIntentTool = useCallback(() => {
            const tool = intentToolRef.current
            intentToolRef.current = null
            const state = useModelStore.getState()
            // Intents only exist before a chat does; never touch an opened thread's tools.
            if (!tool || state.toolThreadId !== null) return
            state.setConversationTools(state.enabledTools.filter((enabled) => enabled !== tool))
        }, [])
        useEffect(() => {
            const tool = intentToolRef.current
            if (tool && !enabledTools.includes(tool)) releaseIntentTool(tool)
        }, [enabledTools, releaseIntentTool])
        useEffect(() => retainComposerSession(draftSession), [draftSession])
        const uploadPolicy = queue.policy
        const handleFileUpload = useCallback(
            (files: File[]) => {
                if (activeRef.current && files.length > 0) onFilesAdded?.()
                return queue.add(files.map((file) => ({ file })))
            },
            [onFilesAdded, queue.add]
        )
        const activateDropTarget = useCallback(() => {
            activateDropTargetRef.current()
        }, [])
        const [dialogFile, setDialogFile] = useState<AttachmentPreview | null>(null)
        const [dialogOpen, setDialogOpen] = useState(false)
        const {
            state: voiceState,
            startRecording,
            stopRecording
        } = useVoiceRecorder({
            onTranscript: (text: string) => {
                if (promptInputRef.current) {
                    const currentValue = promptInputRef.current.getValue()
                    const newValue = currentValue ? `${currentValue} ${text}` : text
                    promptInputRef.current.setValue(newValue)
                    promptInputRef.current.focus()
                    setInputValue(newValue)
                }
            }
        })

        const requiresNativePdfForModelSelection = useMemo(
            () => threadHasPdfAttachments || hasPdfAttachmentInUploadedFiles(uploadedFiles),
            [threadHasPdfAttachments, uploadedFiles]
        )

        const handleSubmit = async () => {
            if (!activeRef.current || activeSessionRef.current !== draftSession) return
            const inputValue = promptInputRef.current?.getValue() || ""
            const submitAction = resolveMultimodalSubmitAction(
                status,
                inputValue,
                uploadedFiles.length
            )

            if (submitAction === "stop") {
                onSubmit()
                return
            }

            if (submitAction === "focus") {
                promptInputRef.current?.focus()
                return
            }

            if (attachmentsBusy || draftSession.getState().submitting) return

            if (isImageGenerationPending && !imageGenerationGateBypassRef.current) {
                toast.warning("An image is still generating in this chat", {
                    action: {
                        label: "Send Anyway",
                        onClick: () => {
                            imageGenerationGateBypassRef.current = true
                            void handleSubmit()
                        }
                    }
                })
                return
            }
            imageGenerationGateBypassRef.current = false

            const prepared = prepareComposerMessage({
                text: inputValue,
                attachments: uploadedFiles,
                support: {
                    supportsVision: modelSupportsVision,
                    supportsNativePdf: modelSupportsNativePdf
                },
                policy: uploadPolicy
            })
            if (prepared.text === null) return
            if (prepared.errors.length) {
                toast.error(prepared.errors.join("\n"))
                return
            }

            if (isTouchDevice) {
                promptInputRef.current?.blur()
                setIsInputFocused(false)
            }

            captureBrowserEvent(TELEMETRY_EVENTS.composerSubmitted, {
                model_id: selectedModel,
                thread_id: threadId ?? null,
                attachment_count: uploadedFiles.length,
                prompt_character_count: inputValue.trim().length,
                prompt_estimated_tokens: estimateTokenCount(inputValue.trim()),
                enabled_tool_count: enabledTools.length,
                enabled_tool_ids: enabledTools,
                existing_message_count: messages.length,
                is_new_thread: !threadId,
                intent: activeIntent
            })
            const sentExpanded = isExpanded
            const outcome = await submitComposerDraft(
                draftSession,
                { text: inputValue, attachments: uploadedFiles },
                session.user?.id ?? "anonymous",
                (text, files) => {
                    // Where the words sat, for the bubble that flies out of the composer.
                    captureSendHandoffSource(promptInputRef.current?.getElement())
                    promptInputRef.current?.clear()
                    // An expanded composer covers the thread, so it steps back as the words leave
                    // and the bubble lands in view instead of behind it.
                    setExpandedHeight(null)
                    return onSubmit(text, files)
                }
            )
            if (outcome.accepted) {
                // The sent chat keeps the intent's tool.
                intentToolRef.current = null
                setActiveIntent(null)
            } else if (sentExpanded && draftSession.getState().text.trim()) {
                // The draft came back, so give it back the room it was written in.
                setExpandedHeight(measureExpandedHeight())
            }
        }

        const [isInputFocused, setIsInputFocused] = useState(false)
        const [activeComposerOverlay, setActiveComposerOverlay] = useState<ComposerOverlay | null>(
            null
        )
        const handleComposerOverlayOpenChange = useCallback(
            (overlay: ComposerOverlay, open: boolean) => {
                setActiveComposerOverlay((currentOverlay) => {
                    if (open) return overlay
                    return currentOverlay === overlay ? null : currentOverlay
                })
            },
            []
        )
        const isModelSelectorOpen = activeComposerOverlay === "model"
        const [activeIntent, setActiveIntent] = useState<ComposerIntentId | null>(null)
        const [attachingImageKey, setAttachingImageKey] = useState<string>()
        const [webTrends, setWebTrends] = useState<WebTrendSuggestion[]>([])
        const [webTrendsLoading, setWebTrendsLoading] = useState(false)
        const [webTrendsLoaded, setWebTrendsLoaded] = useState(false)
        const [isClient, setIsClient] = useState(false)
        const isInputEmpty = !inputValue.trim()

        // Image models have no starters, and a draft being sent shouldn't bring them back.
        const intentGuideStage =
            isImageModel || draftState.submitting
                ? "hidden"
                : resolveIntentGuideStage({
                      activeIntent,
                      draft: inputValue,
                      attachmentCount: uploadedFiles.length
                  })
        const recentGeneratedImages = usePaginatedQuery(
            api.images.paginateGeneratedImages,
            showIntentShortcuts && activeIntent === "image" && session.user?.id
                ? { sortBy: "newest", view: "active" }
                : "skip",
            { initialNumItems: 6 }
        )
        const voiceInputEnabled = optionalBrowserEnv("VITE_ENABLE_VOICE_INPUT") === "true"
        const selectedDisplayModel = composerToolbar.selectedDisplayModel
        const providerModelId =
            selectedDisplayModel && "isCustom" in selectedDisplayModel
                ? selectedDisplayModel.modelId
                : undefined
        // Dev limit overrides reach the server with the next send; the composer uses the same ones.
        const devContextOverride = useActiveDevContextOverride()
        const devRingSettings = useDevContextRingSettings()
        const footerMode = useMessageFooterStore((state) => state.footerMode)
        // The thread is estimated only when it settles: not while a reply is generating (its messages
        // update every ~50ms, and its real count only arrives at the end) and never per keystroke.
        // Re-estimating an unanchored 1M-character thread costs ~40ms.
        // Outside a reply it reads the live messages, so the ring resolves in the same render as the
        // messages the route skeleton waits for. A switched-to thread is read once even mid-reply, so
        // the previous thread's count never carries over.
        const isGeneratingReply = status === "submitted" || status === "streaming"
        const [settled, setSettled] = useState({ threadId, messages })
        useEffect(() => {
            if (!isGeneratingReply || settled.threadId !== threadId)
                setSettled({ threadId, messages })
        }, [isGeneratingReply, messages, settled.threadId, threadId])
        const contextMessages =
            isGeneratingReply && settled.threadId === threadId ? settled.messages : messages
        const threadContext = useMemo(
            () =>
                estimateComposerThreadContext({
                    model: selectedSharedModel,
                    messages: contextMessages,
                    providerModelId,
                    hostedContextPolicy,
                    contextOverride: devContextOverride
                }),
            [
                selectedSharedModel,
                contextMessages,
                providerModelId,
                hostedContextPolicy,
                devContextOverride
            ]
        )
        // The draft is cheap (well under 1ms for 20k characters), so it stays live as the user types.
        const draftTokens = useMemo(
            () =>
                threadContext
                    ? estimateComposerDraftTokens({
                          family: threadContext.family,
                          modelId: selectedModel,
                          text: inputValue,
                          attachments: uploadedFiles,
                          tokenCounts: fileTokenCounts,
                          imageDimensions: fileImageDimensions
                      })
                    : 0,
            [
                threadContext,
                selectedModel,
                inputValue,
                uploadedFiles,
                fileTokenCounts,
                fileImageDimensions
            ]
        )
        const composerContextUsage = useMemo(
            () => combineComposerContextUsage(threadContext, draftTokens),
            [threadContext, draftTokens]
        )
        const openRouterByokEnabled =
            "openrouter" in userSettings.coreAIProviders &&
            userSettings.coreAIProviders.openrouter?.enabled === true
        const predictedByokContextRouting = useMemo(
            () =>
                predictComposerContextRouting({
                    model: selectedSharedModel,
                    usage: composerContextUsage,
                    openRouterByokEnabled
                }),
            [selectedSharedModel, composerContextUsage, openRouterByokEnabled]
        )
        const byokContextHint = resolveByokContextHint(predictedByokContextRouting)
        // Once the request can run on the user's own key, only the model's window can stop it.
        const runsOnOwnKey = useMemo(() => {
            if (openRouterByokEnabled) return true
            const displayModel = composerToolbar.selectedDisplayModel
            if (!displayModel) return false
            const currentProviders = {
                core: userSettings.coreAIProviders ?? {},
                custom: userSettings.customAIProviders ?? {}
            }
            return Boolean(
                getActiveRuntimeProvider(displayModel, currentProviders, sharedModels)?.isByok
            )
        }, [
            openRouterByokEnabled,
            composerToolbar.selectedDisplayModel,
            userSettings,
            sharedModels
        ])
        const isNewChatComposer = !threadId && messages.length === 0
        const contextRing = useMemo(
            () => resolveContextRing(composerContextUsage, runsOnOwnKey),
            [composerContextUsage, runsOnOwnKey]
        )
        const showContextRing = shouldShowContextRing({
            fraction: contextRing?.fraction ?? null,
            hasByokHint: Boolean(byokContextHint),
            nerdMode: footerMode !== "simple",
            isNewChat: isNewChatComposer,
            visibility: devRingSettings?.visibility,
            showFromPercent: devRingSettings?.showFromPercent
        })
        const contextRingLevels = devRingSettings?.levels ?? DEFAULT_CONTEXT_RING_LEVELS
        usePublishComposerContextDiagnostics(
            useMemo(
                () =>
                    composerContextUsage && contextRing
                        ? {
                              usage: composerContextUsage,
                              limitTokens: contextRing.limitTokens,
                              limitKind: contextRing.limitKind,
                              overrideActive: devContextOverride !== undefined
                          }
                        : null,
                [composerContextUsage, contextRing, devContextOverride]
            )
        )
        const handleModelSelectorOpenChange = useCallback(
            (open: boolean) => handleComposerOverlayOpenChange("model", open),
            [handleComposerOverlayOpenChange]
        )

        // Pinned in the touch pill, the pill eases the width and the label only crossfades.
        const renderModelSelector = (pinned: boolean) =>
            selectedModel ? (
                <ModelSelector
                    className={pinned ? "bg-transparent" : "hover:bg-glass-control-hover"}
                    easeLabelWidth={!pinned}
                    selectedModel={selectedModel}
                    onModelChange={setSelectedModel}
                    open={activeComposerOverlay === "model"}
                    onOpenChange={handleModelSelectorOpenChange}
                    shortcutTarget="composer"
                    telemetrySurface="composer"
                    tooltip="Select Model"
                    suppressTooltip={activeComposerOverlay !== null}
                    requiresNativePdf={requiresNativePdfForModelSelection}
                    byokContextHint={byokContextHint}
                />
            ) : null

        // The ring only grows and shrinks for changes made in view. Whatever it settles to while a
        // thread loads behind the skeleton, including the render that finishes loading, applies
        // instantly, so the reveal shows it in place rather than growing in.
        const [canAnimateContextRing, setCanAnimateContextRing] = useState(isThreadHydrated)
        useEffect(() => {
            setCanAnimateContextRing(isThreadHydrated)
        }, [isThreadHydrated])
        const contextRingTransition =
            canAnimateContextRing && isThreadHydrated ? composerShapeTransition : { duration: 0 }

        // Rendered in two toolbar slots (after reasoning when wide, before the overflow menu when
        // narrow); CSS shows one. It grows in from the gap so neighbours slide instead of jumping.
        const renderContextRing = (side: "start" | "end", visibilityClassName: string) => {
            const margin = side === "start" ? "marginLeft" : "marginRight"
            return (
                <AnimatePresence initial={false}>
                    {showContextRing && contextRing && (
                        <motion.div
                            key="context-ring"
                            initial={{ width: 0, opacity: 0, [margin]: -8 }}
                            animate={{ width: 32, opacity: 1, [margin]: 0 }}
                            exit={{ width: 0, opacity: 0, [margin]: -8 }}
                            transition={contextRingTransition}
                            className={cn(
                                "shrink-0 items-center overflow-hidden",
                                visibilityClassName
                            )}
                        >
                            <ContextUsageRing
                                usedTokens={contextRing.usedTokens}
                                limitTokens={contextRing.limitTokens}
                                levels={contextRingLevels}
                            />
                        </motion.div>
                    )}
                </AnimatePresence>
            )
        }

        // biome-ignore lint/correctness/useExhaustiveDependencies: Intent and expansion belong to the active draft session.
        useEffect(() => {
            setActiveIntent(null)
            setExpandedHeight(null)
            return revertIntentTool
        }, [draftSession, revertIntentTool])

        useEffect(() => {
            onInputActivityChange?.(isInputFocused && !isInputEmpty)
        }, [isInputEmpty, isInputFocused, onInputActivityChange])

        useEffect(
            () => () => {
                onInputActivityChange?.(false)
            },
            [onInputActivityChange]
        )

        useEffect(() => {
            onIntentChange?.(activeIntent)
            return () => onIntentChange?.(null)
        }, [activeIntent, onIntentChange])

        useEffect(() => {
            onRecordingChange?.(voiceState.isRecording)
            return () => onRecordingChange?.(false)
        }, [onRecordingChange, voiceState.isRecording])

        const handleVoiceButtonClick = () => {
            if (voiceState.isRecording) {
                stopRecording()
            } else if (!voiceInputEnabled) {
                handleSubmit()
            } else if (isInputEmpty && uploadedFiles.length === 0 && !isLoading) {
                startRecording()
            } else {
                handleSubmit()
            }
        }

        const isVoiceActive =
            voiceInputEnabled && (voiceState.isRecording || voiceState.isTranscribing)
        const showsVoiceStart = voiceInputEnabled && isInputEmpty && uploadedFiles.length === 0
        const primaryActionLabel = voiceState.isTranscribing
            ? "Transcribing"
            : voiceState.isRecording
              ? "Stop Recording"
              : isImageGenerationPending && !isLoading
                ? "Wait for image generation to finish"
                : showsVoiceStart && !isLoading
                  ? "Voice Input"
                  : isLoading
                    ? "Stop Generation"
                    : "Send Message"
        const primaryActionIcon =
            voiceState.isTranscribing || status === "submitted" ? (
                <Loader2 className="size-5 animate-spin" />
            ) : voiceState.isRecording || isLoading ? (
                <Square className="size-5 fill-current" />
            ) : showsVoiceStart ? (
                <Mic className="size-5" />
            ) : (
                <ArrowUp className="size-5" />
            )
        const primaryActionDisabled =
            status === "submitted" || uploading || voiceState.isTranscribing

        useImperativeHandle(
            ref,
            () => ({
                handleFileUpload,
                setValue: (value: string) => {
                    promptInputRef.current?.setValue(value)
                    setInputValue(value)
                },
                insertQuote: (selection: string) => {
                    const currentValue = promptInputRef.current?.getValue() || ""
                    const nextValue = appendQuotedSelection(currentValue, selection)

                    if (nextValue === currentValue) {
                        return
                    }

                    promptInputRef.current?.setValue(nextValue)
                    promptInputRef.current?.focus()
                    setInputValue(nextValue)
                },
                focus: () => promptInputRef.current?.focus()
            }),
            [handleFileUpload, setInputValue]
        )

        const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
            if (event.target.files) {
                const newFiles = Array.from(event.target.files)
                void handleFileUpload(newFiles)
                event.target.value = ""
            }
        }

        const handleRemoveFile = queue.remove
        const handleRemoveUploadingFile = (file: AttachmentJob) =>
            cancelAttachmentJob(draftSession, file.id)
        const pastedText = useComposerPaste(draftSession, {
            mode: "compose",
            queue,
            addFiles: handleFileUpload,
            canReferenceLongTextAttachments: modelSupportsFunctionCalling && codeExecutionAvailable,
            enableTools: (decision) => {
                if (decision.disposition === "url") releaseIntentTool("code_execution")
                const state = useModelStore.getState()
                const tools = getEnabledToolsForPastedText(decision, state.enabledTools)
                if (tools !== state.enabledTools) {
                    state.setConversationTools(tools)
                    toast.info("Code execution enabled for this long paste")
                }
            },
            appendText: (text) => {
                const value = mergePastedTextIntoDraft(draftSession.getState().text, text)
                setComposerText(draftSession, value)
                if (activeRef.current && activeSessionRef.current === draftSession) {
                    promptInputRef.current?.setValue(value)
                    promptInputRef.current?.focus()
                }
            }
        })
        const handlePaste = useCallback(
            (event: ClipboardEvent) => {
                if (!activeRef.current) return
                if (pastedText.paste(readComposerClipboard(event.clipboardData)))
                    event.preventDefault()
            },
            [pastedText.paste]
        )

        // Focusing opens the keyboard, which shifts the composer up; switching layouts before
        // that settles throws off the composer's layout animations.
        const isInputFocusSettled = useKeyboardSettledValue(isInputFocused, isTouchDevice)
        const isCompactTouchComposer =
            isTouchDevice &&
            !isNewChatComposer &&
            !isInputFocusSettled &&
            !isModelSelectorOpen &&
            !inputValue.trim() &&
            uploadedFiles.length === 0 &&
            localUploadingFiles.length === 0

        // Expanding is a desktop affordance for long drafts; phones keep the compact composer.
        const canExpand = !isTouchDevice && !isMobile
        const [lineCount, setLineCount] = useState(0)
        const [modelChipWidth, setModelChipWidth] = useState<number | null>(null)
        const measureModelChip = useCallback((node: HTMLDivElement | null) => {
            if (!node) return
            const measure = () => {
                // A hidden chat pane (content-visibility: hidden) reports 0; keep the last width
                // so swapping to Library and back does not re-render MultimodalInput twice.
                if (node.offsetWidth > 0) setModelChipWidth(node.offsetWidth)
            }
            measure()
            const observer = new ResizeObserver(measure)
            observer.observe(node)
            return () => observer.disconnect()
        }, [])
        // Unset until measured, which lets the pill size itself to the chip.
        const modelPillWidth = isCompactTouchComposer
            ? isImageModel
                ? 0
                : 44
            : selectedModel
              ? (modelChipWidth ?? undefined)
              : 0
        const [expandedHeight, setExpandedHeight] = useState<number | null>(null)
        const isExpanded = canExpand && expandedHeight !== null
        const showExpandControl =
            canExpand && !isVoiceActive && (isExpanded || lineCount >= COMPOSER_EXPAND_MIN_LINES)
        const anchor = expandAnchor ?? (isNewChatComposer ? "center" : "bottom")
        const measureExpandedHeight = useCallback(() => {
            const root = promptRootRef.current
            if (!root) return null
            const { top, bottom } = root.getBoundingClientRect()
            return getExpandedComposerHeight({
                anchor,
                top,
                bottom,
                viewportHeight: window.innerHeight,
                headerHeight: readRootLengthPx("--app-header-height")
            })
        }, [anchor])
        const toggleExpanded = () => {
            setExpandedHeight(isExpanded ? null : measureExpandedHeight())
            promptInputRef.current?.focus()
        }

        useEffect(() => {
            if (!canExpand) setExpandedHeight(null)
        }, [canExpand])

        useEffect(() => {
            if (!isExpanded) return
            const handleResize = () => setExpandedHeight(measureExpandedHeight())
            window.addEventListener("resize", handleResize)
            return () => window.removeEventListener("resize", handleResize)
        }, [isExpanded, measureExpandedHeight])

        useEffect(() => {
            onExpandedChange?.(isExpanded)
        }, [isExpanded, onExpandedChange])

        // A full tray would otherwise take new files out of sight as they're added.
        const attachmentTrayRef = useRef<HTMLDivElement>(null)
        const attachmentCount = extendedFiles.length + localUploadingFiles.length
        const previousAttachmentCountRef = useRef(attachmentCount)
        useEffect(() => {
            const wasAdded = attachmentCount > previousAttachmentCountRef.current
            previousAttachmentCountRef.current = attachmentCount
            if (!wasAdded) return
            const tray = attachmentTrayRef.current
            tray?.scrollTo({ top: tray.scrollHeight })
        }, [attachmentCount])

        useEffect(
            () => () => {
                onExpandedChange?.(false)
            },
            [onExpandedChange]
        )

        const loadWebTrends = useCallback(async () => {
            if (webTrendsLoaded || webTrendsLoading) return
            setWebTrendsLoading(true)

            try {
                const geo = resolveGoogleTrendsGeo(navigator.languages)
                const trends = await fetchWebTrendSuggestions(geo)
                setWebTrends(trends)
            } catch (error) {
                console.warn("[search-trends] Could not load live suggestions", error)
            } finally {
                setWebTrendsLoaded(true)
                setWebTrendsLoading(false)
            }
        }, [webTrendsLoaded, webTrendsLoading])

        const prepareIntent = useCallback(
            (intent: ComposerIntentId) => {
                const tool: AbilityId | undefined =
                    intent === "web"
                        ? "web_search"
                        : intent === "analysis"
                          ? "code_execution"
                          : undefined
                const state = useModelStore.getState()
                if (tool && !state.enabledTools.includes(tool)) {
                    // For this chat only: an intent isn't a change to the saved tool choices.
                    state.setConversationTools([...state.enabledTools, tool])
                    intentToolRef.current = tool
                }

                if (!promptInputRef.current?.getValue().trim()) {
                    const prompt = COMPOSER_INTENT_PREFIXES[intent]
                    promptInputRef.current?.setValue(prompt)
                    setInputValue(prompt)
                }
                setActiveIntent(intent)
                if (intent === "web") void loadWebTrends()
                promptInputRef.current?.focus()
            },
            [loadWebTrends, setInputValue]
        )

        const clearIntent = useCallback(() => {
            if (activeIntent) {
                const value = promptInputRef.current?.getValue() ?? ""
                if (value.trim() === COMPOSER_INTENT_PREFIXES[activeIntent].trim()) {
                    promptInputRef.current?.setValue("")
                    setInputValue("")
                }
            }
            revertIntentTool()
            setActiveIntent(null)
        }, [activeIntent, revertIntentTool, setInputValue])

        // Runs for the user's own edits only, so emptying the composer by hand drops the intent
        // while sending, which also empties it, doesn't.
        const handleDraftChange = (text: string) => {
            setInputValue(text)
            if (activeIntent && !text.trim() && !draftState.submitting) clearIntent()
        }

        const chooseIntentPrompt = useCallback(
            (prompt: string) => {
                promptInputRef.current?.setValue(prompt)
                setInputValue(prompt)
                promptInputRef.current?.focus()
            },
            [setInputValue]
        )

        const appendIntentPrompt = useCallback(
            (text: string) => {
                const currentValue = promptInputRef.current?.getValue() ?? ""
                const nextValue = `${currentValue.trimEnd()}${text}`
                promptInputRef.current?.setValue(nextValue)
                setInputValue(nextValue)
                promptInputRef.current?.focus()
            },
            [setInputValue]
        )

        const attachRecentGeneratedImage = useCallback(
            async (
                image: Pick<Doc<"generatedImages">, "_id" | "storageKey" | "prompt" | "aspectRatio">
            ) => {
                if (attachingImageKey) return
                setAttachingImageKey(image.storageKey)
                draftSession.setState((state) => ({ acquiring: state.acquiring + 1 }))

                try {
                    const response = await fetch(getGeneratedImageDirectUrl(image.storageKey))
                    if (!response.ok) throw new Error("Could not load that image")

                    const blob = await response.blob()
                    const mimeType = blob.type || "image/png"
                    const extension =
                        mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "png"
                    const file = new File(
                        [blob],
                        `silkscreen-reference-${Date.now()}.${extension}`,
                        {
                            type: mimeType,
                            lastModified: Date.now()
                        }
                    )

                    await handleFileUpload([file])
                    promptInputRef.current?.focus()
                } catch (error) {
                    console.error("Failed to attach recent generated image:", error)
                    toast.error(error instanceof Error ? error.message : "Failed to attach image")
                } finally {
                    setAttachingImageKey(undefined)
                    draftSession.setState((state) => ({
                        acquiring: Math.max(0, state.acquiring - 1)
                    }))
                }
            },
            [attachingImageKey, handleFileUpload, draftSession]
        )

        useEffect(() => {
            setIsClient(true)
        }, [])

        // Stays mounted while the user types: the guide empties itself but keeps its room, so the
        // centered composer doesn't move.
        const isIntentGuideVisible = showIntentShortcuts && isNewChatComposer && !isExpanded

        if (!isClient) return null

        return (
            <>
                <MultimodalInputActiveBridge
                    isActiveProp={isActive}
                    activeRef={activeRef}
                    activateDropTargetRef={activateDropTargetRef}
                    draftKey={draftKey}
                    draftSession={draftSession}
                    requiredTools={draftState.requiredTools}
                    threadId={threadId}
                    isClient={isClient}
                    isTouchDevice={isTouchDevice}
                    promptInputRef={promptInputRef}
                    handleFileUpload={handleFileUpload}
                    releaseIntentTool={releaseIntentTool}
                />
                <div
                    ref={composerViewportRef}
                    data-composer-expanded={isExpanded || undefined}
                    onFocusCapture={activateDropTarget}
                    onPointerDownCapture={activateDropTarget}
                    onBlurCapture={(event) => {
                        const nextTarget =
                            event.relatedTarget instanceof Element ? event.relatedTarget : null

                        if (
                            (nextTarget && event.currentTarget.contains(nextTarget)) ||
                            nextTarget?.closest(
                                '[data-radix-popper-content-wrapper], [data-slot="drawer-content"], [data-slot="dialog-content"]'
                            )
                        ) {
                            return
                        }

                        setIsInputFocused(false)
                    }}
                    className="@container w-full px-1"
                >
                    <ModelNudgeBanner
                        nudge={isExpanded ? null : modelNudge}
                        className={getChatWidthClass(chatWidthState.chatWidth)}
                    />
                    <PromptInput
                        ref={promptRootRef}
                        onSubmit={handleSubmit}
                        disableKeyboardSubmit={isTouchDevice}
                        invertSendNewlineBehavior={invertSendNewlineBehavior}
                        maxHeight={isExpanded ? "none" : 240}
                        className={cn(
                            "pointer-events-auto relative mx-auto w-full transition-[padding]",
                            COMPOSER_SHAPE_CLASS,
                            isCompactTouchComposer && "p-2",
                            isNewChatComposer && "rounded-[var(--radius-lg)]",
                            isExpanded && "flex flex-col",
                            getChatWidthClass(chatWidthState.chatWidth)
                        )}
                        style={isExpanded ? { height: expandedHeight ?? undefined } : undefined}
                    >
                        {showExpandControl && (
                            <PromptInputAction tooltip={isExpanded ? "Collapse" : "Expand"}>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={
                                        isExpanded ? "Collapse Composer" : "Expand Composer"
                                    }
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={toggleExpanded}
                                    className="absolute top-3 right-6 z-10 size-8 text-muted-foreground hover:bg-glass-control-hover hover:text-foreground"
                                    style={{ borderRadius: "var(--radius-md)" }}
                                >
                                    {isExpanded ? (
                                        <Minimize2 className="size-4" />
                                    ) : (
                                        <Maximize2 className="size-4" />
                                    )}
                                </Button>
                            </PromptInputAction>
                        )}
                        {(extendedFiles.length > 0 || localUploadingFiles.length > 0) && (
                            // Capped so the draft keeps its room; the half row shows there's more.
                            // The padding keeps the tiles' overhanging remove buttons unclipped.
                            <div
                                ref={attachmentTrayRef}
                                className="scrollbar-thin -mx-2 -mt-2 mb-3 flex max-h-36 shrink-0 flex-wrap gap-2 overflow-y-auto px-2 pt-2"
                            >
                                {extendedFiles.map((file) => (
                                    <DraftAttachmentTile
                                        key={file.key}
                                        file={file}
                                        content={fileContents[file.key]}
                                        onPreview={(preview) => {
                                            setDialogFile(preview)
                                            setDialogOpen(true)
                                        }}
                                        onRemove={() => void handleRemoveFile(file.key)}
                                        onShowText={() => void pastedText.showUploadedText(file)}
                                    />
                                ))}
                                {localUploadingFiles.map((job) => (
                                    <UploadingAttachmentTile
                                        key={job.id}
                                        job={job}
                                        onCancel={() => handleRemoveUploadingFile(job)}
                                        onShowText={() => pastedText.showUploadingText(job.id)}
                                    />
                                ))}
                            </div>
                        )}

                        <input
                            type="file"
                            multiple
                            onChange={handleFileChange}
                            className="hidden"
                            ref={uploadInputRef}
                            accept={getFileAcceptAttribute(modelSupportsVision)}
                        />

                        {/* Layout animation serves the touch-only compact mode; on desktop it would
                        stretch the text while the composer expands. */}
                        <motion.div
                            layout={!canExpand}
                            transition={composerShapeTransition}
                            className={cn(
                                "flex w-full items-start",
                                isCompactTouchComposer && "gap-1",
                                isExpanded && "min-h-0 flex-1 items-stretch"
                            )}
                        >
                            <AnimatePresence initial={false}>
                                {isCompactTouchComposer && !isImageModel && (
                                    <motion.div
                                        key="compact-attach-slot"
                                        aria-hidden="true"
                                        initial={{ width: 0 }}
                                        animate={{ width: 44 }}
                                        exit={{ width: 0 }}
                                        transition={composerShapeTransition}
                                        className="h-11 shrink-0"
                                    />
                                )}
                            </AnimatePresence>

                            <motion.div
                                layout={!canExpand}
                                transition={composerShapeTransition}
                                className="relative min-w-0 flex-1"
                            >
                                <PromptInputEditor
                                    ref={promptInputRef}
                                    value={inputValue}
                                    resetKey={draftKey}
                                    placeholder={
                                        isImageModel
                                            ? "Describe the image you want to generate..."
                                            : "Ask me anything..."
                                    }
                                    onChange={handleDraftChange}
                                    onPaste={handlePaste}
                                    onFocus={() => setIsInputFocused(true)}
                                    onLineCountChange={setLineCount}
                                    onKeyDown={(event) => {
                                        pastedText.notePasteKeys(event)
                                        if (isExpanded && event.key === "Escape") {
                                            event.preventDefault()
                                            setExpandedHeight(null)
                                        }
                                    }}
                                    className={cn(
                                        isCompactTouchComposer &&
                                            "h-11 overflow-hidden [--prompt-editor-min-height:2.75rem] md:[--prompt-editor-min-height:2.75rem] [&_.cm-line]:truncate",
                                        // Room for the expand control, which sits clear of the scrollbar; reserved so
                                        // text never reflows under it.
                                        canExpand &&
                                            "[--prompt-editor-padding:0.5rem_3.25rem_0.5rem_0.75rem]",
                                        isExpanded && "h-full [--prompt-editor-height:100%]",
                                        isVoiceActive && "invisible"
                                    )}
                                />
                                {isVoiceActive && (
                                    <motion.div
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                                        className="absolute inset-0"
                                    >
                                        <VoiceRecorder state={voiceState} className="h-full" />
                                    </motion.div>
                                )}
                            </motion.div>

                            <AnimatePresence initial={false}>
                                {isCompactTouchComposer && (
                                    <motion.div
                                        key="compact-primary-action-slot"
                                        aria-hidden="true"
                                        initial={{ width: 0 }}
                                        animate={{ width: 44 }}
                                        exit={{ width: 0 }}
                                        transition={composerShapeTransition}
                                        className="h-11 shrink-0"
                                    />
                                )}
                            </AnimatePresence>
                        </motion.div>

                        <AnimatePresence initial={false}>
                            {!isCompactTouchComposer && (
                                <motion.div
                                    key="expanded-toolbar"
                                    variants={toolbarVariants}
                                    initial="collapsed"
                                    animate="expanded"
                                    exit="collapsed"
                                    transition={composerShapeTransition}
                                    // Bottom-aligned so the row stays put while the toolbar opens above it.
                                    className="flex shrink-0 flex-col justify-end overflow-hidden"
                                >
                                    <PromptInputActions className="flex items-center gap-2 pt-2">
                                        {/* No layout animation here: each slot eases its own width, so
                                        neighbours slide in the real flow instead of being
                                        transformed into place. */}
                                        <div className="flex min-w-0 flex-1 items-center @3xl:gap-2 gap-1.5 overflow-hidden @3xl:overflow-visible">
                                            {/* Touch pins the model chip in a pill shared with the compact
                                            attach button, so the row only holds its place, easing with
                                            it so both move as one. Without a compact layout the chip is
                                            an ordinary chip in the row and its label eases the width. */}
                                            {selectedModel &&
                                                (isTouchDevice ? (
                                                    <div
                                                        aria-hidden="true"
                                                        className={cn(
                                                            "h-8 shrink-0 transition-[width] motion-reduce:transition-none",
                                                            COMPOSER_SHAPE_CLASS
                                                        )}
                                                        style={{
                                                            width: modelChipWidth ?? undefined
                                                        }}
                                                    />
                                                ) : (
                                                    renderModelSelector(false)
                                                ))}
                                            <motion.div
                                                variants={unfoldFromStartVariants}
                                                transition={composerShapeTransition}
                                                className="flex min-w-0 items-center @3xl:gap-2 gap-1.5"
                                            >
                                                <PersonaSelector
                                                    threadId={threadId}
                                                    open={activeComposerOverlay === "persona"}
                                                    onOpenChange={(open) =>
                                                        handleComposerOverlayOpenChange(
                                                            "persona",
                                                            open
                                                        )
                                                    }
                                                />

                                                <ComposerDesktopActions
                                                    state={composerToolbar}
                                                    threadId={threadId}
                                                    uploading={uploading}
                                                    onAttachClick={() =>
                                                        uploadInputRef.current?.click()
                                                    }
                                                    activeOverlay={activeComposerOverlay}
                                                    onOverlayOpenChange={
                                                        handleComposerOverlayOpenChange
                                                    }
                                                />
                                                {renderContextRing("start", "@3xl:flex hidden")}
                                            </motion.div>
                                        </div>

                                        <motion.div
                                            variants={unfoldFromEndVariants}
                                            transition={composerShapeTransition}
                                            className="flex shrink-0 items-center gap-2"
                                        >
                                            {renderContextRing("end", "@3xl:hidden flex")}
                                            <ComposerMobileMenu
                                                state={composerToolbar}
                                                threadId={threadId}
                                                onAttachClick={() =>
                                                    uploadInputRef.current?.click()
                                                }
                                                open={activeComposerOverlay === "mobile-menu"}
                                                onOpenChange={(open) =>
                                                    handleComposerOverlayOpenChange(
                                                        "mobile-menu",
                                                        open
                                                    )
                                                }
                                            />

                                            {/* The send button's place; it is pinned below. */}
                                            <div aria-hidden="true" className="size-8 shrink-0" />
                                        </motion.div>
                                    </PromptInputActions>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* One pill for the compact attach button and the toolbar's model chip, pinned
                        to the corner both use. It reshapes between them while their contents
                        crossfade, so neither appears from nowhere. Only touch has a compact layout. */}
                        {isTouchDevice && (
                            <div
                                className={cn(
                                    "absolute flex items-center overflow-hidden rounded-[var(--radius-md)] bg-glass-control transition-[width,height,left,bottom,opacity]",
                                    COMPOSER_SHAPE_CLASS,
                                    isCompactTouchComposer
                                        ? "bottom-2 left-2 h-11"
                                        : "bottom-3 left-3 h-8",
                                    modelPillWidth === 0 && "pointer-events-none opacity-0"
                                )}
                                style={{ width: modelPillWidth }}
                            >
                                {selectedModel && (
                                    <div
                                        ref={measureModelChip}
                                        inert={isCompactTouchComposer}
                                        className={cn(
                                            "w-max shrink-0 transition-opacity",
                                            isCompactTouchComposer
                                                ? COMPOSER_CONTENT_OUT_CLASS
                                                : COMPOSER_CONTENT_IN_CLASS
                                        )}
                                    >
                                        {renderModelSelector(true)}
                                    </div>
                                )}
                                {/* Fades on a wrapper: the button's own disabled opacity would override it. */}
                                <div
                                    inert={!isCompactTouchComposer}
                                    className={cn(
                                        "absolute inset-y-0 left-0 w-11 transition-opacity",
                                        isCompactTouchComposer
                                            ? COMPOSER_CONTENT_IN_CLASS
                                            : COMPOSER_CONTENT_OUT_CLASS
                                    )}
                                >
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Attach Files"
                                        onClick={() => uploadInputRef.current?.click()}
                                        disabled={uploading}
                                        className="size-full text-foreground hover:bg-glass-control-hover"
                                        style={{ borderRadius: "var(--radius-md)" }}
                                    >
                                        {uploading ? (
                                            <Loader2 className="size-4 animate-spin" />
                                        ) : (
                                            <Paperclip className="size-4 -rotate-45" />
                                        )}
                                    </Button>
                                </div>
                            </div>
                        )}

                        {/* One button for both layouts, pinned to the corner the compact row and the
                        toolbar share. It only resizes, so it can't drift or leave a copy behind
                        while the composer reshapes around it. */}
                        <PromptInputAction tooltip={primaryActionLabel}>
                            <Button
                                variant="default"
                                size="icon"
                                aria-label={primaryActionLabel}
                                className={cn(
                                    "absolute transition-[width,height,right,bottom]",
                                    COMPOSER_SHAPE_CLASS,
                                    isCompactTouchComposer
                                        ? "right-2 bottom-2 size-11"
                                        : "right-3 bottom-3 size-8"
                                )}
                                style={{ borderRadius: "var(--radius-md)" }}
                                disabled={primaryActionDisabled}
                                onClick={handleVoiceButtonClick}
                                type="submit"
                            >
                                {primaryActionIcon}
                            </Button>
                        </PromptInputAction>
                    </PromptInput>

                    {isIntentGuideVisible ? (
                        <div
                            className={cn(
                                "mx-auto w-full",
                                getChatWidthClass(chatWidthState.chatWidth)
                            )}
                        >
                            <IntentGuide
                                stage={intentGuideStage}
                                // Until the model list is in, show the full list: a row that
                                // drops once capabilities are known moves far less than three
                                // rows arriving late and pushing the hero up.
                                availability={
                                    isSharedModelsPending
                                        ? { image: true, web: true, analysis: true }
                                        : {
                                              image:
                                                  modelSupportsVision &&
                                                  modelSupportsFunctionCalling,
                                              web:
                                                  modelSupportsFunctionCalling &&
                                                  composerToolbar.webSearchAvailable,
                                              analysis:
                                                  modelSupportsFunctionCalling &&
                                                  codeExecutionAvailable
                                          }
                                }
                                attachments={uploadedFiles}
                                recentImages={recentGeneratedImages.results.slice(0, 6)}
                                attachingImageKey={attachingImageKey}
                                webTrends={webTrends}
                                webTrendsLoading={webTrendsLoading}
                                onSelectIntent={prepareIntent}
                                onClearIntent={clearIntent}
                                onChoosePrompt={chooseIntentPrompt}
                                onAppendPrompt={appendIntentPrompt}
                                onUpload={() => uploadInputRef.current?.click()}
                                onChooseRecentImage={attachRecentGeneratedImage}
                                temporaryChatRow={
                                    showTemporaryChatOption ? <TemporaryChatStarterRow /> : null
                                }
                            />
                        </div>
                    ) : (
                        // Personas skip the starter list, but can still start a temporary chat.
                        showTemporaryChatOption &&
                        isNewChatComposer &&
                        !isExpanded && (
                            <div
                                className={cn(
                                    "mx-auto mt-3 w-full px-2",
                                    getChatWidthClass(chatWidthState.chatWidth)
                                )}
                            >
                                <TemporaryChatStarterRow />
                            </div>
                        )
                    )}
                </div>

                <AttachmentPreviewDialog
                    file={dialogFile}
                    open={dialogOpen}
                    onOpenChange={(open) => {
                        setDialogOpen(open)
                        if (!open) {
                            setTimeout(() => setDialogFile(null), 150)
                        }
                    }}
                />
            </>
        )
    })
)
