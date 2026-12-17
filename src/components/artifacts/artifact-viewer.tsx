import { CopyStateIcon } from "@/components/copy-state-icon"
import { HighlightedCodeblock } from "@/components/highlighted-codeblock"
import { PdfFilePreview } from "@/components/pdf-file-preview"
import { NativeChartRenderer } from "@/components/renderers/native-chart-tool"
import { NativeNetworkRenderer } from "@/components/renderers/native-network-tool"
import { SilkAppFrame, type SilkAppFrameStatus } from "@/components/silk-app/silk-app-frame"
import { streamdownComponents, streamdownPlugins } from "@/components/streamdown-config"
import { TabularFilePreview } from "@/components/tabular-file-preview"
import { Button } from "@/components/ui/button"
import { Loader } from "@/components/ui/loader"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { api } from "@/convex/_generated/api"
import type { ReadComputerFileResult } from "@/convex/computers_node"
import {
    type ArtifactPreviewMode,
    canRenderMarkdown,
    formatArtifactFileSize,
    formatTruncatedPreviewNotice,
    getArtifactFileKind,
    getFileToggleMode,
    getPreviewToggleLabel,
    inferArtifactCodeLanguage,
    isArtifactSvg,
    isArtifactTextKind,
    readAllRenderPreferences,
    readLimitedTextResponse,
    writeRenderPreference
} from "@/lib/artifact-file-preview"
import { resolvePublicFileUrl } from "@/lib/r2-public-url"
import { truncateTextPreview } from "@/lib/tabular-file-preview"
import type { ThreadArtifact } from "@/lib/thread-artifacts"
import { cn, copyToClipboard, downloadUrl } from "@/lib/utils"
import { useAction } from "convex/react"
import {
    AppWindow,
    ArrowLeft,
    BarChart3,
    CircleAlert,
    Code2,
    Download,
    Eye,
    FileAudio,
    FileCode2,
    FileSpreadsheet,
    FileText,
    FileType,
    FileType2,
    FileVideo,
    GitBranch,
    Image as ImageIcon,
    Loader2,
    MessageSquare,
    Network,
    Table2,
    X
} from "lucide-react"
import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { Streamdown } from "streamdown"

const ArtifactPreview = lazy(async () => {
    const mod = await import("@/components/artifact-preview")
    return { default: mod.ArtifactPreview }
})

export type SelectedArtifact =
    | { source: "thread"; artifact: ThreadArtifact }
    | { source: "computer"; path: string; name: string }

const decodeBase64ToBytes = (base64: string) => {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index)
    }
    return bytes
}

const triggerBlobDownload = (blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = objectUrl
    anchor.download = filename
    anchor.hidden = true
    document.body.appendChild(anchor)
    try {
        anchor.click()
    } finally {
        anchor.remove()
        URL.revokeObjectURL(objectUrl)
    }
}

export function ArtifactFileIcon({
    filename,
    mediaType,
    className = "size-4 shrink-0 text-muted-foreground"
}: {
    filename: string
    mediaType?: string
    className?: string
}) {
    switch (getArtifactFileKind(filename, mediaType)) {
        case "table":
            return <FileSpreadsheet className={className} />
        case "image":
            return <ImageIcon className={className} />
        case "pdf":
            return <FileType2 className={className} />
        case "markdown":
        case "text":
            return <FileText className={className} />
        case "mermaid":
            return <GitBranch className={className} />
        case "html":
        case "code":
            return <FileCode2 className={className} />
        case "audio":
            return <FileAudio className={className} />
        case "video":
            return <FileVideo className={className} />
        case "binary":
            return <FileType className={className} />
    }
}

export function ThreadArtifactIcon({
    artifact,
    className = "size-4 shrink-0 text-muted-foreground"
}: {
    artifact: ThreadArtifact
    className?: string
}) {
    switch (artifact.kind) {
        case "file":
            return (
                <ArtifactFileIcon
                    filename={artifact.title}
                    mediaType={artifact.mediaType}
                    className={className}
                />
            )
        case "silk-app":
            return <AppWindow className={className} />
        case "chart":
            return <BarChart3 className={className} />
        case "network":
            return <Network className={className} />
        case "code-artifact":
            if (artifact.language === "mermaid") return <GitBranch className={className} />
            return <FileCode2 className={className} />
    }
}

