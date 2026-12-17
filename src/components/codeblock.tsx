import { CopyStateIcon } from "@/components/copy-state-icon"
import { Button } from "@/components/ui/button"
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger
} from "@/components/ui/context-menu"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { SILK_APP_LANGUAGE } from "@/lib/silk-app/protocol"
import { copyToClipboard } from "@/lib/utils"
import {
    AlignLeft,
    ChevronDown,
    ChevronUp,
    Code,
    CopyIcon,
    Download,
    FileCode2,
    FileImage,
    Image,
    WrapText
} from "lucide-react"
import {
    Suspense,
    createContext,
    lazy,
    memo,
    use,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react"
import { toast } from "sonner"
import { CodeBlock as StreamdownCodeBlock, useIsCodeFenceIncomplete } from "streamdown"
import { type ArtifactLanguage, isArtifactSupported } from "./artifact-preview-shared"
import { downloadBlob, mermaidSvgBlob, mermaidSvgToPng } from "./mermaid-export"
import { SilkAppBlock, type SilkAppSourceProps } from "./silk-app/silk-app-block"

/**
 * Whether code blocks offer a Preview tab. An app's source view turns it off: the app
 * block is that code's preview, and the artifact preview can't run SilkChat apps.
 */
export const CodePreviewContext = createContext(true)

const ArtifactPreview = lazy(async () => {
    const mod = await import("./artifact-preview")
    return { default: mod.ArtifactPreview }
})

const isStringChild = (value: React.ReactNode): value is string => typeof value === "string"

/** Splits a still-streaming block into finished lines and the line being written. */
export const splitStreamingCode = (code: string) => {
    const lastNewline = code.lastIndexOf("\n")
    return {
        settled: lastNewline >= 0 ? code.slice(0, lastNewline) : "",
        tail: code.slice(lastNewline + 1),
        tailStartLine: (code.slice(0, lastNewline + 1).match(/\n/g)?.length ?? 0) + 1
    }
}

// Streamdown re-tokenizes a whole block for every new code string, on the main thread, so
// a block that is still streaming re-highlights on every token and one runaway line can
// lock the tab. While the fence is open, only finished lines are highlighted (they change
// once per newline) and the line being written stays plain until it ends.
const StreamingSafeCodeBlock = ({
    code,
    language,
    isIncomplete
}: {
    code: string
    language: string
    isIncomplete: boolean
}) => {
    if (!isIncomplete) {
        return <StreamdownCodeBlock code={code} language={language} lineNumbers={true} />
    }

    const { settled, tail, tailStartLine } = splitStreamingCode(code)
    return (
        <>
            {settled && (
                <StreamdownCodeBlock code={settled} language={language} lineNumbers={true} />
            )}
            {tail && (
                <StreamdownCodeBlock
                    code={tail}
                    language="plaintext"
                    lineNumbers={true}
                    startLine={tailStartLine}
                />
            )}
        </>
    )
}

const MermaidActions = ({ code, svg }: { code: string; svg: string | null }) => {
    const copyImage = async () => {
        if (!svg) return
        try {
            await navigator.clipboard.write([
                new ClipboardItem({ "image/png": mermaidSvgToPng(svg) })
            ])
            toast.success("Copied Mermaid diagram")
        } catch {
            toast.error("Failed to copy Mermaid diagram")
        }
    }

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(code.trim())
            toast.success("Copied Mermaid code")
        } catch {
            toast.error("Failed to copy Mermaid code")
        }
    }

    const download = async (format: "mmd" | "svg" | "png") => {
        try {
            if (format === "mmd") {
                downloadBlob(new Blob([code], { type: "text/plain;charset=utf-8" }), "diagram.mmd")
            } else if (format === "svg" && svg) {
                downloadBlob(mermaidSvgBlob(svg), "diagram.svg")
            } else if (format === "png" && svg) {
                downloadBlob(await mermaidSvgToPng(svg), "diagram.png")
            }
        } catch {
            toast.error(`Failed to download Mermaid ${format.toUpperCase()}`)
        }
    }

    return (
        <>
            <DropdownMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                            <Button
                                aria-label="Download Mermaid Diagram"
                                className="size-7 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                size="icon"
                                type="button"
                                variant="ghost"
                            >
                                <Download className="size-4" />
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent>Download Mermaid Diagram</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void download("mmd")}>
                        <FileCode2 className="size-4" />
                        Mermaid code (.mmd)
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!svg} onSelect={() => void download("svg")}>
                        <Image className="size-4" />
                        SVG
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!svg} onSelect={() => void download("png")}>
                        <FileImage className="size-4" />
                        PNG
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <ContextMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <ContextMenuTrigger asChild>
                            <Button
                                aria-label="Copy Mermaid Diagram as an Image"
                                className="size-7 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground"
                                disabled={!svg}
                                onClick={() => void copyImage()}
                                size="icon"
                                type="button"
                                variant="ghost"
                            >
                                <CopyIcon className="size-4" />
                            </Button>
                        </ContextMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent>
                        Copy image. Right-click or hold for more options.
                    </TooltipContent>
                </Tooltip>
                <ContextMenuContent>
                    <ContextMenuItem disabled={!svg} onSelect={() => void copyImage()}>
                        <Image className="size-4" />
                        Copy Image
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyCode()}>
                        <Code className="size-4" />
                        Copy Code
                    </ContextMenuItem>
                </ContextMenuContent>
            </ContextMenu>
        </>
    )
}

