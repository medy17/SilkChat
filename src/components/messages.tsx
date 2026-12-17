import { getRetryTargetAssistantConfig, type GenerationConfig } from "@/lib/assistant-config"
import { EditableMessage } from "./composer/message-editor"
import type { useChatIntegration } from "@/hooks/use-chat-integration"
import { useMessageRenderFingerprints } from "@/hooks/use-message-render-fingerprints"
import { KEYBOARD_RESIZE_WAIT_MS } from "@/hooks/use-keyboard-settled-value"
import { isTouchDevice } from "@/hooks/use-touch-device"
import { MessageEditContent } from "@/components/message-edit-content"
import type { AssistantConfigOverride } from "@/lib/assistant-config"
import {
    hasPdfAttachmentInMessages,
    hasVisionImageAttachmentInMessages
} from "@/lib/attachment-support"
import { isLargePasteMediaType } from "@/lib/attachment-tile"
import { getToolFailureAttempt, getToolFailureAttempts } from "@/lib/blocked-tool-attempt"
import { useChatStore } from "@/lib/chat-store"
import {
    CHAT_SCROLL_CONFIG,
    type ProgrammaticScrollRange,
    canArmForVisibleResponse,
    classifyScrollEvent,
    computeRetryPinSpacePx,
    computeSendScrollPlan,
    createResponseAutoScrollController,
    isAdoptedNewThreadTransition,
    isScrollInterruptionKey,
    shouldShowTypingLoader
} from "@/lib/chat-scroll"
import { createJumpToBottomIntent } from "@/lib/jump-to-bottom-intent"
import {
    SEND_BUBBLE_ENTRANCE_DURATION_MS,
    SEND_SCROLL_CONFIG,
    SEND_SCROLL_CSS_EASING,
    createSendScrollAnimation,
    getSendScrollDurationMs,
    resolveSendScrollStartOffset
} from "@/lib/send-scroll-animation"
import { SEND_HANDOFF_CONFIG, playSendHandoff, takeSendHandoffSource } from "@/lib/send-handoff"
import { getChatWidthClass, useChatWidthStore } from "@/lib/chat-width-store"
import { readRootLengthPx } from "@/lib/composer-expand"
import { getFileTypeInfo } from "@/lib/file_constants"
import { playResponseCompleteHaptic, playResponseStartHaptic } from "@/lib/haptics"
import { getMessageCodeExecutions } from "@/lib/message-code-executions"
import { getMessageComputerRuns } from "@/lib/message-computer-runs"
import type { AssistantMessageMetadata } from "@/lib/message-footer-stats"
import { useMessageFooterStore } from "@/lib/message-footer-store"
import { getVirtualizedMessageCount, shouldVirtualizeMessageList } from "@/lib/message-list-mode"
import { getInlinePartKeys, getMessagePartKey } from "@/lib/message-part-keys"
import { getMessageReasoningDetails } from "@/lib/message-reasoning"
import {
    getMessageFooterMetadataKey,
    getMessageRenderFingerprint
} from "@/lib/message-render-fingerprint"
import { getMessageWebSearches, getMessageImageSearches } from "@/lib/message-web-searches"
import { collectKnownVideos } from "@/lib/video-references"
import { formatQuotedSelection } from "@/lib/quote-selection"
import {
    SELECTION_TOOLBAR_HEIGHT_PX,
    type SelectionToolbarPosition,
    getSelectionToolbarPosition
} from "@/lib/selection-toolbar-position"
import { FloatingSelectionToolbar } from "./selection-toolbar"
import { resolvePublicFileUrl } from "@/lib/r2-public-url"
import { isTabularTextFile } from "@/lib/tabular-file-preview"
import { cn, downloadUrl } from "@/lib/utils"
import type { FileUIPart, Tool, UIMessage, UIToolInvocation } from "ai"
import {
    Code,
    Download,
    FileText,
    FileType,
    FileType2,
    Image as ImageIcon,
    Quote,
    X
} from "lucide-react"
import {
    type MouseEvent as ReactMouseEvent,
    forwardRef,
    memo,
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState
} from "react"
import { toast } from "sonner"
import { Virtualizer, type VirtualizerHandle } from "virtua"
import { AttachmentTile } from "./attachment-tile"
import { ChatActions } from "./chat-actions"
import { ChatErrorNotice } from "./chat-error-notice"
import { KnownVideosContext } from "./video-embed"
import { VisualSelectionContext } from "./visual-references"
import type { VisualSelection } from "@/lib/visual-selections"
import { MemoizedMarkdown } from "./memoized-markdown"
import { MESSAGE_MARKDOWN_CLASS, USER_MESSAGE_BUBBLE_CLASS } from "./message-presentation"
import { RoleplayPortraitAssignmentRenderer } from "./renderers/roleplay-portrait-assignment"
import { SkillLoaderRenderer } from "./renderers/skill-loader"
import { PdfFilePreview } from "./pdf-file-preview"
import { Reasoning, ReasoningContent, ReasoningTrigger } from "./reasoning"
import { BlockedToolCard } from "./renderers/blocked-tool-card"
import { CodeExecutionGroupRenderer } from "./renderers/code-execution-group"
import { ComputerRequestCard, ComputerRunCard } from "./renderers/computer-card"
import { GenericToolRenderer } from "./renderers/generic-tool"
import { ImageGenerationToolRenderer } from "./renderers/image-generation-ui"
import { MemoryRetrievalToolRenderer } from "./renderers/memory-retrieval-tool"
import { MemoryToolRenderer } from "./renderers/memory-tool"
import { NativeChartToolRenderer } from "./renderers/native-chart-tool"
import { NativeNetworkToolRenderer } from "./renderers/native-network-tool"
import { LegacyWorkspaceCard } from "./renderers/legacy-workspace-card"
import { WebSearchGroupRenderer } from "./renderers/web-search-ui"
import { TabularFilePreview } from "./tabular-file-preview"
import { Button } from "./ui/button"
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog"
import { Loader } from "./ui/loader"

const extractFileName = (url: string) => {
    if (url.startsWith("data:")) return "Inline file"

    const match = url.match(/[?&]key=([^&]+)/)
    const key = match?.[1] ? decodeURIComponent(match[1]) : url
    const extracted = key.startsWith("attachments/")
        ? (key.split("/").pop() ?? "")
        : (key.split("/").pop() ?? "")
    return extracted.length > 51 ? extracted.slice(51) : extracted
}

const getFileIcon = (part: { url: string; filename?: string; mediaType?: string }) => {
    if (isLargePasteMediaType(part.mediaType)) {
        return <FileText className="size-4 text-primary" />
    }

    const resolvedFileName = part.filename || extractFileName(part.url)
    const { isImage, isCode, isPdf } = getFileTypeInfo(resolvedFileName, part.mediaType)

    if (isImage) return <ImageIcon className="size-4 text-blue-500" />
    if (isCode) return <Code className="size-4 text-green-500" />
    if (isPdf) return <FileType2 className="size-4 text-gray-500" />
    return <FileType className="size-4 text-gray-500" />
}

const FileAttachment = memo(
    ({
        part,
        onPreview
    }: {
        part: { url: string; filename?: string; mediaType?: string }
        onPreview?: () => void
    }) => {
        const extractedFileName = extractFileName(part.url)
        const fileName = part.filename || extractedFileName
        const { isImage } = getFileTypeInfo(fileName, part.mediaType)
        const isLargePaste = isLargePasteMediaType(part.mediaType)
        const [imageError, setImageError] = useState(false)

        const handleInteraction = () => {
            if (onPreview) {
                onPreview()
            }
        }

        const handleKeyDown = (e: React.KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                handleInteraction()
            }
        }

        const handleImageError = () => {
            setImageError(true)
        }

        if (isImage) {
            if (imageError) {
                return (
                    <div className="group relative flex w-full max-w-md items-center justify-center rounded-lg border border-destructive/50 bg-destructive/10 p-8 transition-colors">
                        <div className="text-center">
                            <ImageIcon className="mx-auto mb-2 h-12 w-12 text-destructive/70" />
                            <p className="font-medium text-destructive text-sm">
                                Image unavailable
                            </p>
                            <p className="mt-1 text-muted-foreground text-xs">
                                File may have been deleted
                            </p>
                            {fileName !== "Unknown file" && (
                                <p className="mt-1 text-muted-foreground text-xs">{fileName}</p>
                            )}
                        </div>
                    </div>
                )
            }

            return (
                <img
                    src={resolvePublicFileUrl(part.url)}
                    alt={fileName}
                    className="w-full max-w-md cursor-pointer rounded-lg object-contain transition-opacity hover:opacity-90"
                    onClick={handleInteraction}
                    onKeyDown={handleKeyDown}
                    onError={handleImageError}
                    tabIndex={onPreview ? 0 : -1}
                    role={onPreview ? "button" : undefined}
                />
            )
        }

        return (
            <AttachmentTile
                fileName={fileName}
                kind={isLargePaste ? "large-paste" : "attachment"}
                icon={getFileIcon(part)}
                onClick={onPreview ? handleInteraction : undefined}
            />
        )
    }
)
FileAttachment.displayName = "FileAttachment"

// Compact, single-row attachment tile used when a message carries more than one
// file. Mirrors the edit composer's collapsed previews so a multi-image message
// doesn't balloon the bubble height (and appear to "vanish" above the fold).
const CompactAttachment = memo(
    ({
        part,
        onPreview
    }: {
        part: { url: string; filename?: string; mediaType?: string }
        onPreview?: () => void
    }) => {
        const fileName = part.filename || extractFileName(part.url)
        const { isImage } = getFileTypeInfo(fileName, part.mediaType)
        const isLargePaste = isLargePasteMediaType(part.mediaType)
        const [imageError, setImageError] = useState(false)

        const showImage = isImage && !imageError

        if (!showImage) {
            return (
                <AttachmentTile
                    fileName={fileName}
                    kind={isLargePaste ? "large-paste" : "attachment"}
                    detail={isImage ? "Unavailable" : undefined}
                    icon={
                        isImage ? (
                            <ImageIcon className="size-4 text-muted-foreground" />
                        ) : (
                            getFileIcon(part)
                        )
                    }
                    onClick={() => onPreview?.()}
                    className="h-12"
                />
            )
        }

        return (
            <button
                type="button"
                onClick={() => onPreview?.()}
                title={fileName}
                className={cn(
                    "group relative flex h-12 shrink-0 items-center justify-center overflow-hidden border-2 border-border bg-secondary/50 transition-all hover:bg-secondary/80",
                    showImage ? "w-12 p-0" : "min-w-12 max-w-52 px-3"
                )}
                style={{ borderRadius: "var(--radius)" }}
            >
                {showImage ? (
                    <img
                        src={resolvePublicFileUrl(part.url)}
                        alt={fileName}
                        className="h-full w-full object-cover"
                        style={{ borderRadius: "calc(var(--radius) - 2px)" }}
                        onError={() => setImageError(true)}
                    />
                ) : null}
            </button>
        )
    }
)
CompactAttachment.displayName = "CompactAttachment"

const PartsRenderer = memo(
    ({
        part,
        markdown,
        id,
        threadId,
        sharedThreadId,
        messageId,
        onFilePreview,
        onSwitchModel,
        onRetryError,
        isStreaming,
        readOnly = false
    }: {
        part: UIMessage["parts"][number]
        markdown: boolean
        id: string
        threadId?: string
        sharedThreadId?: string
        messageId: string
        onFilePreview?: (part: { url: string; filename?: string; mediaType?: string }) => void
        onSwitchModel?: (modelId: string) => void
        onRetryError?: () => void
        isStreaming?: boolean
        readOnly?: boolean
    }) => {
        switch (part.type) {
            case "data-context-error": {
                const errorPart = part as {
                    data: {
                        code: string
                        message: string
                        detail?: unknown
                    }
                }
                return (
                    <div className="not-prose my-3">
                        <ChatErrorNotice
                            error={
                                new Error(
                                    JSON.stringify({
                                        code: errorPart.data.code,
                                        message: errorPart.data.message,
                                        detail: errorPart.data.detail
                                    })
                                )
                            }
                            onSwitchModel={onSwitchModel}
                            onRetry={onRetryError}
                        />
                    </div>
                )
            }
            case "text":
                return markdown ? (
                    <MemoizedMarkdown content={part.text} isAnimating={isStreaming} />
                ) : (
                    <div>
                        {part.text.split("\n").map((line, index) => (
                            <div key={index}>{line}</div>
                        ))}
                    </div>
                )
            case "reasoning": {
                const hasReasoningContent = part.text && part.text.trim() !== ""
                const isReasoningStreaming = isStreaming && part.state !== "done"

                return (
                    <Reasoning className="mb-6" isStreaming={isReasoningStreaming}>
                        <ReasoningTrigger className="mb-4">Reasoning</ReasoningTrigger>
                        <ReasoningContent
                            markdown={markdown}
                            isAnimating={isReasoningStreaming}
                            className="rounded-lg border bg-muted/50"
                            contentClassName={REASONING_MARKDOWN_CLASS}
                        >
                            {hasReasoningContent ? part.text : ""}
                        </ReasoningContent>
                    </Reasoning>
                )
            }
            case "tool-request_computer":
                return (
                    <ComputerRequestCard
                        toolInvocation={part as UIToolInvocation<Tool>}
                        threadId={threadId}
                        messageId={messageId}
                    />
                )
            case "tool-request_persistent_sandbox":
                return <LegacyWorkspaceCard toolInvocation={part as UIToolInvocation<Tool>} />
            case "tool-load_skill":
                return <SkillLoaderRenderer toolInvocation={part as UIToolInvocation<Tool>} />
            case "tool-assign_roleplay_portrait":
                return (
                    <RoleplayPortraitAssignmentRenderer
                        toolInvocation={part as UIToolInvocation<Tool>}
                    />
                )
            case "tool-search_memories":
                return <MemoryRetrievalToolRenderer toolInvocation={part} mode="search" />
            case "tool-get_memory_profile":
                return <MemoryRetrievalToolRenderer toolInvocation={part} mode="profile" />
            case "tool-image_generation":
                return <ImageGenerationToolRenderer toolInvocation={part} readOnly={readOnly} />
            case "tool-render_chart":
                return <NativeChartToolRenderer toolInvocation={part} />
            case "tool-render_network":
                return <NativeNetworkToolRenderer toolInvocation={part} />
            case "tool-prepareImageGeneration":
                return (
                    <ImageGenerationToolRenderer
                        toolInvocation={part}
                        threadId={threadId}
                        sharedThreadId={sharedThreadId}
                        messageId={messageId}
                        readOnly={readOnly}
                    />
                )
            case "tool-add_memory":
            case "tool-update_memory":
            case "tool-forget_memory":
                return (
                    <MemoryToolRenderer
                        toolInvocation={part}
                        threadId={threadId}
                        messageId={messageId}
                    />
                )
            case "dynamic-tool":
                return (
                    <GenericToolRenderer
                        toolInvocation={part as UIToolInvocation<Tool>}
                        toolName={part.toolName}
                    />
                )
            case "file":
                return <FileAttachment part={part} onPreview={() => onFilePreview?.(part)} />
        }
    }
)
PartsRenderer.displayName = "PartsRenderer"