function PreviewLoadingState() {
    return (
        <div className="flex min-h-48 items-center justify-center gap-2 text-muted-foreground text-sm">
            <Loader size="sm" />
            Loading preview...
        </div>
    )
}

function PreviewNoticeCard({
    title,
    description,
    tone = "muted",
    action
}: {
    title: string
    description?: string
    tone?: "muted" | "error"
    action?: React.ReactNode
}) {
    const containerClass =
        tone === "error"
            ? "m-4 rounded-[var(--radius-md)] border border-destructive/30 bg-destructive/10 p-4 text-sm"
            : "m-4 rounded-[var(--radius-md)] border border-border bg-muted/40 p-4 text-sm"
    const titleClass =
        tone === "error" ? "font-medium text-destructive" : "font-medium text-foreground"
    const descriptionClass =
        tone === "error" ? "mt-1 text-destructive/80 text-xs" : "mt-1 text-muted-foreground text-xs"

    return (
        <div role={tone === "error" ? "alert" : undefined} className={containerClass}>
            <p className={titleClass}>{title}</p>
            {description && <p className={descriptionClass}>{description}</p>}
            {action && <div className="mt-3 flex flex-wrap items-center gap-2">{action}</div>}
        </div>
    )
}

function RenderedMarkdownPreview({ content }: { content: string }) {
    return (
        <div className="prose prose-sm dark:prose-invert max-w-none p-4">
            <Streamdown
                components={streamdownComponents}
                controls={false}
                linkSafety={{ enabled: false }}
                mode="static"
                plugins={streamdownPlugins}
            >
                {content}
            </Streamdown>
        </div>
    )
}

function RenderedCodePreview({
    source,
    language,
    truncated = false,
    truncatedNotice,
    wrap = false
}: {
    source: string
    language: string
    truncated?: boolean
    truncatedNotice?: string
    wrap?: boolean
}) {
    const preview = useMemo(() => truncateTextPreview(source), [source])
    const usePlainViewer = truncated || preview.truncated

    return (
        <div className="space-y-2 p-3">
            {truncatedNotice && (
                <p
                    role="status"
                    className="rounded-[var(--radius-md)] border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-xs"
                >
                    {truncatedNotice}
                </p>
            )}
            {usePlainViewer ? (
                <pre
                    className={cn(
                        "font-mono text-foreground text-xs leading-relaxed",
                        wrap ? "whitespace-pre-wrap break-words" : "overflow-x-auto whitespace-pre"
                    )}
                >
                    {source}
                </pre>
            ) : (
                <HighlightedCodeblock source={source} language={language} bare wrap={wrap} />
            )}
        </div>
    )
}

function SilkAppViewerBody({
    code,
    title,
    rendered
}: {
    code: string
    title: string
    rendered: boolean
}) {
    const [status, setStatus] = useState<SilkAppFrameStatus>({ status: "loading" })

    if (!rendered) {
        return <RenderedCodePreview source={code} language="tsx" />
    }

    return (
        <div className="relative h-full min-h-72 w-full bg-card">
            {status.status === "loading" && (
                <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-muted-foreground text-sm">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    Starting app...
                </div>
            )}
            {status.status === "error" ? (
                <div className="m-4 flex items-start gap-2 rounded-[var(--radius-md)] border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive text-sm">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                        <p>The app couldn&apos;t run.</p>
                        <p className="mt-0.5 break-words font-mono text-destructive/80 text-xs">
                            {status.message}
                        </p>
                    </div>
                </div>
            ) : (
                <SilkAppFrame
                    code={code}
                    mode="expanded"
                    title={title}
                    onStatusChange={setStatus}
                    className="h-full min-h-72 w-full"
                />
            )}
        </div>
    )
}