// Strips Streamdown's own code-block chrome so the highlighted lines sit in our surface.
const codeRendererClasses = ({ expanded, wrapped }: { expanded: boolean; wrapped: boolean }) =>
    cn(
        "[&_[data-streamdown=code-block]]:my-0 [&_[data-streamdown=code-block]]:gap-0 [&_[data-streamdown=code-block]]:rounded-none [&_[data-streamdown=code-block]]:border-0 [&_[data-streamdown=code-block]]:bg-transparent [&_[data-streamdown=code-block]]:p-0",
        "[&_[data-streamdown=code-block-header]]:hidden",
        "[&_[data-streamdown=code-block-body]]:rounded-none [&_[data-streamdown=code-block-body]]:border-0 [&_[data-streamdown=code-block-body]]:bg-transparent [&_[data-streamdown=code-block-body]]:p-3",
        "[&_[data-streamdown=code-block-body]_pre]:bg-transparent",
        "[&_[data-streamdown=code-block-body]_code>span]:block [&_[data-streamdown=code-block-body]_code>span]:before:hidden",
        "[&_[data-streamdown=code-block-body]]:overflow-auto",
        !expanded && "[&_[data-streamdown=code-block-body]]:max-h-72",
        // A streaming block renders as two stacked parts; join them without a seam.
        "[&_[data-streamdown=code-block]:has(+[data-streamdown=code-block])_[data-streamdown=code-block-body]]:pb-0",
        "[&_[data-streamdown=code-block]+[data-streamdown=code-block]_[data-streamdown=code-block-body]]:pt-0",
        wrapped
            ? "[&_[data-streamdown=code-block-body]_code]:whitespace-pre-wrap [&_[data-streamdown=code-block-body]_code]:break-words"
            : "[&_[data-streamdown=code-block-body]_code]:whitespace-pre [&_[data-streamdown=code-block-body]_code]:break-keep"
    )

// The source of an app fence that stayed in Markdown (one inside a list item, say).
const SilkAppSource = ({ code }: SilkAppSourceProps) => (
    <CodePreviewContext value={false}>
        <Codeblock className="language-tsx" data-block="">
            {code}
        </Codeblock>
    </CodePreviewContext>
)

// Highlighted source with no card, header or collapse, for surfaces that bring their own
// chrome (the Artifacts file viewer). It shows every line; the surface scrolls.
export const BareCodeblock = memo(
    ({
        className,
        children,
        wrap = false
    }: {
        className?: string
        children?: React.ReactNode
        wrap?: boolean
    }) => {
        const match = /language-(\w[\w-]*)/.exec(className || "")
        const code = [...(Array.isArray(children) ? children : [children])]
            .filter(isStringChild)
            .join("")
        if (!code) return null

        return (
            <div
                data-bare-code-block
                className={cn(
                    codeRendererClasses({ expanded: true, wrapped: wrap }),
                    "text-foreground [&_[data-streamdown=code-block-body]]:p-0"
                )}
            >
                <StreamdownCodeBlock
                    code={code}
                    language={match ? match[1] : "plaintext"}
                    lineNumbers={true}
                />
            </div>
        )
    }
)

BareCodeblock.displayName = "BareCodeblock"