const MESSAGE_EDIT_ANIMATION_OPTIONS = {
    duration: 240,
    easing: "cubic-bezier(0, 0, 0.58, 1)"
}

// A viewport this much shorter than before the edit still has the keyboard up.
const KEYBOARD_MIN_HEIGHT_PX = 100

function isKeyboardUp(keyboardFreeHeight: number | null) {
    return (
        keyboardFreeHeight !== null &&
        isTouchDevice() &&
        window.innerHeight < keyboardFreeHeight - KEYBOARD_MIN_HEIGHT_PX
    )
}

// A frozen, inert copy of the editor's controls row. It keeps the editor's container
// width and control tints, which come from the editor's root rather than the row,
// and remembers how far below the top of the shell the row sat.
function snapshotEditControls(controls: HTMLElement, shell: HTMLElement) {
    const rect = controls.getBoundingClientRect()
    const styles = getComputedStyle(controls)
    const snapshot = document.createElement("div")
    snapshot.inert = true
    snapshot.setAttribute("aria-hidden", "true")
    snapshot.style.width = `${rect.width}px`
    snapshot.style.height = `${rect.height}px`
    snapshot.style.overflow = "hidden"
    snapshot.style.containerType = "inline-size"
    snapshot.style.pointerEvents = "none"
    for (const property of ["--glass-control", "--glass-control-hover"]) {
        snapshot.style.setProperty(property, styles.getPropertyValue(property))
    }
    const row = controls.cloneNode(true) as HTMLElement
    row.removeAttribute("data-edit-controls")
    snapshot.append(row)
    return { element: snapshot, offsetTop: rect.top - shell.getBoundingClientRect().top }
}

// Calls `onClosed` once the viewport is back to its keyboard-free height, or after a
// wait for a resize that may never come. Returns a function that stops waiting.
function onceKeyboardCloses(keyboardFreeHeight: number, onClosed: () => void) {
    if (!isKeyboardUp(keyboardFreeHeight)) {
        onClosed()
        return () => undefined
    }
    const onResize = () => {
        if (!isKeyboardUp(keyboardFreeHeight)) finish()
    }
    const timer = window.setTimeout(() => finish(), KEYBOARD_RESIZE_WAIT_MS)
    const stop = () => {
        window.clearTimeout(timer)
        window.removeEventListener("resize", onResize)
    }
    const finish = () => {
        stop()
        onClosed()
    }
    window.addEventListener("resize", onResize)
    return stop
}

const MESSAGE_VIRTUALIZER_BUFFER = 700
const MESSAGE_VIRTUALIZER_ITEM_SIZE = 208
// Keep the bottom tail of direct-rendered messages immediately laid out so initial
// scroll-to-bottom, send glides, and streaming measurements always see true heights.
const DEFERRED_TAIL_ROW_COUNT = 4
const BOTTOM_SCROLL_THRESHOLD_PX = 4
// A trip to the bottom glides at most this many screens; anything further jumps first.
const BOTTOM_TRIP_GLIDE_SCREENS = 2
// Quiet time after the last scroll before a trip checks where it landed.
const BOTTOM_TRIP_SETTLE_MS = 150
// Height can keep changing as rows measure; past this many fixes, stop chasing.
const BOTTOM_TRIP_MAX_CORRECTIONS = 3
const SCROLL_IDLE_DELAY_MS = 2_000
const ACCORDION_SCROLL_FOLLOW_PAUSE_MS = 200
const PROGRAMMATIC_SCROLL_WINDOW_MS = 120
const REASONING_MARKDOWN_CLASS =
    "prose max-w-none prose-pre:bg-transparent p-4 prose-pre:p-0 [font-weight:450] prose-headings:font-semibold prose-strong:font-medium prose-pre:text-foreground leading-7 [&_.ignore-pre-bg>div]:bg-transparent [&_pre>div]:border-0.5 [&_pre>div]:border-border [&_pre>div]:bg-background"

type PreviewFile = {
    url: string
    filename?: string
    mediaType?: string
}

type QuoteSelectionState = SelectionToolbarPosition & {
    selection: string
}

type MessageRowProps = {
    message: UIMessage
    initialConfig?: ReturnType<typeof getRetryTargetAssistantConfig>
    renderFingerprint: string
    liveRenderFingerprint?: string
    footerMetadataKey?: string
    isStreamingMessage: boolean
    isEditing: boolean
    isFirstMessage: boolean
    hasActiveTarget: boolean
    retryMessage?: UIMessage
    onRetry?: (message: UIMessage, configOverride?: AssistantConfigOverride) => void
    onSwitchModel?: (modelId: string) => void
    onBranch?: (message: UIMessage) => void
    onEdit?: (message: UIMessage) => void
    onSaveEdit: (
        newContent: string,
        remainingFileParts?: FileUIPart[],
        deletedUrls?: string[],
        config?: GenerationConfig
    ) => Promise<boolean>
    onCancelEdit: () => void
    onFilePreview: (part: PreviewFile) => void
    requiresVisionForModelSelection: boolean
    requiresNativePdfForModelSelection: boolean
    threadId?: string
    folderId?: string
    sharedThreadId?: string
    copyOnlyActions?: boolean
    containContent?: boolean
    deferOffscreenContent?: boolean
}