type RemoteTextState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "ready"; text: string; byteLength: number; truncated: boolean }
    | { status: "binary" }
    | { status: "error" }

export const ArtifactViewer = memo(function ArtifactViewer({
    selection,
    onBack,
    onClose,
    onJumpToMessage
}: {
    selection: SelectedArtifact
    onBack: () => void
    onClose?: () => void
    onJumpToMessage?: (messageId: string) => void
}) {
    const readComputerFile = useAction(api.computers_node.readComputerFile)
    const [renderPreferences, setRenderPreferences] =
        useState<Record<ArtifactPreviewMode, boolean>>(readAllRenderPreferences)
    const [copied, setCopied] = useState(false)
    const [downloading, setDownloading] = useState(false)
    const [mediaError, setMediaError] = useState(false)
    const [remoteRetryCount, setRemoteRetryCount] = useState(0)
    const [remoteText, setRemoteText] = useState<RemoteTextState>({ status: "idle" })
    const [computerState, setComputerState] = useState<
        { status: "loading" } | { status: "done"; result: ReadComputerFileResult }
    >({ status: "loading" })
    const [computerBlobUrl, setComputerBlobUrl] = useState<string | null>(null)

    const threadFileUrl =
        selection.source === "thread" && selection.artifact.kind === "file"
            ? resolvePublicFileUrl(selection.artifact.url)
            : null

    const threadFileKind = useMemo(() => {
        if (selection.source !== "thread" || selection.artifact.kind !== "file") return null
        return getArtifactFileKind(selection.artifact.title, selection.artifact.mediaType)
    }, [selection])

    const computerFileKind = useMemo(() => {
        if (selection.source !== "computer") return null
        if (computerState.status === "done" && computerState.result.status === "ready") {
            return getArtifactFileKind(
                computerState.result.filename,
                computerState.result.mediaType
            )
        }
        return getArtifactFileKind(selection.name)
    }, [computerState, selection])

    // biome-ignore lint/correctness/useExhaustiveDependencies: reset media error whenever the selection changes.
    useEffect(() => {
        setMediaError(false)
    }, [selection])

    // Fetch bounded text for delivered text/markdown/mermaid/html/table/code files.
    // biome-ignore lint/correctness/useExhaustiveDependencies: remoteRetryCount intentionally retries the fetch.
    useEffect(() => {
        if (
            selection.source !== "thread" ||
            selection.artifact.kind !== "file" ||
            !threadFileUrl ||
            !threadFileKind ||
            !isArtifactTextKind(threadFileKind)
        ) {
            setRemoteText({ status: "idle" })
            return
        }

        const controller = new AbortController()
        setRemoteText({ status: "loading" })

        void (async () => {
            try {
                const response = await fetch(threadFileUrl, { signal: controller.signal })
                if (!response.ok) throw new Error(`HTTP ${response.status}`)
                const loaded = await readLimitedTextResponse(response)
                if (controller.signal.aborted) return
                if (loaded.kind === "binary") {
                    setRemoteText({ status: "binary" })
                } else {
                    setRemoteText({
                        status: "ready",
                        text: loaded.text,
                        byteLength: loaded.byteLength,
                        truncated: loaded.truncated
                    })
                }
            } catch {
                if (!controller.signal.aborted) {
                    setRemoteText({ status: "error" })
                }
            }
        })()

        return () => controller.abort()
    }, [selection, threadFileKind, threadFileUrl, remoteRetryCount])

    const loadComputerFile = useCallback(
        async (path: string, wake: boolean) => {
            setComputerState({ status: "loading" })
            try {
                const result = await readComputerFile({ path, mode: "preview", wake })
                setComputerState({ status: "done", result })
            } catch (error) {
                setComputerState({
                    status: "done",
                    result: {
                        status: "error",
                        message: error instanceof Error ? error.message : "Could not read this file"
                    }
                })
            }
        },
        [readComputerFile]
    )

    useEffect(() => {
        if (selection.source !== "computer") return
        void loadComputerFile(selection.path, false)
    }, [loadComputerFile, selection])

    // Turn base64 or SVG computer previews into a temporary Blob URL for media/PDF viewers.
    useEffect(() => {
        if (
            selection.source !== "computer" ||
            computerState.status !== "done" ||
            computerState.result.status !== "ready"
        ) {
            setComputerBlobUrl(null)
            return
        }

        const result = computerState.result
        let blob: Blob | null = null
        if (result.encoding === "base64" && result.content) {
            blob = new Blob([decodeBase64ToBytes(result.content)], { type: result.mediaType })
        } else if (
            result.encoding === "utf8" &&
            result.content !== undefined &&
            isArtifactSvg(result.filename, result.mediaType)
        ) {
            blob = new Blob([result.content], { type: "image/svg+xml" })
        }

        if (!blob) {
            setComputerBlobUrl(null)
            return
        }

        const url = URL.createObjectURL(blob)
        setComputerBlobUrl(url)
        return () => URL.revokeObjectURL(url)
    }, [computerState, selection.source])

    const title = selection.source === "thread" ? selection.artifact.title : selection.name

    const activeToggleMode = useMemo<ArtifactPreviewMode | null>(() => {
        if (selection.source === "thread") {
            const { artifact } = selection
            if (artifact.kind === "silk-app") return "app"
            if (artifact.kind === "code-artifact") {
                if (artifact.language === "mermaid") return "mermaid"
                if (artifact.language === "html") return "html"
                return "app"
            }
            if (artifact.kind === "file" && threadFileKind && remoteText.status === "ready") {
                const mode = getFileToggleMode(threadFileKind)
                if (!mode) return null
                if (mode === "markdown") {
                    return canRenderMarkdown(remoteText.byteLength, remoteText.truncated)
                        ? "markdown"
                        : null
                }
                if ((mode === "mermaid" || mode === "html") && remoteText.truncated) return null
                return mode
            }
            return null
        }

        if (
            computerState.status !== "done" ||
            computerState.result.status !== "ready" ||
            computerState.result.encoding !== "utf8" ||
            computerState.result.content === undefined ||
            !computerFileKind
        ) {
            return null
        }
        const mode = getFileToggleMode(computerFileKind)
        if (!mode) return null
        if (mode === "markdown") {
            return canRenderMarkdown(computerState.result.size, computerState.result.truncated)
                ? "markdown"
                : null
        }
        if ((mode === "mermaid" || mode === "html") && computerState.result.truncated) {
            return null
        }
        return mode
    }, [computerFileKind, computerState, remoteText, selection, threadFileKind])

    const isRendered = activeToggleMode ? renderPreferences[activeToggleMode] : false

    const handleToggleRendered = () => {
        if (!activeToggleMode) return
        const next = !renderPreferences[activeToggleMode]
        setRenderPreferences((current) => ({ ...current, [activeToggleMode]: next }))
        writeRenderPreference(activeToggleMode, next)
    }

    const copyableText = useMemo(() => {
        if (selection.source === "thread") {
            const { artifact } = selection
            if (artifact.kind === "code-artifact" || artifact.kind === "silk-app") {
                return artifact.code.length > 0 ? artifact.code : null
            }
            if (
                artifact.kind === "file" &&
                remoteText.status === "ready" &&
                !remoteText.truncated &&
                remoteText.text.length > 0
            ) {
                return remoteText.text
            }
            return null
        }

        if (
            computerState.status === "done" &&
            computerState.result.status === "ready" &&
            computerState.result.encoding === "utf8" &&
            !computerState.result.truncated &&
            computerFileKind !== null &&
            isArtifactTextKind(computerFileKind) &&
            computerState.result.content &&
            computerState.result.content.length > 0
        ) {
            return computerState.result.content
        }
        return null
    }, [computerFileKind, computerState, remoteText, selection])

    const canDownload = useMemo(() => {
        if (selection.source === "thread") {
            const { artifact } = selection
            return (
                artifact.kind === "file" ||
                artifact.kind === "code-artifact" ||
                artifact.kind === "silk-app"
            )
        }
        return (
            computerState.status === "done" &&
            computerState.result.status === "ready" &&
            computerState.result.downloadable
        )
    }, [computerState, selection])

    const handleCopy = async () => {
        if (copyableText === null) return
        await copyToClipboard(copyableText)
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1800)
    }

    const handleDownload = async () => {
        if (!canDownload || downloading) return
        setDownloading(true)
        try {
            if (selection.source === "thread") {
                const { artifact } = selection
                if (artifact.kind === "file" && threadFileUrl) {
                    await downloadUrl({ url: threadFileUrl, fileName: artifact.title })
                } else if (artifact.kind === "code-artifact") {
                    const ext =
                        artifact.language === "mermaid"
                            ? ".mmd"
                            : artifact.language === "html"
                              ? ".html"
                              : ".tsx"
                    const safeBase = artifact.title.replace(/[^\w.-]+/g, "-").toLowerCase()
                    triggerBlobDownload(
                        new Blob([artifact.code], { type: "text/plain;charset=utf-8" }),
                        safeBase.endsWith(ext) ? safeBase : `${safeBase || "artifact"}${ext}`
                    )
                } else if (artifact.kind === "silk-app") {
                    const safeBase = artifact.title.replace(/[^\w.-]+/g, "-").toLowerCase()
                    triggerBlobDownload(
                        new Blob([artifact.code], { type: "text/plain;charset=utf-8" }),
                        `${safeBase || "interactive-app"}.tsx`
                    )
                }
                return
            }

            if (computerState.status === "done" && computerState.result.status === "ready") {
                const current = computerState.result
                if (
                    current.encoding === "utf8" &&
                    !current.truncated &&
                    current.content !== undefined
                ) {
                    triggerBlobDownload(
                        new Blob([current.content], {
                            type: `${current.mediaType};charset=utf-8`
                        }),
                        current.filename
                    )
                    return
                }
                if (current.encoding === "base64" && !current.truncated && current.content) {
                    triggerBlobDownload(
                        new Blob([decodeBase64ToBytes(current.content)], {
                            type: current.mediaType
                        }),
                        current.filename
                    )
                    return
                }
            }

            const downloaded = await readComputerFile({
                path: selection.path,
                mode: "download",
                wake: false
            })
            if (
                downloaded.status === "ready" &&
                downloaded.encoding === "base64" &&
                downloaded.content
            ) {
                triggerBlobDownload(
                    new Blob([decodeBase64ToBytes(downloaded.content)], {
                        type: downloaded.mediaType
                    }),
                    downloaded.filename
                )
            } else if (downloaded.status === "asleep") {
                toast.error("Silky's computer is asleep")
            } else if ("message" in downloaded) {
                toast.error(downloaded.message)
            } else {
                toast.error("Download failed")
            }
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Download failed")
        } finally {
            setDownloading(false)
        }
    }

    const downloadButton = canDownload ? (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-[var(--radius-md)]"
            disabled={downloading}
            onClick={() => void handleDownload()}
        >
            <Download className="size-3.5" />
            Download
        </Button>
    ) : null

    const renderTextContent = ({
        kind,
        filename,
        mediaType,
        text,
        byteLength,
        sizeBytes,
        truncated
    }: {
        kind: "markdown" | "mermaid" | "html" | "table" | "code" | "text"
        filename: string
        mediaType?: string
        text: string
        byteLength: number
        sizeBytes?: number
        truncated: boolean
    }) => {
        const truncatedNotice = truncated ? formatTruncatedPreviewNotice(sizeBytes) : undefined

        if (kind === "table" && renderPreferences.table) {
            return (
                <div className="space-y-2 p-3">
                    {truncatedNotice && (
                        <p
                            role="status"
                            className="rounded-[var(--radius-md)] border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-xs"
                        >
                            {truncatedNotice}
                        </p>
                    )}
                    <TabularFilePreview content={text} filename={filename} mediaType={mediaType} />
                </div>
            )
        }

        if (
            kind === "markdown" &&
            renderPreferences.markdown &&
            canRenderMarkdown(byteLength, truncated)
        ) {
            return <RenderedMarkdownPreview content={text} />
        }

        if (kind === "mermaid" && renderPreferences.mermaid && !truncated) {
            return (
                <Suspense fallback={<PreviewLoadingState />}>
                    <ArtifactPreview code={text} language="mermaid" className="min-h-full" />
                </Suspense>
            )
        }

        if (kind === "html" && renderPreferences.html && !truncated) {
            return (
                <Suspense fallback={<PreviewLoadingState />}>
                    <ArtifactPreview code={text} language="html" className="min-h-full" />
                </Suspense>
            )
        }

        return (
            <RenderedCodePreview
                source={text}
                language={inferArtifactCodeLanguage(filename, mediaType)}
                truncated={truncated}
                truncatedNotice={truncatedNotice}
                wrap={kind === "markdown" || kind === "text"}
            />
        )
    }

    const renderMediaUrl = (
        kind: "image" | "pdf" | "audio" | "video",
        url: string,
        name: string
    ) => {
        if (kind === "pdf") {
            return (
                <div className="p-3">
                    <PdfFilePreview url={url} filename={name} />
                </div>
            )
        }

        if (kind === "image") {
            if (mediaError) {
                return (
                    <PreviewNoticeCard
                        title="Could not load this image"
                        tone="error"
                        action={downloadButton}
                    />
                )
            }
            return (
                <div className="flex min-h-full items-center justify-center p-4">
                    <img
                        src={url}
                        alt={name}
                        className="h-auto max-h-full w-auto max-w-full rounded-[var(--radius-md)] object-contain"
                        onError={() => setMediaError(true)}
                    />
                </div>
            )
        }

        if (kind === "audio") {
            if (mediaError) {
                return (
                    <PreviewNoticeCard
                        title="Could not load this audio"
                        tone="error"
                        action={downloadButton}
                    />
                )
            }
            return (
                <div className="flex min-h-full items-center justify-center p-6">
                    {/* biome-ignore lint/a11y/useMediaCaption: User-generated or delivered audio files do not include caption tracks. */}
                    <audio
                        controls
                        preload="metadata"
                        src={url}
                        aria-label={name}
                        className="w-full max-w-md"
                        onError={() => setMediaError(true)}
                    />
                </div>
            )
        }

        if (mediaError) {
            return (
                <PreviewNoticeCard
                    title="Could not load this video"
                    tone="error"
                    action={downloadButton}
                />
            )
        }
        return (
            <div className="flex min-h-full items-center justify-center p-4">
                {/* biome-ignore lint/a11y/useMediaCaption: User-generated or delivered video files do not include caption tracks. */}
                <video
                    controls
                    playsInline
                    src={url}
                    aria-label={name}
                    className="max-h-full max-w-full rounded-[var(--radius-md)]"
                    onError={() => setMediaError(true)}
                />
            </div>
        )
    }

    const renderBody = () => {
        if (selection.source === "thread") {
            const { artifact } = selection

            if (artifact.kind === "chart") {
                return (
                    <div className="p-3">
                        <NativeChartRenderer chart={artifact.chart} />
                    </div>
                )
            }

            if (artifact.kind === "network") {
                return (
                    <div className="p-3">
                        <NativeNetworkRenderer network={artifact.network} />
                    </div>
                )
            }

            if (artifact.kind === "silk-app") {
                return (
                    <SilkAppViewerBody
                        code={artifact.code}
                        title={artifact.title}
                        rendered={renderPreferences.app}
                    />
                )
            }

            if (artifact.kind === "code-artifact") {
                if (!isRendered) {
                    return (
                        <RenderedCodePreview source={artifact.code} language={artifact.language} />
                    )
                }
                return (
                    <Suspense fallback={<PreviewLoadingState />}>
                        <ArtifactPreview
                            code={artifact.code}
                            language={artifact.language}
                            className="min-h-full"
                        />
                    </Suspense>
                )
            }

            if (!threadFileUrl || !threadFileKind) return null

            if (
                threadFileKind === "image" ||
                threadFileKind === "pdf" ||
                threadFileKind === "audio" ||
                threadFileKind === "video"
            ) {
                return renderMediaUrl(threadFileKind, threadFileUrl, artifact.title)
            }

            if (isArtifactTextKind(threadFileKind)) {
                if (remoteText.status === "loading" || remoteText.status === "idle") {
                    return <PreviewLoadingState />
                }
                if (remoteText.status === "error") {
                    return (
                        <PreviewNoticeCard
                            title="Could not load this file"
                            description="Check your connection and try again, or download the file."
                            tone="error"
                            action={
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="rounded-[var(--radius-md)]"
                                        onClick={() => setRemoteRetryCount((count) => count + 1)}
                                    >
                                        Try Again
                                    </Button>
                                    {downloadButton}
                                </>
                            }
                        />
                    )
                }
                if (remoteText.status === "binary") {
                    return (
                        <PreviewNoticeCard
                            title="Preview unavailable"
                            description="This file contains binary data. Download it to view."
                            action={downloadButton}
                        />
                    )
                }
                return renderTextContent({
                    kind: threadFileKind,
                    filename: artifact.title,
                    mediaType: artifact.mediaType,
                    text: remoteText.text,
                    byteLength: remoteText.byteLength,
                    sizeBytes: artifact.size,
                    truncated: remoteText.truncated
                })
            }

            const binarySize =
                artifact.size !== undefined
                    ? `Binary file (${formatArtifactFileSize(artifact.size)}). Download it to view.`
                    : "This file cannot be previewed here. Download it to view."
            return (
                <PreviewNoticeCard
                    title="Preview unavailable"
                    description={binarySize}
                    action={downloadButton}
                />
            )
        }

        // Silky's Computer file preview
        if (computerState.status === "loading") {
            return <PreviewLoadingState />
        }

        const result = computerState.result
        if (result.status === "asleep") {
            return (
                <PreviewNoticeCard
                    title="Silky's computer is asleep"
                    description="Wake it to view this file from the workspace."
                    action={
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-[var(--radius-md)]"
                            onClick={() => void loadComputerFile(selection.path, true)}
                        >
                            Wake to View
                        </Button>
                    }
                />
            )
        }

        if (result.status === "missing") {
            return <PreviewNoticeCard title="Silky's computer isn't set up yet" />
        }

        if (result.status === "too_large") {
            return (
                <PreviewNoticeCard
                    title="This file is too large to preview"
                    description={`File is ${formatArtifactFileSize(result.size)}. Files over ${formatArtifactFileSize(result.maxBytes)} cannot be previewed or downloaded here.`}
                />
            )
        }

        if (result.status !== "ready") {
            return (
                <PreviewNoticeCard
                    title="Could not read this file"
                    description={result.message}
                    tone="error"
                    action={
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-[var(--radius-md)]"
                            onClick={() => void loadComputerFile(selection.path, false)}
                        >
                            Try Again
                        </Button>
                    }
                />
            )
        }

        const kind = computerFileKind ?? "binary"
        const expectsBlobUrl =
            (result.encoding === "base64" && Boolean(result.content)) ||
            (result.encoding === "utf8" &&
                result.content !== undefined &&
                isArtifactSvg(result.filename, result.mediaType))

        if (
            expectsBlobUrl &&
            (kind === "image" || kind === "pdf" || kind === "audio" || kind === "video")
        ) {
            return computerBlobUrl ? (
                renderMediaUrl(kind, computerBlobUrl, result.filename)
            ) : (
                <PreviewLoadingState />
            )
        }

        if (
            result.encoding === "utf8" &&
            result.content !== undefined &&
            isArtifactTextKind(kind)
        ) {
            return renderTextContent({
                kind,
                filename: result.filename,
                mediaType: result.mediaType,
                text: result.content,
                byteLength: result.size,
                sizeBytes: result.size,
                truncated: result.truncated
            })
        }

        if (kind === "image" || kind === "pdf") {
            return (
                <PreviewNoticeCard
                    title="This file is too large to preview"
                    description={
                        result.downloadable
                            ? `File is ${formatArtifactFileSize(result.size)}. Download it to view.`
                            : `File is ${formatArtifactFileSize(result.size)}. Files over 8 MB cannot be previewed or downloaded here.`
                    }
                    action={downloadButton}
                />
            )
        }

        return (
            <PreviewNoticeCard
                title="Preview unavailable"
                description={
                    result.downloadable
                        ? `Binary file (${formatArtifactFileSize(result.size)}). Download it to view.`
                        : `File is ${formatArtifactFileSize(result.size)}. Files over 8 MB cannot be previewed or downloaded here.`
                }
                action={downloadButton}
            />
        )
    }

    const toggleLabel = activeToggleMode
        ? getPreviewToggleLabel(activeToggleMode, isRendered)
        : null

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-12 shrink-0 items-center gap-1 border-border border-b px-2 py-2 md:h-16 md:pr-14">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 shrink-0 gap-1 rounded-[var(--radius-md)] px-2 text-muted-foreground hover:text-foreground"
                            onClick={onBack}
                            aria-label="Back to Files"
                        >
                            <ArrowLeft className="size-4" />
                            <span className="text-xs">Files</span>
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Back to Files</TooltipContent>
                </Tooltip>

                <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1">
                    {selection.source === "thread" ? (
                        <ThreadArtifactIcon artifact={selection.artifact} />
                    ) : (
                        <ArtifactFileIcon filename={selection.name} />
                    )}
                    <span className="min-w-0 truncate font-medium text-sm" title={title}>
                        {title}
                    </span>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                    {activeToggleMode && toggleLabel && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                    onClick={handleToggleRendered}
                                    aria-label={toggleLabel}
                                    aria-pressed={isRendered}
                                >
                                    {isRendered ? (
                                        <Code2 className="size-4" />
                                    ) : activeToggleMode === "table" ? (
                                        <Table2 className="size-4" />
                                    ) : (
                                        <Eye className="size-4" />
                                    )}
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">{toggleLabel}</TooltipContent>
                        </Tooltip>
                    )}

                    {copyableText !== null && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                    onClick={() => void handleCopy()}
                                    aria-label={copied ? "Copied" : "Copy Contents"}
                                >
                                    <CopyStateIcon copied={copied} />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">
                                {copied ? "Copied" : "Copy Contents"}
                            </TooltipContent>
                        </Tooltip>
                    )}

                    {selection.source === "thread" && onJumpToMessage && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                    onClick={() => onJumpToMessage(selection.artifact.messageId)}
                                    aria-label="Jump to Message"
                                >
                                    <MessageSquare className="size-4" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">Jump to Message</TooltipContent>
                        </Tooltip>
                    )}

                    {canDownload && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                    disabled={downloading}
                                    onClick={() => void handleDownload()}
                                    aria-label={`Download ${title}`}
                                >
                                    {downloading ? (
                                        <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                        <Download className="size-4" />
                                    )}
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">Download</TooltipContent>
                        </Tooltip>
                    )}

                    {onClose && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                    onClick={onClose}
                                    aria-label="Close Artifacts"
                                >
                                    <X className="size-4" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">Close Artifacts</TooltipContent>
                        </Tooltip>
                    )}
                </div>
            </div>

            {selection.source === "computer" && (
                <div className="shrink-0 truncate border-border border-b bg-muted/20 px-3 py-1.5 font-mono text-muted-foreground text-xs">
                    {selection.path}
                </div>
            )}

            <div className="min-h-0 flex-1 overflow-auto bg-background">{renderBody()}</div>
        </div>
    )
})