export const Codeblock = memo(
    ({
        inline,
        className,
        children,
        disable,
        default: defaultProps,
        "data-block": dataBlock,
        ...props
    }: {
        inline?: boolean
        className?: string
        children?: React.ReactNode
        disable?: {
            copy?: boolean
            expand?: boolean
            wrap?: boolean
        }
        default?: {
            expand?: boolean
            wrap?: boolean
        }
        "data-block"?: string
    }) => {
        const match = /language-(silk-app(?![\w-])|\w+)/.exec(className || "")
        const language = match ? match[1] : "plaintext"

        const [isMultiLine, lineNumber] = useMemo(() => {
            const lines =
                [...(Array.isArray(children) ? children : [children])]
                    .filter(isStringChild)
                    .join("")
                    .match(/\n/g)?.length ?? 0
            return [lines > 1, lines]
        }, [children])

        const [didRecentlyCopied, setDidRecentlyCopied] = useState(false)
        const [expanded, setExpanded] = useState(defaultProps?.expand ?? false)
        const [wrapped, setWrapped] = useState(defaultProps?.wrap ?? false)
        const isCodeFenceIncomplete = useIsCodeFenceIncomplete()
        const canPreviewMermaid = !isCodeFenceIncomplete
        const [activeTab, setActiveTab] = useState<"code" | "preview">(() =>
            language === "mermaid" && canPreviewMermaid ? "preview" : "code"
        )
        const wasCodeFenceIncomplete = useRef(isCodeFenceIncomplete)
        const [mermaidSvg, setMermaidSvg] = useState<string | null>(null)

        useEffect(() => {
            const mermaidFenceJustClosed =
                language === "mermaid" && wasCodeFenceIncomplete.current && !isCodeFenceIncomplete

            if (language === "mermaid" && !canPreviewMermaid) setActiveTab("code")
            else if (mermaidFenceJustClosed) setActiveTab("preview")

            wasCodeFenceIncomplete.current = isCodeFenceIncomplete
        }, [canPreviewMermaid, isCodeFenceIncomplete, language])

        const codeString = useMemo(() => {
            return [...(Array.isArray(children) ? children : [children])]
                .filter(isStringChild)
                .join("")
        }, [children])

        const previewAllowed = use(CodePreviewContext)
        const supportsArtifact = useMemo(() => {
            return previewAllowed && isArtifactSupported(language)
        }, [language, previewAllowed])
        const isBlockCode = dataBlock !== undefined || (!inline && (Boolean(match) || isMultiLine))
        const codeRendererClassName = codeRendererClasses({ expanded, wrapped })

        if (!children) return null

        if (language === SILK_APP_LANGUAGE && isBlockCode) {
            return (
                <SilkAppBlock
                    code={codeString}
                    isStreaming={isCodeFenceIncomplete}
                    source={SilkAppSource}
                />
            )
        }

        return isBlockCode ? (
            <div
                data-message-code-block
                className="relative mt-1 mb-1 flex flex-col overflow-hidden rounded-lg border border-border bg-code-background text-code-foreground"
            >
                {supportsArtifact ? (
                    <Tabs
                        value={activeTab}
                        onValueChange={(value) => setActiveTab(value as "code" | "preview")}
                        className="gap-0"
                    >
                        <div className="flex items-center gap-2 rounded-t-md border-border border-b bg-code-background px-2 py-1">
                            <span className="pl-2 font-mono text-muted-foreground text-xs">
                                {language}
                            </span>
                            {lineNumber >= 16 && (
                                <span className="pt-0.5 pl-2 font-mono text-muted-foreground/50 text-xs">
                                    {lineNumber + 1} lines
                                </span>
                            )}

                            <TabsList className="h-7 p-0.5">
                                <TabsTrigger value="code" className="h-6 px-2 text-xs shadow-none">
                                    Code
                                </TabsTrigger>
                                <TabsTrigger
                                    value="preview"
                                    className="h-6 px-2 text-xs shadow-none"
                                    disabled={language === "mermaid" && !canPreviewMermaid}
                                >
                                    Preview
                                </TabsTrigger>
                            </TabsList>
                            <div className="flex-grow" />

                            {language === "mermaid" && activeTab === "preview" && (
                                <MermaidActions code={codeString} svg={mermaidSvg} />
                            )}

                            {lineNumber >= 16 && !disable?.expand && activeTab === "code" && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                            onClick={() => setExpanded((t) => !t)}
                                        >
                                            {expanded ? (
                                                <ChevronUp className="!size-4" />
                                            ) : (
                                                <ChevronDown className="!size-4" />
                                            )}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {expanded ? "Collapse" : "Expand"}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                            {!disable?.wrap && activeTab === "code" && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                            onClick={() => setWrapped((t) => !t)}
                                        >
                                            {wrapped ? (
                                                <WrapText className="!size-4" />
                                            ) : (
                                                <AlignLeft className="!size-4" />
                                            )}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {wrapped ? "Unwrap Lines" : "Wrap Lines"}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                            {!disable?.copy &&
                                !(language === "mermaid" && activeTab === "preview") && (
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                                onClick={() => {
                                                    copyToClipboard(codeString)
                                                    setDidRecentlyCopied(true)
                                                    setTimeout(() => {
                                                        setDidRecentlyCopied(false)
                                                    }, 1000)
                                                }}
                                            >
                                                <CopyStateIcon copied={didRecentlyCopied} />
                                            </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                            {didRecentlyCopied ? "Copied!" : "Copy Code"}
                                        </TooltipContent>
                                    </Tooltip>
                                )}
                        </div>

                        <TabsContent value="code" className="mt-0">
                            <div className="relative h-full">
                                <div className={codeRendererClassName}>
                                    <StreamingSafeCodeBlock
                                        code={codeString}
                                        language={language}
                                        isIncomplete={isCodeFenceIncomplete}
                                    />
                                </div>

                                {!expanded && lineNumber > 17 && (
                                    <div className="absolute right-0 bottom-0 left-0 flex h-12 justify-center rounded-b-md bg-gradient-to-t from-sidebar via-sidebar/80 to-transparent">
                                        <Button
                                            variant="default"
                                            size="sm"
                                            onClick={() => setExpanded(true)}
                                            className="h-[1.5rem] gap-1.5 rounded-md shadow-lg"
                                        >
                                            {lineNumber - 17} more lines
                                            <ChevronDown className="!size-4" />
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        <TabsContent value="preview" className="mt-0">
                            {typeof window === "undefined" ? (
                                <div className="p-4 text-center text-muted-foreground text-sm">
                                    Preview loads on the client.
                                </div>
                            ) : (
                                <Suspense
                                    fallback={
                                        <div className="p-4 text-center text-muted-foreground text-sm">
                                            Loading preview...
                                        </div>
                                    }
                                >
                                    <ArtifactPreview
                                        code={codeString}
                                        language={language as ArtifactLanguage}
                                        onMermaidSvgChange={setMermaidSvg}
                                    />
                                </Suspense>
                            )}
                        </TabsContent>
                    </Tabs>
                ) : (
                    <>
                        <div className="flex items-center gap-2 rounded-t-md border-border border-b bg-code-background px-2 py-1">
                            <span className="pl-2 font-mono text-muted-foreground text-xs">
                                {language}
                            </span>
                            {lineNumber >= 16 && (
                                <span className="pt-0.5 pl-2 font-mono text-muted-foreground/50 text-xs">
                                    {lineNumber + 1} lines
                                </span>
                            )}
                            <div className="flex-grow" />
                            {lineNumber >= 16 && !disable?.expand && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                            onClick={() => setExpanded((t) => !t)}
                                        >
                                            {expanded ? (
                                                <ChevronUp className="!size-4" />
                                            ) : (
                                                <ChevronDown className="!size-4" />
                                            )}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {expanded ? "Collapse" : "Expand"}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                            {!disable?.wrap && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                            onClick={() => setWrapped((t) => !t)}
                                        >
                                            {wrapped ? (
                                                <WrapText className="!size-4" />
                                            ) : (
                                                <AlignLeft className="!size-4" />
                                            )}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {wrapped ? "Unwrap Lines" : "Wrap Lines"}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                            {!disable?.copy && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-[1.5rem] w-[1.5rem] text-muted-foreground"
                                            onClick={() => {
                                                copyToClipboard(codeString)
                                                setDidRecentlyCopied(true)
                                                setTimeout(() => {
                                                    setDidRecentlyCopied(false)
                                                }, 1000)
                                            }}
                                        >
                                            <CopyStateIcon copied={didRecentlyCopied} />
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {didRecentlyCopied ? "Copied!" : "Copy Code"}
                                    </TooltipContent>
                                </Tooltip>
                            )}
                        </div>

                        <div className={codeRendererClassName}>
                            <StreamingSafeCodeBlock
                                code={codeString}
                                language={language}
                                isIncomplete={isCodeFenceIncomplete}
                            />
                        </div>

                        {!expanded && lineNumber > 17 && (
                            <div className="absolute right-0 bottom-0 left-0 flex h-16 justify-center rounded-b-md bg-gradient-to-t from-sidebar via-sidebar/80 to-transparent">
                                <Button
                                    variant="default"
                                    size="sm"
                                    onClick={() => setExpanded(true)}
                                    className="h-[1.5rem] gap-1.5 rounded-md shadow-lg"
                                >
                                    {lineNumber - 17} more lines
                                    <ChevronDown className="!size-4" />
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </div>
        ) : (
            <code
                className={cn(
                    className,
                    "rounded-md border border-primary/20 bg-primary/10 px-1 py-0.5 font-medium font-mono text-foreground/80 text-sm leading-4"
                )}
                {...props}
            >
                {children}
            </code>
        )
    }
)
Codeblock.displayName = "Codeblock"