const MessageRowComponent = ({
    message,
    initialConfig,
    isStreamingMessage,
    isEditing,
    isFirstMessage,
    hasActiveTarget,
    retryMessage,
    onRetry,
    onSwitchModel,
    onBranch,
    onEdit,
    onSaveEdit,
    onCancelEdit,
    onFilePreview,
    requiresVisionForModelSelection,
    requiresNativePdfForModelSelection,
    threadId,
    folderId,
    sharedThreadId,
    copyOnlyActions,
    containContent = false,
    deferOffscreenContent = false
}: MessageRowProps) => {
    const hapticStreamActiveRef = useRef(false)
    const responseStartHapticPlayedRef = useRef(false)
    const reasoning = getMessageReasoningDetails(message)
    const executions = getMessageCodeExecutions(message)
    const codeExecutions = executions.filter((execution) => execution.kind === "code")
    const mathExecutions = executions.filter((execution) => execution.kind === "math")
    const computerRuns = getMessageComputerRuns(message)
    const webSearches = getMessageWebSearches(message)
    const imageSearches = getMessageImageSearches(message)
    const toolFailureAttempts = getToolFailureAttempts(message)
    const hasResponseText = message.parts.some(
        (part) => part.type === "text" && part.text.trim() !== ""
    )

    useEffect(() => {
        if (message.role !== "assistant") return

        if (isStreamingMessage) {
            hapticStreamActiveRef.current = true
            if (hasResponseText && !responseStartHapticPlayedRef.current) {
                responseStartHapticPlayedRef.current = true
                playResponseStartHaptic()
            }
            return
        }

        if (hapticStreamActiveRef.current) {
            hapticStreamActiveRef.current = false
            if (responseStartHapticPlayedRef.current) {
                responseStartHapticPlayedRef.current = false
                playResponseCompleteHaptic()
            }
        }
    }, [hasResponseText, isStreamingMessage, message.role])

    const groupedToolOrder = [
        ...message.parts.flatMap((part, firstPartIndex) =>
            part.type === "tool-load_skill"
                ? [{ type: "skill-load" as const, firstPartIndex, part }]
                : []
        ),
        ...(toolFailureAttempts.length > 0
            ? [
                  {
                      type: "blocked-tools" as const,
                      firstPartIndex: message.parts.findIndex((part) =>
                          Boolean(getToolFailureAttempt(part))
                      )
                  }
              ]
            : []),
        ...(codeExecutions.length > 0
            ? [
                  {
                      type: "code-execution" as const,
                      firstPartIndex: message.parts.findIndex(
                          (part) => part.type === "tool-execute_code"
                      )
                  }
              ]
            : []),
        ...(computerRuns.length > 0
            ? [
                  {
                      type: "computer" as const,
                      firstPartIndex: message.parts.findIndex(
                          (part) => part.type === "tool-computer_run"
                      )
                  }
              ]
            : []),
        ...(mathExecutions.length > 0
            ? [
                  {
                      type: "math-kit" as const,
                      firstPartIndex: message.parts.findIndex(
                          (part) => part.type === "tool-execute_math"
                      )
                  }
              ]
            : []),
        ...(imageSearches.length > 0
            ? [
                  {
                      type: "image-search" as const,
                      firstPartIndex: message.parts.findIndex(
                          (part) => part.type === "tool-image_search"
                      )
                  }
              ]
            : []),
        ...(webSearches.length > 0
            ? [
                  {
                      type: "web-search" as const,
                      firstPartIndex: message.parts.findIndex(
                          (part) => part.type === "tool-web_search"
                      )
                  }
              ]
            : [])
    ].sort((left, right) => left.firstPartIndex - right.firstPartIndex)
    const inlineParts = message.parts.filter((part) => {
        if (getToolFailureAttempt(part)) return false
        return (
            part.type !== "step-start" &&
            part.type !== "file" &&
            part.type !== "reasoning" &&
            part.type !== "tool-execute_code" &&
            part.type !== "tool-execute_math" &&
            part.type !== "tool-computer_run" &&
            part.type !== "tool-web_search" &&
            part.type !== "tool-image_search" &&
            part.type !== "tool-load_skill"
        )
    })
    const inlinePartKeys = getInlinePartKeys(message.id, inlineParts)
    const fileParts = message.parts.filter((part) => part.type === "file")
    const cancelEditRequestRef = useRef<(() => void) | null>(null)
    const bubbleRef = useRef<HTMLDivElement>(null)
    const contentRef = useRef<HTMLDivElement>(null)
    const contentAnimationRef = useRef<Animation | null>(null)
    const contentViewportAnimationRef = useRef<Animation | null>(null)
    const bubbleAnimationRef = useRef<Animation | null>(null)
    const controlsAnimationRef = useRef<Animation | null>(null)
    const bubbleRectRef = useRef<{ width: number; height: number; padding: string } | null>(null)
    // Viewport height when the edit began, before its keyboard opened.
    const keyboardFreeHeightRef = useRef<number | null>(null)
    // Closing the editor drops the on-screen keyboard, and Chrome holds page frames
    // while the viewport resizes, so a collapse started now would twitch, freeze,
    // then jump. The editor stays on screen, controls and all, until the keyboard
    // is down. Decided during render so the editor never unmounts in between.
    const [editorHeld, setEditorHeld] = useState(false)
    const [lastIsEditing, setLastIsEditing] = useState(isEditing)
    if (lastIsEditing !== isEditing) {
        setLastIsEditing(isEditing)
        setEditorHeld(!isEditing && isKeyboardUp(keyboardFreeHeightRef.current))
    }
    const showEditor = isEditing || editorHeld
    const prevShowEditorRef = useRef(showEditor)
    // The editor's controls row as it looked when the edit closed. The editor
    // unmounts as the collapse starts, so this copy folds away in its place.
    const controlsSnapshotRef = useRef<ReturnType<typeof snapshotEditControls> | null>(null)

    const captureCurrentBubbleLayout = useCallback(() => {
        const element = bubbleRef.current
        if (!element) return

        const rect = element.getBoundingClientRect()

        bubbleRectRef.current = {
            width: rect.width,
            height: rect.height,
            padding: getComputedStyle(element).padding
        }
        const controls = element.querySelector<HTMLElement>("[data-edit-controls]")
        controlsSnapshotRef.current = controls ? snapshotEditControls(controls, element) : null
        // Reserve the current space before React swaps rendered markdown for
        // raw text (or vice versa). A snapshot alone cannot prevent scroll clamping.
        element.style.height = `${rect.height}px`
    }, [])

    const handleStartEdit = useCallback(
        (selectedMessage: UIMessage) => {
            // The credit summary request used to cause a post-mount rerender that
            // refreshed these coordinates by accident. Capture them at the actual
            // interaction boundary so the first edit is independent of fetch timing.
            captureCurrentBubbleLayout()
            keyboardFreeHeightRef.current = window.innerHeight
            onEdit?.(selectedMessage)
        },
        [captureCurrentBubbleLayout, onEdit]
    )

    const handleSaveEdit = useCallback(
        (
            newContent: string,
            remainingFileParts?: FileUIPart[],
            deletedUrls?: string[],
            config?: GenerationConfig
        ) => {
            captureCurrentBubbleLayout()
            return onSaveEdit(newContent, remainingFileParts, deletedUrls, config)
        },
        [captureCurrentBubbleLayout, onSaveEdit]
    )

    const handleCancelEdit = useCallback(() => {
        captureCurrentBubbleLayout()
        onCancelEdit()
    }, [captureCurrentBubbleLayout, onCancelEdit])

    // Measure the complete destination before starting any child animations.
    // Animate the shell, holding content at its final width so markdown/math
    // does not reflow at every intermediate shell width.
    useLayoutEffect(() => {
        if (message.role !== "user") return

        const element = bubbleRef.current
        if (!element) return

        const editingChanged = prevShowEditorRef.current !== showEditor
        if (!editingChanged) {
            // An edit reopened while its editor was still held never changes shape,
            // so nothing else releases the space reserved for the collapse.
            if (isEditing && !bubbleAnimationRef.current) element.style.removeProperty("height")
            return
        }

        contentAnimationRef.current?.cancel()
        contentViewportAnimationRef.current?.cancel()
        bubbleAnimationRef.current?.cancel()
        controlsAnimationRef.current?.cancel()
        const rect = element.getBoundingClientRect()
        const content = contentRef.current
        const contentRect = content?.getBoundingClientRect()
        const contentWidth = contentRect?.width
        const controls = element.querySelector<HTMLElement>("[data-edit-controls]")
        const controlsHeight = controls?.getBoundingClientRect().height
        const nextWidth = rect.width
        // The shell still holds its previous height. Measure natural content at
        // the destination width without briefly collapsing the document.
        const shellStyle = getComputedStyle(element)
        const nextHeight = contentRect
            ? contentRect.height +
              parseFloat(shellStyle.paddingTop) +
              parseFloat(shellStyle.paddingBottom) +
              parseFloat(shellStyle.borderTopWidth) +
              parseFloat(shellStyle.borderBottomWidth)
            : rect.height
        const prevRect = bubbleRectRef.current
        const controlsSnapshot = controlsSnapshotRef.current
        controlsSnapshotRef.current = null

        const nextPadding = shellStyle.padding
        bubbleRectRef.current = { width: nextWidth, height: nextHeight, padding: nextPadding }
        prevShowEditorRef.current = showEditor

        if (prevRect === null) {
            element.style.removeProperty("height")
            return
        }

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            element.style.removeProperty("height")
            return
        }

        const animationOptions = MESSAGE_EDIT_ANIMATION_OPTIONS

        if (content && contentWidth !== undefined) {
            // Clip against the changing shell, while the content keeps its final
            // width so markdown does not reflow on every animation frame.
            contentViewportAnimationRef.current = content.parentElement!.animate(
                [
                    { maxHeight: "100%", overflow: "hidden" },
                    { maxHeight: "100%", overflow: "hidden" }
                ],
                animationOptions
            )
            contentAnimationRef.current = content.animate(
                [
                    {
                        width: `${contentWidth}px`
                    },
                    { width: `${contentWidth}px` }
                ],
                animationOptions
            )
        }
        bubbleAnimationRef.current = element.animate(
            [
                // The editor and the bubble inset their content differently, so the
                // padding travels with the size instead of snapping at the swap.
                {
                    width: `${prevRect.width}px`,
                    height: `${prevRect.height}px`,
                    padding: prevRect.padding,
                    maxWidth: "none"
                },
                {
                    width: `${nextWidth}px`,
                    height: `${nextHeight}px`,
                    padding: nextPadding,
                    maxWidth: "none"
                }
            ],
            animationOptions
        )
        const bubbleAnimation = bubbleAnimationRef.current
        void bubbleAnimation.finished
            .then(() => {
                if (bubbleAnimationRef.current !== bubbleAnimation) return
                element.style.removeProperty("height")
                bubbleAnimationRef.current = null
            })
            .catch(() => undefined)
        if (controls && controlsHeight !== undefined) {
            controlsAnimationRef.current = controls.animate(
                [
                    { height: "0px", overflow: "hidden" },
                    { height: `${controlsHeight}px`, overflow: "hidden" }
                ],
                animationOptions
            )
        }
        if (!showEditor && controlsSnapshot && content) {
            // The reverse of the open: the controls row folds away below the text
            // while the shell closes over it, instead of leaving an empty band.
            const snapshot = controlsSnapshot.element
            content.after(snapshot)
            // The message text sits higher than the editor's did, so hold the row
            // where it was in the shell rather than letting it ride up with the text.
            const offsetTop =
                snapshot.getBoundingClientRect().top - element.getBoundingClientRect().top
            snapshot.style.marginTop = `${Math.max(0, controlsSnapshot.offsetTop - offsetTop)}px`
            const snapshotAnimation = snapshot.animate(
                [{ height: snapshot.style.height }, { height: "0px" }],
                animationOptions
            )
            controlsAnimationRef.current = snapshotAnimation
            const removeSnapshot = () => snapshot.remove()
            void snapshotAnimation.finished.then(removeSnapshot, removeSnapshot)
        }
    })

    useEffect(() => {
        const keyboardFreeHeight = keyboardFreeHeightRef.current
        if (!editorHeld || keyboardFreeHeight === null) return
        return onceKeyboardCloses(keyboardFreeHeight, () => {
            // The collapse starts from the shell as it stands once the keyboard is down.
            captureCurrentBubbleLayout()
            setEditorHeld(false)
        })
    }, [editorHeld, captureCurrentBubbleLayout])

    useLayoutEffect(() => {
        return () => {
            contentAnimationRef.current?.cancel()
            contentViewportAnimationRef.current?.cancel()
            bubbleAnimationRef.current?.cancel()
            controlsAnimationRef.current?.cancel()
        }
    }, [])

    useEffect(() => {
        if (!isEditing) return
        let cancelled = false
        const focusEditor = () => {
            if (cancelled) return
            // The editor opens with its caret at the end of the message.
            const editor = contentRef.current?.querySelector<HTMLElement>(
                '[data-slot="prompt-editor"] [contenteditable="true"]'
            )
            editor?.focus()
        }
        const bubbleAnimation = bubbleAnimationRef.current
        // Focus raises the on-screen keyboard, and Chrome holds page frames while the
        // keyboard resizes the viewport. The shell's height animates on the main
        // thread, so it would freeze partway and then jump to its end. On touch,
        // the keyboard waits for the shell to settle.
        if (bubbleAnimation && isTouchDevice()) {
            void bubbleAnimation.finished.then(focusEditor).catch(() => undefined)
            return () => {
                cancelled = true
            }
        }
        // Let native focus scrolling reveal the editor, then repeat once its
        // shell has settled. Exiting does not reposition the page.
        const timer = setTimeout(focusEditor, 0)
        void bubbleAnimation?.finished.then(focusEditor).catch(() => undefined)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [isEditing])

    const visualMetadata = message.metadata as
        | { visualSelections?: VisualSelection[]; visualStatus?: string }
        | undefined
    const visualSelections = visualMetadata?.visualSelections
    const visualStatus = visualMetadata?.visualStatus
    const visualContext = useMemo(
        () => ({
            selections: visualSelections ?? [],
            pending: isStreamingMessage || visualStatus === "pending",
            legacy:
                !copyOnlyActions &&
                message.role === "assistant" &&
                threadId &&
                !isStreamingMessage &&
                !visualStatus
                    ? { threadId, messageId: message.id }
                    : undefined
        }),
        [
            visualSelections,
            visualStatus,
            isStreamingMessage,
            copyOnlyActions,
            message.role,
            message.id,
            threadId
        ]
    )

    return (
        <div className="pb-3" data-message-id={message.id} data-message-role={message.role}>
            <div
                ref={bubbleRef}
                className={cn(
                    MESSAGE_MARKDOWN_CLASS,
                    "group prose-img:mx-auto prose-img:my-4 prose-pre:grid prose-code:before:hidden prose-code:after:hidden",
                    "mb-8",
                    // User bubbles bring their own top margin; an assistant message
                    // opening the thread (persona speaks first) needs the same gap
                    // below the header.
                    message.role === "assistant" && isFirstMessage && "mt-12",
                    message.role === "user" && !showEditor && USER_MESSAGE_BUBBLE_CLASS,
                    message.role === "user" &&
                        showEditor &&
                        "my-12 ml-auto w-full border border-input bg-message-edit p-3 text-user-message-foreground transition-[border-color,box-shadow] has-[.cm-focused]:border-ring/45 has-[.cm-focused]:ring-[3px] has-[.cm-focused]:ring-ring/12"
                )}
                style={showEditor ? { borderRadius: "var(--radius-lg)" } : undefined}
            >
                <div>
                    <div
                        ref={contentRef}
                        className={message.role === "user" ? "flow-root" : undefined}
                    >
                        <VisualSelectionContext.Provider value={visualContext}>
                            <MessageEditContent
                                editing={showEditor}
                                editor={
                                    <EditableMessage
                                        message={message}
                                        threadId={threadId}
                                        folderId={folderId}
                                        initialConfig={initialConfig}
                                        onSave={handleSaveEdit}
                                        onCancel={handleCancelEdit}
                                        cancelRequestRef={cancelEditRequestRef}
                                        requiresNativePdfForModelSelection={
                                            requiresNativePdfForModelSelection
                                        }
                                    />
                                }
                            >
                                <div
                                    className={cn(
                                        "max-w-full overflow-hidden",
                                        deferOffscreenContent
                                            ? "chat-message-content-deferred"
                                            : containContent && "chat-message-content"
                                    )}
                                >
                                    {reasoning && (
                                        <Reasoning
                                            className="mb-6"
                                            isStreaming={
                                                isStreamingMessage && reasoning.isStreaming
                                            }
                                        >
                                            <ReasoningTrigger className="mb-4">
                                                Reasoning
                                            </ReasoningTrigger>
                                            <ReasoningContent
                                                markdown={message.role === "assistant"}
                                                isAnimating={
                                                    isStreamingMessage && reasoning.isStreaming
                                                }
                                                className="rounded-lg border bg-muted/50"
                                                contentClassName={REASONING_MARKDOWN_CLASS}
                                            >
                                                {reasoning.text}
                                            </ReasoningContent>
                                        </Reasoning>
                                    )}

                                    {groupedToolOrder.map((activity) =>
                                        activity.type === "skill-load" ? (
                                            <SkillLoaderRenderer
                                                key={getMessagePartKey(
                                                    message.id,
                                                    activity.part,
                                                    activity.firstPartIndex
                                                )}
                                                toolInvocation={
                                                    activity.part as UIToolInvocation<Tool>
                                                }
                                            />
                                        ) : activity.type === "blocked-tools" ? (
                                            <BlockedToolCard
                                                key={`${message.id}-blocked-tools`}
                                                attempts={toolFailureAttempts}
                                                retryMessage={retryMessage}
                                                onRetry={onRetry}
                                                requiresVision={requiresVisionForModelSelection}
                                                requiresNativePdf={
                                                    requiresNativePdfForModelSelection
                                                }
                                            />
                                        ) : activity.type === "code-execution" ? (
                                            <CodeExecutionGroupRenderer
                                                key={`${message.id}-code-executions`}
                                                executions={codeExecutions}
                                                kind="code"
                                            />
                                        ) : activity.type === "computer" ? (
                                            <ComputerRunCard
                                                key={`${message.id}-computer-runs`}
                                                runs={computerRuns}
                                                isStreaming={isStreamingMessage}
                                            />
                                        ) : activity.type === "math-kit" ? (
                                            <CodeExecutionGroupRenderer
                                                key={`${message.id}-math-executions`}
                                                executions={mathExecutions}
                                                kind="math"
                                            />
                                        ) : (
                                            <WebSearchGroupRenderer
                                                key={`${message.id}-${activity.type}`}
                                                searches={
                                                    activity.type === "image-search"
                                                        ? imageSearches
                                                        : webSearches
                                                }
                                                kind={
                                                    activity.type === "image-search"
                                                        ? "image"
                                                        : "web"
                                                }
                                            />
                                        )
                                    )}

                                    {inlineParts.map((part, index) => (
                                        <PartsRenderer
                                            key={inlinePartKeys[index]}
                                            part={part}
                                            markdown={true}
                                            id={inlinePartKeys[index]}
                                            threadId={
                                                ((
                                                    message.metadata as
                                                        | { threadId?: string }
                                                        | undefined
                                                )?.threadId as string | undefined) ?? threadId
                                            }
                                            messageId={message.id}
                                            sharedThreadId={sharedThreadId}
                                            onFilePreview={onFilePreview}
                                            onSwitchModel={onSwitchModel}
                                            onRetryError={
                                                !copyOnlyActions && retryMessage && onRetry
                                                    ? () => onRetry(retryMessage)
                                                    : undefined
                                            }
                                            isStreaming={isStreamingMessage}
                                            readOnly={copyOnlyActions}
                                        />
                                    ))}
                                </div>

                                {fileParts.length > 1 ? (
                                    <div className="not-prose mt-3 flex flex-wrap justify-start gap-2">
                                        {fileParts.map((part, index) => (
                                            <CompactAttachment
                                                key={`${message.id}-file-${index}`}
                                                part={part as FileUIPart}
                                                onPreview={() => onFilePreview(part as FileUIPart)}
                                            />
                                        ))}
                                    </div>
                                ) : fileParts.length === 1 ? (
                                    <div className="not-prose mt-3 flex flex-col justify-start space-y-3">
                                        <PartsRenderer
                                            key={`${message.id}-file-0`}
                                            part={fileParts[0]}
                                            markdown={message.role === "assistant"}
                                            id={`${message.id}-file-0`}
                                            threadId={
                                                ((
                                                    message.metadata as
                                                        | { threadId?: string }
                                                        | undefined
                                                )?.threadId as string | undefined) ?? threadId
                                            }
                                            messageId={message.id}
                                            sharedThreadId={sharedThreadId}
                                            onFilePreview={onFilePreview}
                                            isStreaming={isStreamingMessage}
                                            readOnly={copyOnlyActions}
                                        />
                                    </div>
                                ) : null}
                            </MessageEditContent>
                        </VisualSelectionContext.Provider>
                    </div>
                </div>

                {message.role === "user" && (!hasActiveTarget || isEditing) ? (
                    <ChatActions
                        role={message.role}
                        message={message}
                        onRetry={onRetry}
                        onEdit={handleStartEdit}
                        editing={isEditing}
                        onCancelEdit={() => cancelEditRequestRef.current?.()}
                        requiresVisionForModelSelection={requiresVisionForModelSelection}
                        requiresNativePdfForModelSelection={requiresNativePdfForModelSelection}
                        copyOnly={copyOnlyActions}
                    />
                ) : !hasActiveTarget && message.role === "assistant" && !isStreamingMessage ? (
                    <ChatActions
                        role={message.role}
                        message={message}
                        onRetry={undefined}
                        threadId={threadId}
                        onBranch={onBranch}
                        onEdit={undefined}
                        copyOnly={copyOnlyActions}
                    />
                ) : null}
            </div>
        </div>
    )
}

const areMessageRowPropsEqual = (previousProps: MessageRowProps, nextProps: MessageRowProps) =>
    previousProps.message.id === nextProps.message.id &&
    previousProps.renderFingerprint === nextProps.renderFingerprint &&
    previousProps.liveRenderFingerprint === nextProps.liveRenderFingerprint &&
    previousProps.footerMetadataKey === nextProps.footerMetadataKey &&
    previousProps.isStreamingMessage === nextProps.isStreamingMessage &&
    previousProps.isEditing === nextProps.isEditing &&
    previousProps.isFirstMessage === nextProps.isFirstMessage &&
    previousProps.hasActiveTarget === nextProps.hasActiveTarget &&
    previousProps.retryMessage?.id === nextProps.retryMessage?.id &&
    previousProps.onRetry === nextProps.onRetry &&
    previousProps.onSwitchModel === nextProps.onSwitchModel &&
    previousProps.onBranch === nextProps.onBranch &&
    previousProps.onEdit === nextProps.onEdit &&
    previousProps.onSaveEdit === nextProps.onSaveEdit &&
    previousProps.onCancelEdit === nextProps.onCancelEdit &&
    previousProps.onFilePreview === nextProps.onFilePreview &&
    previousProps.requiresVisionForModelSelection === nextProps.requiresVisionForModelSelection &&
    previousProps.requiresNativePdfForModelSelection ===
        nextProps.requiresNativePdfForModelSelection &&
    previousProps.sharedThreadId === nextProps.sharedThreadId &&
    previousProps.threadId === nextProps.threadId &&
    previousProps.folderId === nextProps.folderId &&
    previousProps.copyOnlyActions === nextProps.copyOnlyActions &&
    previousProps.containContent === nextProps.containContent &&
    previousProps.deferOffscreenContent === nextProps.deferOffscreenContent

const MessageRow = memo(MessageRowComponent, areMessageRowPropsEqual)
MessageRow.displayName = "MessageRow"

export type MessagesHandle = {
    scrollToBottom: (behavior?: ScrollBehavior) => void
    prepareSendScroll: () => void
    scrollToMessage: (messageId: string) => void
}

export type MessageScrollDirection = "up" | "down" | "idle"

type PendingSendScroll = {
    previousLastUserMessageId: string | undefined
    preSendScrollTop: number
    preparedAt: number
}

type ActiveSendScrollAnimation = {
    frameId: number
    messageId: string | undefined
}

type ReservedResponseSpace = {
    userMessageId: string
    heightPx: number
}

const MessagesInner = forwardRef<
    MessagesHandle,
    {
        messages: UIMessage[]
        onRetry?: (message: UIMessage, configOverride?: AssistantConfigOverride) => void
        onBranch?: (message: UIMessage) => void
        onEditAndRetry?: (
            messageId: string,
            newContent: string,
            remainingFileParts?: FileUIPart[],
            deletedUrls?: string[],
            config?: GenerationConfig
        ) => Promise<boolean>
        onQuoteSelection?: (selection: string) => void
        status: ReturnType<typeof useChatIntegration>["status"]
        error?: ReturnType<typeof useChatIntegration>["error"]
        onBottomStateChange?: (isAtBottom: boolean) => void
        // Whether Scroll to bottom is worth showing; see lib/jump-to-bottom-intent.
        onJumpToBottomVisibleChange?: (isVisible: boolean) => void
        onScrollDirectionChange?: (direction: MessageScrollDirection) => void
        threadKey?: string
        threadId?: string
        folderId?: string
        sharedThreadId?: string
        copyOnlyActions?: boolean
    }
>(
    (
        {
            messages,
            onRetry,
            onBranch,
            onEditAndRetry,
            onQuoteSelection,
            status,
            error,
            onBottomStateChange,
            onJumpToBottomVisibleChange,
            onScrollDirectionChange,
            threadKey,
            threadId,
            folderId,
            sharedThreadId,
            copyOnlyActions = false
        },
        ref
    ) => {
        const { setTargetFromMessageId, targetFromMessageId, setTargetMode, targetMode } =
            useChatStore()
        const { chatWidthState } = useChatWidthStore()
        const scrollerRef = useRef<HTMLDivElement>(null)
        const paddedWrapperRef = useRef<HTMLDivElement>(null)
        const contentContainerRef = useRef<HTMLDivElement>(null)
        const responseSlotRef = useRef<HTMLDivElement>(null)
        const trailingSpacerRef = useRef<HTMLDivElement>(null)
        const virtualizerRef = useRef<VirtualizerHandle>(null)
        const virtualizedMessageCount = getVirtualizedMessageCount(messages.length)
        const shouldVirtualize = shouldVirtualizeMessageList(messages.length)
        const isAtBottomRef = useRef(true)
        const jumpToBottomIntentRef = useRef(createJumpToBottomIntent())
        const isJumpToBottomVisibleRef = useRef(false)
        const lastScrollOffsetRef = useRef<number | null>(null)
        const lastDistanceFromBottomRef = useRef<number | null>(null)
        const scrollDirectionRef = useRef<MessageScrollDirection>("idle")
        const scrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
        const responseAutoScrollRef = useRef(createResponseAutoScrollController())
        const programmaticScrollRef = useRef<ProgrammaticScrollRange | null>(null)
        const autoFollowPausedUntilRef = useRef(0)
        const pendingSendScrollRef = useRef<PendingSendScroll | null>(null)
        const sendScrollAnimationRef = useRef<ActiveSendScrollAnimation | null>(null)
        const lastUserMessageIdRef = useRef<string | undefined>(undefined)
        const lastSentUserMessageIdRef = useRef<string | undefined>(undefined)
        const previousThreadIdRef = useRef<string | undefined>(threadId)
        const wasStreamingOrSubmittedRef = useRef(false)
        const sendHandoffCancelRef = useRef<(() => void) | null>(null)
        const [reservedResponseSpace, setReservedResponseSpace] =
            useState<ReservedResponseSpace | null>(null)
        const reservedResponseSpaceRef = useRef<ReservedResponseSpace | null>(reservedResponseSpace)
        reservedResponseSpaceRef.current = reservedResponseSpace
        const onRetryRef = useRef(onRetry)
        const onBranchRef = useRef(onBranch)
        const onEditAndRetryRef = useRef(onEditAndRetry)
        onRetryRef.current = onRetry
        onBranchRef.current = onBranch
        onEditAndRetryRef.current = onEditAndRetry

        const pinMessageForRetry = useCallback((userMessageId: string) => {
            const scroller = scrollerRef.current
            const content = contentContainerRef.current
            if (!scroller || !content) return

            const targetRow = content.querySelector<HTMLElement>(
                `[data-message-id="${CSS.escape(userMessageId)}"]`
            )
            if (!targetRow) return

            const scrollerRect = scroller.getBoundingClientRect()
            const paddedWrapper = paddedWrapperRef.current
            const paddedBottom = paddedWrapper
                ? Number.parseFloat(getComputedStyle(paddedWrapper).paddingBottom) || 0
                : 0
            const scrollerBottom = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0
            const trailingSpacerHeight =
                trailingSpacerRef.current?.getBoundingClientRect().height ?? 48
            const trailingHeight = trailingSpacerHeight + paddedBottom + scrollerBottom
            const userRowRect = targetRow.getBoundingClientRect()
            const editControlsHeight =
                targetRow
                    .querySelector<HTMLElement>("[data-edit-controls]")
                    ?.getBoundingClientRect().height ?? 0
            const userMessageBottom =
                scroller.scrollTop + userRowRect.bottom - editControlsHeight - scrollerRect.top

            const pinSpacePx = computeRetryPinSpacePx({
                currentScrollTop: scroller.scrollTop,
                viewportHeight: scroller.clientHeight,
                trailingHeight,
                userMessageBottom
            })

            if (lastUserMessageIdRef.current === userMessageId && responseSlotRef.current) {
                responseSlotRef.current.style.minHeight = pinSpacePx > 0 ? `${pinSpacePx}px` : ""
            }
            const next = pinSpacePx > 0 ? { userMessageId, heightPx: pinSpacePx } : null
            reservedResponseSpaceRef.current = next
            setReservedResponseSpace(next)
        }, [])

        const stableOnRetry = useCallback(
            (message: UIMessage, configOverride?: AssistantConfigOverride) => {
                pinMessageForRetry(message.id)
                return onRetryRef.current?.(message, configOverride)
            },
            [pinMessageForRetry]
        )
        const stableOnBranch = useCallback(
            (message: UIMessage) => onBranchRef.current?.(message),
            []
        )

        const [previewDialogOpen, setPreviewDialogOpen] = useState(false)
        const [previewDownloadPending, setPreviewDownloadPending] = useState(false)
        const [previewFile, setPreviewFile] = useState<{
            url: string
            filename?: string
            mediaType?: string
        } | null>(null)
        const [quoteSelection, setQuoteSelection] = useState<QuoteSelectionState | null>(null)

        const handleEdit = useCallback(
            (message: UIMessage) => {
                setTargetFromMessageId(message.id)
                setTargetMode("edit")
            },
            [setTargetFromMessageId, setTargetMode]
        )

        const handleSaveEdit = useCallback(
            (
                newContent: string,
                remainingFileParts?: FileUIPart[],
                deletedUrls?: string[],
                config?: GenerationConfig
            ) => {
                if (targetFromMessageId && onEditAndRetryRef.current) {
                    pinMessageForRetry(targetFromMessageId)
                    return onEditAndRetryRef.current(
                        targetFromMessageId,
                        newContent,
                        remainingFileParts,
                        deletedUrls,
                        config
                    )
                }
                return Promise.resolve(false)
            },
            [pinMessageForRetry, targetFromMessageId]
        )

        const handleCancelEdit = useCallback(() => {
            setTargetFromMessageId(undefined)
            setTargetMode("normal")
        }, [setTargetFromMessageId, setTargetMode])

        const handleFilePreview = useCallback((part: PreviewFile) => {
            setPreviewFile(part)
            setPreviewDialogOpen(true)
        }, [])
        const liveFingerprintMessageId = status === "streaming" ? messages.at(-1)?.id : undefined
        const editingFingerprintMessageId = targetMode === "edit" ? targetFromMessageId : undefined
        const renderFingerprints = useMessageRenderFingerprints(messages, {
            liveMessageId: liveFingerprintMessageId,
            editingMessageId: editingFingerprintMessageId
        })
        const threadHasPdfAttachments = useMemo(
            () => hasPdfAttachmentInMessages(messages),
            [messages]
        )
        const threadHasVisionImageAttachments = useMemo(
            () => hasVisionImageAttachmentInMessages(messages),
            [messages]
        )

        const fileName = previewFile?.filename || extractFileName(previewFile?.url || "")

        const handlePreviewDownload = useCallback(async () => {
            if (!previewFile || previewDownloadPending) return
            setPreviewDownloadPending(true)
            try {
                await downloadUrl({
                    url: resolvePublicFileUrl(previewFile.url),
                    fileName: fileName || "download"
                })
            } catch (error) {
                toast.error(error instanceof Error ? error.message : "Download failed")
            } finally {
                setPreviewDownloadPending(false)
            }
        }, [fileName, previewDownloadPending, previewFile])

        const renderFilePreview = () => {
            if (!previewFile) return null

            const resolvedPreviewUrl = resolvePublicFileUrl(previewFile.url)
            const { isImage, isText, isPdf } = getFileTypeInfo(fileName, previewFile.mediaType)
            const isTabular = isTabularTextFile(fileName, previewFile.mediaType)

            return (
                <div
                    className={cn(
                        "min-h-0 overflow-auto",
                        isImage && "flex items-center justify-center"
                    )}
                >
                    {isImage && (
                        <img
                            src={resolvedPreviewUrl}
                            alt={fileName}
                            className="h-auto max-h-[calc(90dvh-8rem)] w-auto max-w-full object-contain"
                            style={{ borderRadius: "var(--radius-sm)" }}
                            onError={(e) => {
                                const target = e.target as HTMLImageElement
                                target.style.display = "none"
                                const errorDiv = target.nextElementSibling as HTMLElement
                                if (errorDiv) errorDiv.style.display = "flex"
                            }}
                        />
                    )}

                    {isTabular && (
                        <TabularFilePreview
                            url={resolvedPreviewUrl}
                            filename={fileName}
                            mediaType={previewFile.mediaType}
                        />
                    )}

                    {isText && !isTabular && (
                        <iframe
                            src={resolvedPreviewUrl}
                            className="h-[69dvh] w-full rounded border-0"
                            title={fileName}
                        />
                    )}

                    {isPdf && <PdfFilePreview url={resolvedPreviewUrl} filename={fileName} />}

                    {!isImage && !isText && !isPdf && !isTabular && (
                        <div className="rounded-[var(--radius-md)] border bg-muted/40 p-4 text-sm">
                            <p className="font-medium">Preview unavailable</p>
                            <p className="mt-1 text-muted-foreground">
                                This file type cannot be previewed safely. Use Download to save it.
                            </p>
                        </div>
                    )}
                </div>
            )
        }

        const lastMessage = messages[messages.length - 1]
        const lastMessageFooterMetadataKey =
            lastMessage?.role === "assistant" ? getMessageFooterMetadataKey(lastMessage) : undefined
        const lastMessageReasoning = lastMessage ? getMessageReasoningDetails(lastMessage) : null
        const hasActiveTarget = !copyOnlyActions && Boolean(targetFromMessageId)
        const isStreamingWithoutContent =
            status === "streaming" &&
            lastMessage?.role === "assistant" &&
            (!lastMessage.parts ||
                lastMessage.parts.length === 0 ||
                lastMessage.parts.every(
                    (part) =>
                        (part.type === "text" && (!part.text || part.text.trim() === "")) ||
                        (part.type === "reasoning" && !lastMessageReasoning)
                ))

        const showTypingLoader =
            shouldShowTypingLoader({ messages, status }) || isStreamingWithoutContent

        const updateBottomState = useCallback(
            (nextIsAtBottom: boolean) => {
                if (isAtBottomRef.current === nextIsAtBottom) {
                    return
                }

                isAtBottomRef.current = nextIsAtBottom
                onBottomStateChange?.(nextIsAtBottom)
            },
            [onBottomStateChange]
        )

        const updateJumpToBottomVisible = useCallback(
            (nextIsVisible: boolean) => {
                if (isJumpToBottomVisibleRef.current === nextIsVisible) {
                    return
                }

                isJumpToBottomVisibleRef.current = nextIsVisible
                onJumpToBottomVisibleChange?.(nextIsVisible)
            },
            [onJumpToBottomVisibleChange]
        )

        const updateScrollDirection = useCallback(
            (direction: MessageScrollDirection) => {
                if (scrollDirectionRef.current === direction) {
                    return
                }

                scrollDirectionRef.current = direction
                onScrollDirectionChange?.(direction)
            },
            [onScrollDirectionChange]
        )

        const scheduleScrollIdle = useCallback(() => {
            if (scrollIdleTimerRef.current !== null) {
                clearTimeout(scrollIdleTimerRef.current)
            }

            scrollIdleTimerRef.current = setTimeout(() => {
                scrollIdleTimerRef.current = null
                updateScrollDirection("idle")
                updateJumpToBottomVisible(jumpToBottomIntentRef.current.idle())
            }, SCROLL_IDLE_DELAY_MS)
        }, [updateJumpToBottomVisible, updateScrollDirection])

        // A trip to the bottom can stop short: rows measured on the way move the bottom, and
        // the virtualizer's position fixes cancel a smooth scroll. Until the reader takes over,
        // the trip checks where it settled and finishes the job.
        const bottomTripRef = useRef<{ corrections: number } | null>(null)
        const bottomTripSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

        const endBottomTrip = useCallback(() => {
            bottomTripRef.current = null
            if (bottomTripSettleTimerRef.current !== null) {
                clearTimeout(bottomTripSettleTimerRef.current)
                bottomTripSettleTimerRef.current = null
            }
        }, [])

        // Re-armed by every scroll, so it runs once the trip has gone quiet.
        const checkBottomTripLanding = useCallback(() => {
            if (!bottomTripRef.current) return
            if (bottomTripSettleTimerRef.current !== null) {
                clearTimeout(bottomTripSettleTimerRef.current)
            }

            bottomTripSettleTimerRef.current = setTimeout(() => {
                bottomTripSettleTimerRef.current = null
                const trip = bottomTripRef.current
                const scroller = scrollerRef.current
                if (!trip || !scroller) return

                const distanceFromBottom =
                    scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
                if (
                    distanceFromBottom <= BOTTOM_SCROLL_THRESHOLD_PX ||
                    trip.corrections >= BOTTOM_TRIP_MAX_CORRECTIONS
                ) {
                    endBottomTrip()
                    return
                }

                trip.corrections += 1
                scroller.scrollTo({ top: scroller.scrollHeight, behavior: "auto" })
            }, BOTTOM_TRIP_SETTLE_MS)
        }, [endBottomTrip])

        const isStreamingOrSubmitted = status === "streaming" || status === "submitted"
        const isStreamingOrSubmittedRef = useRef(isStreamingOrSubmitted)
        isStreamingOrSubmittedRef.current = isStreamingOrSubmitted
        const lastMessageRef = useRef(lastMessage)
        lastMessageRef.current = lastMessage

        const measureScrollLayout = useCallback((assistantMessageId?: string) => {
            const scroller = scrollerRef.current
            const content = contentContainerRef.current
            if (!scroller || !content) return null

            const scrollerRect = scroller.getBoundingClientRect()
            const viewportHeight = scroller.clientHeight
            const paddedWrapper = paddedWrapperRef.current
            const paddedBottom = paddedWrapper
                ? Number.parseFloat(getComputedStyle(paddedWrapper).paddingBottom) || 0
                : 0
            const scrollerBottom = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0
            const trailingSpacerHeight =
                trailingSpacerRef.current?.getBoundingClientRect().height ?? 48
            const trailingHeight = trailingSpacerHeight + paddedBottom + scrollerBottom

            const userMessages = content.querySelectorAll<HTMLElement>('[data-message-role="user"]')
            const latestUserMessage = userMessages[userMessages.length - 1]
            let userMessageTop: number | null = null
            let userMessageBottom: number | null = null

            if (latestUserMessage) {
                const bubbleElement =
                    latestUserMessage.firstElementChild instanceof HTMLElement
                        ? latestUserMessage.firstElementChild
                        : latestUserMessage
                const bubbleRect = bubbleElement.getBoundingClientRect()
                const userRowRect = latestUserMessage.getBoundingClientRect()
                userMessageTop = scroller.scrollTop + bubbleRect.top - scrollerRect.top
                userMessageBottom = scroller.scrollTop + userRowRect.bottom - scrollerRect.top
            }

            let responseTop: number | null = userMessageBottom
            let responseBottom: number | null = null

            if (assistantMessageId) {
                const assistantElement = content.querySelector<HTMLElement>(
                    `[data-message-id="${CSS.escape(assistantMessageId)}"]`
                )
                if (assistantElement) {
                    const assistantRect = assistantElement.getBoundingClientRect()
                    responseTop ??= scroller.scrollTop + assistantRect.top - scrollerRect.top
                    responseBottom = scroller.scrollTop + assistantRect.bottom - scrollerRect.top
                }
            }

            const headerHeight = readRootLengthPx("--app-header-height")
            const streamingAnchorTopGapPx =
                headerHeight > 0
                    ? headerHeight + CHAT_SCROLL_CONFIG.streamingAnchorHeaderGapPx
                    : CHAT_SCROLL_CONFIG.streamingAnchorTopGapPx

            return {
                viewportHeight,
                trailingHeight,
                streamingAnchorTopGapPx,
                userMessageTop,
                userMessageBottom,
                responseTop,
                responseBottom
            }
        }, [])

        const applyReservedResponseSpace = useCallback(
            (userMessageId: string, heightPx: number) => {
                const normalizedHeight = Math.max(0, Math.ceil(heightPx))
                const slot = responseSlotRef.current
                if (slot) {
                    slot.style.minHeight = normalizedHeight > 0 ? `${normalizedHeight}px` : ""
                }
                const current = reservedResponseSpaceRef.current
                if (
                    current?.userMessageId === userMessageId &&
                    current.heightPx === normalizedHeight
                ) {
                    return
                }
                const next =
                    normalizedHeight > 0 ? { userMessageId, heightPx: normalizedHeight } : null
                reservedResponseSpaceRef.current = next
                setReservedResponseSpace(next)
            },
            []
        )

        const syncBottomStateFromOffset = useCallback(
            (offset?: number) => {
                const scroller = scrollerRef.current
                if (!scroller) return

                const scrollOffset = offset ?? scroller.scrollTop
                const scrollSize = scroller.scrollHeight
                const viewportSize = scroller.clientHeight
                const distanceFromBottom = Math.max(0, scrollSize - viewportSize - scrollOffset)
                const isAtBottom = distanceFromBottom <= BOTTOM_SCROLL_THRESHOLD_PX

                updateBottomState(isAtBottom)
                updateJumpToBottomVisible(
                    jumpToBottomIntentRef.current.sample({
                        offset: scrollOffset,
                        distanceFromBottom,
                        viewportSize,
                        time: performance.now()
                    })
                )
            },
            [updateBottomState, updateJumpToBottomVisible]
        )

        const syncBottomStateFromOffsetRef = useRef(syncBottomStateFromOffset)
        syncBottomStateFromOffsetRef.current = syncBottomStateFromOffset

        // Stable on purpose: effects that cancel the glide in their cleanup depend on this,
        // and the send itself flips status (ready → submitted → streaming). An identity that
        // followed status would re-run those effects and cut the glide off mid-flight.
        const cancelSendScrollAnimation = useCallback(
            ({
                clearPending = false,
                syncBottomState = false
            }: {
                clearPending?: boolean
                syncBottomState?: boolean
            } = {}) => {
                if (clearPending) {
                    pendingSendScrollRef.current = null
                }

                const activeAnimation = sendScrollAnimationRef.current
                if (!activeAnimation) return

                cancelAnimationFrame(activeAnimation.frameId)
                sendScrollAnimationRef.current = null
                if (syncBottomState) {
                    syncBottomStateFromOffsetRef.current()
                }
            },
            []
        )

        // A send that never commits a message (rejected, stopped) must not hold auto-follow.
        const hasPendingSendScroll = useCallback(() => {
            const pending = pendingSendScrollRef.current
            if (!pending) return false
            if (performance.now() - pending.preparedAt > SEND_SCROLL_CONFIG.pendingTimeoutMs) {
                pendingSendScrollRef.current = null
                return false
            }
            return true
        }, [])

        // Any scroll input of the reader's own ends automated scroll motion and stops
        // response auto-scroll for the current response, so it never fights them.
        useEffect(() => {
            const scroller = scrollerRef.current
            if (!scroller) return

            const interruptAllAutomatedScroll = () => {
                const hadActiveSendGlide =
                    Boolean(sendScrollAnimationRef.current) || hasPendingSendScroll()
                endBottomTrip()
                cancelSendScrollAnimation({ clearPending: true, syncBottomState: true })
                if (hadActiveSendGlide && isStreamingOrSubmittedRef.current) {
                    responseAutoScrollRef.current.stop()
                } else {
                    responseAutoScrollRef.current.interrupt()
                }
            }

            const isAccordionPauseTarget = (target: EventTarget | null) =>
                target instanceof Element &&
                Boolean(target.closest("[data-pause-chat-scroll-follow]"))

            const handleWheel = () => {
                interruptAllAutomatedScroll()
            }

            const handleTouchMove = () => {
                interruptAllAutomatedScroll()
            }

            const handleTouchStart = (event: TouchEvent) => {
                if (isAccordionPauseTarget(event.target)) return
                const hadActiveSendGlide =
                    Boolean(sendScrollAnimationRef.current) || hasPendingSendScroll()
                const hadActiveMotion =
                    Boolean(bottomTripRef.current) ||
                    hadActiveSendGlide ||
                    responseAutoScrollRef.current.getMode() === "following"
                endBottomTrip()
                cancelSendScrollAnimation({ clearPending: true, syncBottomState: true })
                if (hadActiveSendGlide && isStreamingOrSubmittedRef.current) {
                    responseAutoScrollRef.current.stop()
                } else if (hadActiveMotion) {
                    responseAutoScrollRef.current.interrupt()
                }
            }

            const handlePointerDown = (event: PointerEvent) => {
                if (isAccordionPauseTarget(event.target)) return
                if (event.target === scroller) {
                    interruptAllAutomatedScroll()
                    return
                }
                if (bottomTripRef.current || sendScrollAnimationRef.current) {
                    interruptAllAutomatedScroll()
                }
            }

            const handleKeyDown = (event: KeyboardEvent) => {
                if (!isScrollInterruptionKey(event.key)) return
                interruptAllAutomatedScroll()
            }

            scroller.addEventListener("wheel", handleWheel, { passive: true })
            scroller.addEventListener("touchmove", handleTouchMove, { passive: true })
            scroller.addEventListener("touchstart", handleTouchStart, { passive: true })
            scroller.addEventListener("pointerdown", handlePointerDown, { passive: true })
            scroller.addEventListener("keydown", handleKeyDown, { passive: true })
            return () => {
                scroller.removeEventListener("wheel", handleWheel)
                scroller.removeEventListener("touchmove", handleTouchMove)
                scroller.removeEventListener("touchstart", handleTouchStart)
                scroller.removeEventListener("pointerdown", handlePointerDown)
                scroller.removeEventListener("keydown", handleKeyDown)
                endBottomTrip()
                cancelSendScrollAnimation({ clearPending: true })
            }
        }, [cancelSendScrollAnimation, endBottomTrip, hasPendingSendScroll])

        useEffect(
            () => () => {
                if (scrollIdleTimerRef.current !== null) {
                    clearTimeout(scrollIdleTimerRef.current)
                }
                sendHandoffCancelRef.current?.()
            },
            []
        )

        const handleScroll = useCallback(
            (offset: number) => {
                const scroller = scrollerRef.current
                const maxScrollTop = scroller
                    ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
                    : offset
                const distanceFromBottom = Math.max(0, maxScrollTop - offset)

                // Keep our own eased send-scroll frames from flipping header scroll direction,
                // triggering user-interruption detection, or flashing the Scroll to bottom pill.
                if (sendScrollAnimationRef.current) {
                    lastScrollOffsetRef.current = offset
                    lastDistanceFromBottomRef.current = distanceFromBottom
                    return
                }

                const now = performance.now()
                const previousOffset = lastScrollOffsetRef.current
                const scrollClass = classifyScrollEvent({
                    offset,
                    previousOffset,
                    maxScrollTop,
                    distanceFromBottom,
                    previousDistanceFromBottom: lastDistanceFromBottomRef.current,
                    now,
                    programmatic: programmaticScrollRef.current,
                    programmaticWindowMs: PROGRAMMATIC_SCROLL_WINDOW_MS,
                    bottomThresholdPx: BOTTOM_SCROLL_THRESHOLD_PX
                })

                if (scrollClass.reachedProgrammaticTarget) {
                    programmaticScrollRef.current = null
                }

                if (scrollClass.isUserScroll && !bottomTripRef.current) {
                    responseAutoScrollRef.current.interrupt()
                }

                syncBottomStateFromOffset(offset)
                scheduleScrollIdle()
                checkBottomTripLanding()

                lastScrollOffsetRef.current = offset
                lastDistanceFromBottomRef.current = distanceFromBottom

                if (previousOffset === null || offset === previousOffset) {
                    return
                }

                updateScrollDirection(offset > previousOffset ? "down" : "up")
            },
            [
                checkBottomTripLanding,
                scheduleScrollIdle,
                syncBottomStateFromOffset,
                updateScrollDirection
            ]
        )

        const handleContentClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
            const target = event.target
            if (
                !(target instanceof Element) ||
                !target.closest("[data-pause-chat-scroll-follow]")
            ) {
                return
            }

            autoFollowPausedUntilRef.current = Date.now() + ACCORDION_SCROLL_FOLLOW_PAUSE_MS
        }, [])

        const scrollToBottom = useCallback(
            (behavior: ScrollBehavior = "auto") => {
                updateBottomState(true)

                const scroller = scrollerRef.current
                if (!scroller) {
                    return
                }

                endBottomTrip()
                cancelSendScrollAnimation({ clearPending: true })
                responseAutoScrollRef.current.interrupt()
                bottomTripRef.current = { corrections: 0 }
                const viewportSize = scroller.clientHeight
                const bottomOffset = scroller.scrollHeight - viewportSize
                // A long glide crosses virtualized rows, whose measuring cuts it short. Cross
                // most of the way at once and glide only the last screen, which is all
                // directly rendered rows.
                if (
                    behavior === "smooth" &&
                    bottomOffset - scroller.scrollTop > viewportSize * BOTTOM_TRIP_GLIDE_SCREENS
                ) {
                    scroller.scrollTo({ top: bottomOffset - viewportSize, behavior: "auto" })
                }
                // A smooth trip keeps the pill until it lands; the scroll samples end it there.
                scroller.scrollTo({
                    top: scroller.scrollHeight,
                    behavior
                })
                checkBottomTripLanding()
            },
            [cancelSendScrollAnimation, checkBottomTripLanding, endBottomTrip, updateBottomState]
        )

        const prepareSendScroll = useCallback(() => {
            endBottomTrip()
            cancelSendScrollAnimation()
            pendingSendScrollRef.current = {
                previousLastUserMessageId: lastUserMessageIdRef.current,
                preSendScrollTop: scrollerRef.current?.scrollTop ?? 0,
                preparedAt: performance.now()
            }
        }, [cancelSendScrollAnimation, endBottomTrip])

        const animateSentUserBubble = useCallback((messageId: string, glideDistancePx: number) => {
            const handoffSource = takeSendHandoffSource()
            sendHandoffCancelRef.current?.()
            sendHandoffCancelRef.current = null

            const userMessages = contentContainerRef.current?.querySelectorAll<HTMLElement>(
                '[data-message-role="user"]'
            )
            const latestUserMessage = userMessages?.[userMessages.length - 1]
            const bubbleElement =
                latestUserMessage?.dataset.messageId === messageId
                    ? latestUserMessage.firstElementChild
                    : null
            if (
                window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
                !(bubbleElement instanceof HTMLElement) ||
                typeof bubbleElement.animate !== "function"
            ) {
                handoffSource?.releaseComposer()
                return
            }

            if (handoffSource) {
                const bubbleTop = bubbleElement.getBoundingClientRect().top
                const flightPx = Math.max(
                    Math.abs(glideDistancePx),
                    Math.abs(handoffSource.textRect.top - (bubbleTop - glideDistancePx))
                )
                sendHandoffCancelRef.current = playSendHandoff({
                    source: handoffSource,
                    bubble: bubbleElement,
                    durationMs:
                        getSendScrollDurationMs(flightPx) + SEND_HANDOFF_CONFIG.extraDurationMs
                })
                return
            }

            // No composer text to hand off (a suggestion or attachment-only send): rise in.
            bubbleElement.animate(
                [
                    { opacity: 0, transform: "translateY(16px)" },
                    { opacity: 1, transform: "translateY(0px)" }
                ],
                {
                    duration: SEND_BUBBLE_ENTRANCE_DURATION_MS,
                    easing: SEND_SCROLL_CSS_EASING
                }
            )
        }, [])

        const recordScrollPosition = useCallback((scroller: HTMLDivElement) => {
            const offset = scroller.scrollTop
            const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
            lastScrollOffsetRef.current = offset
            lastDistanceFromBottomRef.current = Math.max(0, maxScrollTop - offset)
        }, [])

        const stepResponseAutoScroll = useCallback(() => {
            if (useChatStore.getState().targetMode === "edit") return
            if (!isStreamingOrSubmittedRef.current) return
            if (hasPendingSendScroll() || sendScrollAnimationRef.current) return
            if (Date.now() < autoFollowPausedUntilRef.current) return

            const scroller = scrollerRef.current
            if (!scroller) return

            const latest = lastMessageRef.current
            if (latest?.role !== "assistant") return

            const layout = measureScrollLayout(latest.id)
            if (!layout || layout.responseTop === null || layout.responseBottom === null) {
                return
            }

            const result = responseAutoScrollRef.current.step({
                currentScrollTop: scroller.scrollTop,
                responseTop: layout.responseTop,
                responseBottom: layout.responseBottom,
                viewportHeight: layout.viewportHeight,
                trailingHeight: layout.trailingHeight,
                streamingAnchorTopGapPx: layout.streamingAnchorTopGapPx
            })

            if (result.nextScrollTop !== null) {
                const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
                const clampedTarget = Math.min(result.nextScrollTop, maxScrollTop)
                if (clampedTarget > scroller.scrollTop + CHAT_SCROLL_CONFIG.scrollThresholdPx) {
                    const now = performance.now()
                    const existing = programmaticScrollRef.current
                    const from =
                        existing && now - existing.at <= PROGRAMMATIC_SCROLL_WINDOW_MS
                            ? Math.min(existing.from, scroller.scrollTop)
                            : scroller.scrollTop
                    programmaticScrollRef.current = {
                        from,
                        target: clampedTarget,
                        at: now
                    }
                    scroller.scrollTo({ top: clampedTarget, behavior: "auto" })
                    recordScrollPosition(scroller)
                }
            }

            if (result.reachedTopLimit) {
                updateBottomState(false)
            }
        }, [hasPendingSendScroll, measureScrollLayout, recordScrollPosition, updateBottomState])

        const stepResponseAutoScrollRef = useRef(stepResponseAutoScroll)
        stepResponseAutoScrollRef.current = stepResponseAutoScroll

        const startSendScrollAnimation = useCallback(
            (sentMessageId: string, preSendScrollTop?: number) => {
                if (useChatStore.getState().targetMode === "edit") return
                const scroller = scrollerRef.current
                if (!scroller) return

                endBottomTrip()
                cancelSendScrollAnimation()
                lastSentUserMessageIdRef.current = sentMessageId
                updateJumpToBottomVisible(jumpToBottomIntentRef.current.reset())

                const latestAssistantId =
                    lastMessageRef.current?.role === "assistant"
                        ? lastMessageRef.current.id
                        : undefined
                const initialLayout = measureScrollLayout(latestAssistantId)
                if (
                    !initialLayout ||
                    initialLayout.userMessageTop === null ||
                    initialLayout.userMessageBottom === null
                ) {
                    responseAutoScrollRef.current.arm()
                    animateSentUserBubble(sentMessageId, 0)
                    return
                }

                const baselineScrollTop =
                    preSendScrollTop !== undefined
                        ? Math.min(preSendScrollTop, scroller.scrollTop)
                        : scroller.scrollTop
                const initialPlan = computeSendScrollPlan({
                    viewportHeight: initialLayout.viewportHeight,
                    trailingHeight: initialLayout.trailingHeight,
                    userMessageTop: initialLayout.userMessageTop,
                    userMessageBottom: initialLayout.userMessageBottom,
                    currentScrollTop: baselineScrollTop,
                    streamingAnchorTopGapPx: initialLayout.streamingAnchorTopGapPx
                })

                applyReservedResponseSpace(sentMessageId, initialPlan.reservedResponseSpacePx)

                const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
                const initialTargetOffset = Math.min(initialPlan.targetScrollTop, maxScrollTop)
                const armOrStopAfterLanding = (landedOffset: number, maxAnchor: number) => {
                    if (!isStreamingOrSubmittedRef.current) {
                        responseAutoScrollRef.current.reset()
                        syncBottomStateFromOffsetRef.current(landedOffset)
                        return
                    }
                    if (landedOffset >= maxAnchor - CHAT_SCROLL_CONFIG.scrollThresholdPx) {
                        responseAutoScrollRef.current.stop()
                        updateBottomState(false)
                    } else {
                        responseAutoScrollRef.current.arm()
                        syncBottomStateFromOffsetRef.current(landedOffset)
                        stepResponseAutoScrollRef.current()
                    }
                }

                // Short or brand-new threads already have room beneath the sent message, so
                // skip the send glide and simply arm response auto-scroll.
                if (
                    !initialPlan.shouldScroll ||
                    initialTargetOffset <=
                        scroller.scrollTop + SEND_SCROLL_CONFIG.minAnimatedDistancePx
                ) {
                    recordScrollPosition(scroller)
                    armOrStopAfterLanding(
                        scroller.scrollTop,
                        initialPlan.maxResponseAnchorScrollTop
                    )
                    animateSentUserBubble(sentMessageId, 0)
                    return
                }

                const prefersReducedMotion = window.matchMedia(
                    "(prefers-reduced-motion: reduce)"
                ).matches
                const startOffset = resolveSendScrollStartOffset({
                    currentOffset: scroller.scrollTop,
                    targetOffset: initialTargetOffset,
                    viewportSize: scroller.clientHeight
                })
                const distance = initialTargetOffset - startOffset

                if (prefersReducedMotion || distance < SEND_SCROLL_CONFIG.minAnimatedDistancePx) {
                    programmaticScrollRef.current = {
                        from: scroller.scrollTop,
                        target: initialTargetOffset,
                        at: performance.now()
                    }
                    scroller.scrollTo({ top: initialTargetOffset, behavior: "auto" })
                    recordScrollPosition(scroller)
                    armOrStopAfterLanding(
                        scroller.scrollTop,
                        initialPlan.maxResponseAnchorScrollTop
                    )
                    animateSentUserBubble(sentMessageId, 0)
                    return
                }

                // Yield response auto-scroll while the send glide owns scrollTop.
                responseAutoScrollRef.current.reset()
                updateBottomState(
                    initialTargetOffset <
                        initialPlan.maxResponseAnchorScrollTop -
                            CHAT_SCROLL_CONFIG.scrollThresholdPx
                )

                // The clock starts on the first painted frame, not here: the send's commit is
                // heavy, and a clock started now would spend most of the glide before the
                // reader sees any of it.
                let animation: ReturnType<typeof createSendScrollAnimation> | null = null
                let highestTargetOffset = initialTargetOffset
                let settledInitialTarget = false

                const tick = (frameTime: number) => {
                    const activeScroller = scrollerRef.current
                    if (!activeScroller || !sendScrollAnimationRef.current) {
                        sendScrollAnimationRef.current = null
                        return
                    }

                    const liveAssistantId =
                        lastMessageRef.current?.role === "assistant"
                            ? lastMessageRef.current.id
                            : undefined
                    const liveLayout = measureScrollLayout(liveAssistantId)
                    if (
                        !liveLayout ||
                        liveLayout.userMessageTop === null ||
                        liveLayout.userMessageBottom === null
                    ) {
                        sendScrollAnimationRef.current = null
                        return
                    }

                    const livePlan = computeSendScrollPlan({
                        viewportHeight: liveLayout.viewportHeight,
                        trailingHeight: liveLayout.trailingHeight,
                        userMessageTop: liveLayout.userMessageTop,
                        userMessageBottom: liveLayout.userMessageBottom,
                        currentScrollTop: startOffset,
                        streamingAnchorTopGapPx: liveLayout.streamingAnchorTopGapPx
                    })

                    // On the first painted frame, composer ResizeObserver has updated
                    // --chat-composer-height after clearing the draft. Re-settle reserved space
                    // before launching the curve so a tall cleared draft never overshoots.
                    if (!settledInitialTarget) {
                        settledInitialTarget = true
                        applyReservedResponseSpace(sentMessageId, livePlan.reservedResponseSpacePx)
                    }

                    const liveMaxScrollTop = Math.max(
                        0,
                        activeScroller.scrollHeight - activeScroller.clientHeight
                    )
                    const liveRequiredScrollTop =
                        liveLayout.responseBottom !== null
                            ? Math.max(
                                  0,
                                  liveLayout.responseBottom +
                                      liveLayout.trailingHeight -
                                      liveLayout.viewportHeight
                              )
                            : 0
                    const rawTarget = Math.min(
                        Math.max(livePlan.targetScrollTop, liveRequiredScrollTop),
                        livePlan.maxResponseAnchorScrollTop
                    )
                    const settledTarget = Math.min(liveMaxScrollTop, rawTarget)

                    if (!animation) {
                        if (
                            settledTarget <=
                            startOffset + SEND_SCROLL_CONFIG.minAnimatedDistancePx
                        ) {
                            sendScrollAnimationRef.current = null
                            armOrStopAfterLanding(
                                activeScroller.scrollTop,
                                livePlan.maxResponseAnchorScrollTop
                            )
                            return
                        }
                        highestTargetOffset = settledTarget
                        animation = createSendScrollAnimation({
                            startOffset,
                            initialTargetOffset: settledTarget,
                            startTime: frameTime
                        })
                    }

                    // Keep the glide target monotonically non-decreasing within the live scroll
                    // range so mid-flight message state changes never fling the view back up.
                    const targetOffset = Math.min(
                        liveMaxScrollTop,
                        Math.max(highestTargetOffset, settledTarget)
                    )
                    highestTargetOffset = targetOffset

                    const { offset, done } = animation.step({
                        time: frameTime,
                        targetOffset
                    })

                    activeScroller.scrollTop = offset
                    recordScrollPosition(activeScroller)

                    if (done) {
                        sendScrollAnimationRef.current = null
                        programmaticScrollRef.current = {
                            from: startOffset,
                            target: activeScroller.scrollTop,
                            at: performance.now()
                        }
                        updateJumpToBottomVisible(jumpToBottomIntentRef.current.reset())
                        armOrStopAfterLanding(
                            activeScroller.scrollTop,
                            livePlan.maxResponseAnchorScrollTop
                        )
                        return
                    }

                    sendScrollAnimationRef.current = {
                        frameId: requestAnimationFrame(tick),
                        messageId: sentMessageId
                    }
                }

                sendScrollAnimationRef.current = {
                    frameId: requestAnimationFrame(tick),
                    messageId: sentMessageId
                }

                if (startOffset !== scroller.scrollTop) {
                    scroller.scrollTo({ top: startOffset, behavior: "auto" })
                    recordScrollPosition(scroller)
                }

                // After the glide's frame is queued, so each frame the handoff reads the
                // bubble where the glide has just put it.
                animateSentUserBubble(sentMessageId, distance)
            },
            [
                animateSentUserBubble,
                applyReservedResponseSpace,
                cancelSendScrollAnimation,
                endBottomTrip,
                measureScrollLayout,
                recordScrollPosition,
                updateBottomState,
                updateJumpToBottomVisible
            ]
        )

        const scrollToMessage = useCallback(
            (messageId: string) => {
                const scroller = scrollerRef.current
                if (!scroller) return

                const element = scroller.querySelector<HTMLElement>(
                    `[data-message-id="${CSS.escape(messageId)}"]`
                )
                if (element) {
                    const headerHeight = readRootLengthPx("--app-header-height")
                    const scrollerRect = scroller.getBoundingClientRect()
                    const elementRect = element.getBoundingClientRect()
                    const targetTop = Math.max(
                        0,
                        scroller.scrollTop + elementRect.top - scrollerRect.top - headerHeight - 12
                    )
                    scroller.scrollTo({ top: targetTop, behavior: "smooth" })
                    return
                }

                const messageIndex = messages.findIndex((message) => message.id === messageId)
                if (messageIndex >= 0) {
                    virtualizerRef.current?.scrollToIndex(messageIndex, {
                        align: "start",
                        smooth: true
                    })
                }
            },
            [messages]
        )

        useImperativeHandle(
            ref,
            () => ({
                scrollToBottom,
                prepareSendScroll,
                scrollToMessage
            }),
            [prepareSendScroll, scrollToBottom, scrollToMessage]
        )

        const lastUserMessage = useMemo(
            () => [...messages].reverse().find((message) => message.role === "user"),
            [messages]
        )
        lastUserMessageIdRef.current = lastUserMessage?.id

        const activeReservedSpacePx = useMemo(() => {
            if (!reservedResponseSpace) return 0
            if (lastUserMessage?.id === reservedResponseSpace.userMessageId) {
                return reservedResponseSpace.heightPx
            }
            // Carry the previous turn's reserved height onto the incoming loader until
            // useLayoutEffect measures the newly committed user message, preventing a
            // 1-frame scrollHeight collapse and browser scrollTop clamp.
            if (
                pendingSendScrollRef.current &&
                showTypingLoader &&
                lastMessage?.role !== "assistant"
            ) {
                return reservedResponseSpace.heightPx
            }
            return 0
        }, [lastMessage?.role, lastUserMessage?.id, reservedResponseSpace, showTypingLoader])

        const responseSlotStyle = useMemo(
            () =>
                activeReservedSpacePx > 0 ? { minHeight: `${activeReservedSpacePx}px` } : undefined,
            [activeReservedSpacePx]
        )
        const handleSwitchModel = useMemo(
            () =>
                lastUserMessage
                    ? (modelId: string) =>
                          stableOnRetry(lastUserMessage, { modelIdOverride: modelId })
                    : undefined,
            [lastUserMessage, stableOnRetry]
        )
        const messageRows = useMemo(() => {
            let nearestUserMessage: UIMessage | undefined

            return messages.map((message, index) => {
                const isStreamingMessage = status === "streaming" && message.id === lastMessage?.id
                const isEditing =
                    !copyOnlyActions && targetFromMessageId === message.id && targetMode === "edit"
                const shouldUseLiveFingerprint = isStreamingMessage || isEditing

                const row = {
                    message,
                    retryMessage: message.role === "assistant" ? nearestUserMessage : undefined,
                    isFirstMessage: index === 0,
                    renderFingerprint:
                        renderFingerprints[message.id] ?? `${message.role}:${message.id}`,
                    liveRenderFingerprint: shouldUseLiveFingerprint
                        ? getMessageRenderFingerprint(message)
                        : undefined,
                    footerMetadataKey:
                        message.role === "assistant"
                            ? getMessageFooterMetadataKey(message)
                            : undefined,
                    isStreamingMessage,
                    isEditing,
                    hasActiveTarget
                }
                if (message.role === "user") nearestUserMessage = message
                return row
            })
        }, [
            hasActiveTarget,
            lastMessage?.id,
            messages,
            renderFingerprints,
            status,
            targetFromMessageId,
            targetMode,
            copyOnlyActions
        ])

        const knownVideos = useMemo(() => collectKnownVideos(messages), [messages])

        const keepMountedIndexes = useMemo(() => {
            const alwaysMountedIndexes = new Set<number>()

            if (targetFromMessageId) {
                const activeIndex = messages.findIndex(
                    (message) => message.id === targetFromMessageId
                )
                if (activeIndex >= 0 && activeIndex < virtualizedMessageCount) {
                    alwaysMountedIndexes.add(activeIndex)
                }
            }

            return [...alwaysMountedIndexes].sort((a, b) => a - b)
        }, [messages, targetFromMessageId, virtualizedMessageCount])

        const typingLoader = (
            <div
                className={cn(
                    "flex h-7 items-center",
                    (messages.length === 0 ||
                        (messages.length === 1 && lastMessage?.role === "assistant")) &&
                        "mt-12"
                )}
            >
                <Loader variant="typing" size="md" />
            </div>
        )
        const errorNotice =
            status === "error" &&
            !lastMessage?.parts.some((part) => part.type === "data-context-error") ? (
                <ChatErrorNotice
                    error={error}
                    onRetry={lastUserMessage ? () => stableOnRetry(lastUserMessage) : undefined}
                    onSwitchModel={handleSwitchModel}
                />
            ) : null
        const rendersTrailingResponseSlot =
            lastMessage?.role !== "assistant" && (showTypingLoader || activeReservedSpacePx > 0)
        const renderedMessageRows = messageRows.map((row, index) => {
            const isLastAssistantRow =
                row.message.role === "assistant" && row.message.id === lastMessage?.id
            const isDirectRow = index >= virtualizedMessageCount
            const deferOffscreenContent =
                isDirectRow &&
                index < messageRows.length - DEFERRED_TAIL_ROW_COUNT &&
                !row.isEditing &&
                !row.isStreamingMessage
            return (
                <div
                    key={row.message.id}
                    ref={isLastAssistantRow ? responseSlotRef : undefined}
                    style={isLastAssistantRow ? responseSlotStyle : undefined}
                >
                    {showTypingLoader && isLastAssistantRow ? (
                        typingLoader
                    ) : (
                        <MessageRow
                            message={row.message}
                            renderFingerprint={row.renderFingerprint}
                            liveRenderFingerprint={row.liveRenderFingerprint}
                            footerMetadataKey={row.footerMetadataKey}
                            isStreamingMessage={row.isStreamingMessage}
                            isEditing={row.isEditing}
                            initialConfig={
                                row.isEditing
                                    ? getRetryTargetAssistantConfig(
                                          messages as Parameters<
                                              typeof getRetryTargetAssistantConfig
                                          >[0],
                                          row.message.id
                                      )
                                    : undefined
                            }
                            folderId={folderId}
                            isFirstMessage={row.isFirstMessage}
                            hasActiveTarget={row.hasActiveTarget}
                            retryMessage={row.retryMessage}
                            onRetry={onRetry ? stableOnRetry : undefined}
                            onSwitchModel={copyOnlyActions ? undefined : handleSwitchModel}
                            onBranch={onBranch ? stableOnBranch : undefined}
                            onEdit={copyOnlyActions ? undefined : handleEdit}
                            onSaveEdit={handleSaveEdit}
                            onCancelEdit={handleCancelEdit}
                            onFilePreview={handleFilePreview}
                            requiresVisionForModelSelection={threadHasVisionImageAttachments}
                            requiresNativePdfForModelSelection={threadHasPdfAttachments}
                            threadId={threadId}
                            sharedThreadId={sharedThreadId}
                            copyOnlyActions={copyOnlyActions}
                            containContent={isDirectRow}
                            deferOffscreenContent={deferOffscreenContent}
                        />
                    )}
                </div>
            )
        })
        const virtualizedMessageRows = renderedMessageRows.slice(0, virtualizedMessageCount)
        const directMessageRows = renderedMessageRows.slice(virtualizedMessageCount)

        useLayoutEffect(() => {
            void messages.length
            void lastMessage?.id
            void status
            void showTypingLoader

            const wasStreaming = wasStreamingOrSubmittedRef.current
            wasStreamingOrSubmittedRef.current = isStreamingOrSubmitted

            const pendingSend = hasPendingSendScroll() ? pendingSendScrollRef.current : null
            if (pendingSend) {
                if (
                    lastUserMessage?.id &&
                    lastUserMessage.id !== pendingSend.previousLastUserMessageId
                ) {
                    pendingSendScrollRef.current = null
                    startSendScrollAnimation(lastUserMessage.id, pendingSend.preSendScrollTop)
                    return
                }
                if (status === "error") {
                    pendingSendScrollRef.current = null
                } else {
                    // Wait for the newly sent user message to commit instead of snapping early.
                    return
                }
            }

            if (sendScrollAnimationRef.current) {
                return
            }

            if (!isStreamingOrSubmitted) {
                if (wasStreaming) {
                    responseAutoScrollRef.current.reset()
                }
                return
            }

            // A non-send turn started (retry, edit-and-retry, or remote stream): reset any stale
            // state from earlier turns and arm response auto-scroll only if the response start is
            // currently in view and above the top cap.
            if (!wasStreaming) {
                responseAutoScrollRef.current.reset()
                const scroller = scrollerRef.current
                const layout = measureScrollLayout(
                    lastMessage?.role === "assistant" ? lastMessage.id : undefined
                )
                if (
                    scroller &&
                    layout &&
                    layout.responseTop !== null &&
                    canArmForVisibleResponse({
                        currentScrollTop: scroller.scrollTop,
                        responseTop: layout.responseTop,
                        viewportHeight: layout.viewportHeight,
                        streamingAnchorTopGapPx: layout.streamingAnchorTopGapPx
                    })
                ) {
                    responseAutoScrollRef.current.arm()
                } else {
                    responseAutoScrollRef.current.stop()
                }
            }

            stepResponseAutoScroll()
        }, [
            hasPendingSendScroll,
            isStreamingOrSubmitted,
            lastMessage?.id,
            lastMessage?.role,
            lastUserMessage?.id,
            measureScrollLayout,
            messages.length,
            showTypingLoader,
            startSendScrollAnimation,
            status,
            stepResponseAutoScroll
        ])

        useEffect(() => {
            updateBottomState(true)
        }, [updateBottomState])

        useEffect(() => {
            if (
                lastMessage?.role !== "assistant" ||
                !("metadata" in lastMessage) ||
                !lastMessage.metadata ||
                lastMessageFooterMetadataKey === undefined
            ) {
                return
            }

            useMessageFooterStore
                .getState()
                .setFooterMetadata(lastMessage.id, lastMessage.metadata as AssistantMessageMetadata)
        }, [lastMessage?.id, lastMessage, lastMessageFooterMetadataKey])

        useEffect(() => {
            void threadKey

            const previousThreadId = previousThreadIdRef.current
            previousThreadIdRef.current = threadId

            // Creating a new thread swaps threadKey from "chat" (or folder id) to the
            // persisted thread id once POST /chat returns. Preserve the in-flight glide,
            // reserved response space, and response auto-scroll state instead of resetting
            // and jumping to the bottom.
            if (
                isAdoptedNewThreadTransition({
                    previousThreadId,
                    nextThreadId: threadId,
                    lastSentUserMessageId: lastSentUserMessageIdRef.current,
                    currentLastUserMessageId: lastUserMessageIdRef.current
                })
            ) {
                return
            }

            endBottomTrip()
            cancelSendScrollAnimation({ clearPending: true })
            responseAutoScrollRef.current.reset()
            programmaticScrollRef.current = null
            lastSentUserMessageIdRef.current = undefined
            reservedResponseSpaceRef.current = null
            setReservedResponseSpace(null)
            lastScrollOffsetRef.current = null
            lastDistanceFromBottomRef.current = null
            if (scrollIdleTimerRef.current !== null) {
                clearTimeout(scrollIdleTimerRef.current)
                scrollIdleTimerRef.current = null
            }
            updateScrollDirection("idle")
            updateBottomState(true)
            updateJumpToBottomVisible(jumpToBottomIntentRef.current.reset())

            const frameId = requestAnimationFrame(() => {
                scrollToBottom("auto")
            })

            return () => {
                cancelAnimationFrame(frameId)
            }
        }, [
            cancelSendScrollAnimation,
            endBottomTrip,
            scrollToBottom,
            threadId,
            threadKey,
            updateBottomState,
            updateJumpToBottomVisible,
            updateScrollDirection
        ])

        useEffect(() => {
            const target = contentContainerRef.current
            if (!target || typeof ResizeObserver === "undefined") {
                return
            }

            let frameId: number | null = null
            let previousWidth = 0
            const observer = new ResizeObserver((entries) => {
                // Narrowing the chat adds wrapped lines above the bottom. Preserve a
                // reader's bottom position without taking over an active response.
                const width = entries.find((entry) => entry.target === target)?.contentRect.width
                if (width) {
                    const changed = previousWidth > 0 && previousWidth !== width
                    previousWidth = width
                    const scroller = scrollerRef.current
                    if (
                        changed &&
                        scroller &&
                        isAtBottomRef.current &&
                        !isStreamingOrSubmittedRef.current &&
                        !hasPendingSendScroll() &&
                        !sendScrollAnimationRef.current
                    ) {
                        scroller.scrollTop = scroller.scrollHeight
                    }
                }
                const mode = responseAutoScrollRef.current.getMode()
                if (
                    !isStreamingOrSubmittedRef.current ||
                    hasPendingSendScroll() ||
                    sendScrollAnimationRef.current ||
                    (mode !== "armed" && mode !== "following") ||
                    Date.now() < autoFollowPausedUntilRef.current
                ) {
                    return
                }

                if (frameId !== null) {
                    cancelAnimationFrame(frameId)
                }

                frameId = requestAnimationFrame(() => {
                    frameId = null
                    stepResponseAutoScrollRef.current()
                })
            })

            observer.observe(target)
            if (lastMessage?.role === "assistant" && !showTypingLoader) {
                const assistantElement = target.querySelector<HTMLElement>(
                    `[data-message-id="${CSS.escape(lastMessage.id)}"]`
                )
                if (assistantElement) {
                    observer.observe(assistantElement)
                }
            }

            return () => {
                if (frameId !== null) {
                    cancelAnimationFrame(frameId)
                }
                observer.disconnect()
            }
        }, [hasPendingSendScroll, lastMessage?.id, lastMessage?.role, showTypingLoader])

        useEffect(() => {
            if (!onQuoteSelection) {
                return
            }

            const scroller = scrollerRef.current

            // The edit composer sits in the thread but has its own formatting toolbar.
            const isNodeWithinThread = (node: Node | null) => {
                const container = contentContainerRef.current
                const element =
                    node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement
                if (!container || !element) {
                    return false
                }

                return (
                    container.contains(element) && !element.closest('[data-slot="prompt-editor"]')
                )
            }

            const updateQuoteSelection = () => {
                const selection = window.getSelection()

                if (
                    !selection ||
                    selection.rangeCount === 0 ||
                    selection.isCollapsed ||
                    !isNodeWithinThread(selection.anchorNode) ||
                    !isNodeWithinThread(selection.focusNode)
                ) {
                    setQuoteSelection(null)
                    return
                }

                const selectionText = formatQuotedSelection(selection.toString())
                if (!selectionText) {
                    setQuoteSelection(null)
                    return
                }

                const range = selection.getRangeAt(0)
                const rect = range.getBoundingClientRect()
                const fallbackRect = range.getClientRects()[0]
                const targetRect = rect.width > 0 || rect.height > 0 ? rect : fallbackRect

                if (!targetRect) {
                    setQuoteSelection(null)
                    return
                }

                setQuoteSelection({
                    selection: selection.toString(),
                    // The quote control is a square button.
                    ...getSelectionToolbarPosition(targetRect, SELECTION_TOOLBAR_HEIGHT_PX, {
                        width: window.innerWidth,
                        height: window.innerHeight
                    })
                })
            }

            const clearQuoteSelection = () => {
                setQuoteSelection(null)
            }

            document.addEventListener("selectionchange", updateQuoteSelection)
            window.addEventListener("resize", updateQuoteSelection)
            scroller?.addEventListener("scroll", updateQuoteSelection, { passive: true })

            return () => {
                document.removeEventListener("selectionchange", updateQuoteSelection)
                window.removeEventListener("resize", updateQuoteSelection)
                scroller?.removeEventListener("scroll", updateQuoteSelection)
                clearQuoteSelection()
            }
        }, [onQuoteSelection])

        return (
            <KnownVideosContext.Provider value={knownVideos}>
                <div
                    className={cn(
                        "h-[calc(100dvh-var(--app-header-height)+var(--chat-composer-overlap))] w-full shrink-0 overflow-y-auto p-4 pt-6 [contain:strict] md:[scrollbar-gutter:stable_both-edges]",
                        (shouldVirtualize || isStreamingOrSubmitted) && "[overflow-anchor:none]"
                    )}
                    ref={scrollerRef}
                    onScroll={
                        shouldVirtualize
                            ? undefined
                            : (event) => handleScroll(event.currentTarget.scrollTop)
                    }
                >
                    <div
                        ref={paddedWrapperRef}
                        data-chat-messages-padding
                        className={cn(
                            // Room for the docked composer, plus the temporary chat's Keep pill
                            // when it floats above it.
                            "mx-auto w-full pb-[max(7.5rem,calc(var(--chat-composer-height,0px)_+_var(--chat-keep-pill-space,0px)))]",
                            getChatWidthClass(chatWidthState.chatWidth)
                        )}
                    >
                        <div ref={contentContainerRef} onClickCapture={handleContentClickCapture}>
                            {shouldVirtualize ? (
                                <Virtualizer
                                    ref={virtualizerRef}
                                    scrollRef={scrollerRef}
                                    bufferSize={MESSAGE_VIRTUALIZER_BUFFER}
                                    itemSize={MESSAGE_VIRTUALIZER_ITEM_SIZE}
                                    keepMounted={keepMountedIndexes}
                                    onScroll={handleScroll}
                                >
                                    {virtualizedMessageRows}
                                </Virtualizer>
                            ) : null}
                            {directMessageRows}

                            {/* A failed send keeps its reserved room, so the notice sits inside it,
                                right under the message, instead of below the composer. */}
                            {rendersTrailingResponseSlot ? (
                                <div ref={responseSlotRef} style={responseSlotStyle}>
                                    {showTypingLoader ? typingLoader : errorNotice}
                                </div>
                            ) : (
                                errorNotice
                            )}

                            <div ref={trailingSpacerRef} className="min-h-12" aria-hidden="true" />
                        </div>
                    </div>
                </div>

                {quoteSelection && onQuoteSelection && (
                    <FloatingSelectionToolbar position={quoteSelection}>
                        <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="glass-surface pointer-events-auto size-8 rounded-md border text-foreground hover:bg-accent"
                            aria-label="Quote Selection"
                            title="Quote Selection"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                                onQuoteSelection(quoteSelection.selection)
                                setQuoteSelection(null)
                                window.getSelection()?.removeAllRanges()
                            }}
                        >
                            <Quote className="size-4" />
                        </Button>
                    </FloatingSelectionToolbar>
                )}

                <Dialog
                    open={previewDialogOpen}
                    onOpenChange={(open) => {
                        setPreviewDialogOpen(open)
                        if (!open) {
                            setTimeout(() => setPreviewFile(null), 100)
                        }
                    }}
                >
                    <DialogContent
                        showCloseButton={false}
                        className="md:!max-w-[min(90vw,60rem)] grid max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden p-3 sm:gap-4 sm:p-6"
                    >
                        {previewFile && (
                            <>
                                <DialogHeader className="min-w-0">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <DialogTitle className="flex min-w-0 flex-1 items-center gap-2 text-left">
                                            <span className="shrink-0">
                                                {getFileIcon(previewFile)}
                                            </span>
                                            <span className="truncate">
                                                {fileName || "Unknown file"}
                                            </span>
                                        </DialogTitle>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={previewDownloadPending}
                                            onClick={() => void handlePreviewDownload()}
                                            className="size-8 shrink-0 px-0 sm:h-8 sm:w-auto sm:px-3"
                                            aria-label={`Download ${fileName || "file"}`}
                                            title="Download"
                                        >
                                            {previewDownloadPending ? (
                                                <Loader size="sm" className="sm:mr-2" />
                                            ) : (
                                                <Download className="size-4 sm:mr-2" />
                                            )}
                                            <span className="hidden sm:inline">Download</span>
                                        </Button>
                                        <DialogClose asChild>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 shrink-0"
                                                aria-label="Close Preview"
                                                title="Close"
                                            >
                                                <X className="size-4" />
                                            </Button>
                                        </DialogClose>
                                    </div>
                                </DialogHeader>
                                {renderFilePreview()}
                            </>
                        )}
                    </DialogContent>
                </Dialog>
            </KnownVideosContext.Provider>
        )
    }
)

export const Messages = memo(MessagesInner)

Messages.displayName = "Messages"
