import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { api } from "@/convex/_generated/api"
import type { ListComputerDirectoryResult } from "@/convex/computers_node"
import { COMPUTER_DEFAULT_NAME } from "@/convex/lib/computer_policy"
import type { ComputerWorkspaceEntry } from "@/convex/lib/computer_workspace"
import { useIsMobile } from "@/hooks/use-mobile"
import { useArtifactsPanelStore } from "@/lib/artifacts-panel-store"
import { type ThreadArtifact, extractThreadArtifacts } from "@/lib/thread-artifacts"
import { cn } from "@/lib/utils"
import type { UIMessage } from "ai"
import { useAction, useQuery } from "convex/react"
import { ChevronRight, Folder, FolderOpen, HardDrive, Loader2, RefreshCw } from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import {
    ArtifactFileIcon,
    ArtifactViewer,
    type SelectedArtifact,
    ThreadArtifactIcon
} from "./artifact-viewer"

type DirectoryState =
    | { status: "loading" }
    | { status: "ready"; entries: ComputerWorkspaceEntry[]; truncated: boolean }
    | { status: "asleep" }
    | { status: "error"; message: string }

function ComputerTreeBranch({
    dirPath,
    depth,
    dirCache,
    expandedDirs,
    onToggleDir,
    onSelectFile,
    onWake
}: {
    dirPath: string
    depth: number
    dirCache: Record<string, DirectoryState>
    expandedDirs: ReadonlySet<string>
    onToggleDir: (path: string) => void
    onSelectFile: (entry: ComputerWorkspaceEntry) => void
    onWake: (path: string) => void
}) {
    const state = dirCache[dirPath]
    const indentPx = 12 + depth * 14

    if (!state || state.status === "loading") {
        return (
            <div
                className="flex h-8 items-center gap-2 text-muted-foreground text-xs"
                style={{ paddingLeft: indentPx }}
            >
                <Loader2 className="size-3.5 animate-spin" />
                Loading files...
            </div>
        )
    }

    if (state.status === "asleep") {
        return (
            <div className="space-y-2 py-2 pr-2" style={{ paddingLeft: indentPx }}>
                <p className="text-muted-foreground text-xs">Silky&apos;s computer is asleep</p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 rounded-[var(--radius-md)] px-2.5 text-xs"
                    onClick={() => onWake(dirPath)}
                >
                    Wake to Browse
                </Button>
            </div>
        )
    }

    if (state.status === "error") {
        return (
            <p className="py-1.5 pr-2 text-destructive text-xs" style={{ paddingLeft: indentPx }}>
                {state.message}
            </p>
        )
    }

    if (state.entries.length === 0) {
        return (
            <p
                className="py-1.5 pr-2 text-muted-foreground text-xs"
                style={{ paddingLeft: indentPx }}
            >
                {dirPath === "" ? "No files in workspace" : "Empty folder"}
            </p>
        )
    }

    return (
        <div>
            {state.entries.map((entry) => {
                if (entry.kind === "directory") {
                    const isExpanded = expandedDirs.has(entry.path)
                    return (
                        <div key={entry.path}>
                            <button
                                type="button"
                                className="flex h-8 w-full items-center gap-1.5 rounded-[var(--radius-sm)] pr-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                style={{ paddingLeft: indentPx }}
                                onClick={() => onToggleDir(entry.path)}
                                aria-expanded={isExpanded}
                            >
                                <ChevronRight
                                    className={cn(
                                        "size-3.5 shrink-0 text-muted-foreground transition-transform",
                                        isExpanded && "rotate-90"
                                    )}
                                />
                                {isExpanded ? (
                                    <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                                ) : (
                                    <Folder className="size-4 shrink-0 text-muted-foreground" />
                                )}
                                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                            </button>
                            {isExpanded && (
                                <ComputerTreeBranch
                                    dirPath={entry.path}
                                    depth={depth + 1}
                                    dirCache={dirCache}
                                    expandedDirs={expandedDirs}
                                    onToggleDir={onToggleDir}
                                    onSelectFile={onSelectFile}
                                    onWake={onWake}
                                />
                            )}
                        </div>
                    )
                }

                return (
                    <button
                        key={entry.path}
                        type="button"
                        className="flex h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] pr-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        style={{ paddingLeft: indentPx + 18 }}
                        onClick={() => onSelectFile(entry)}
                    >
                        <ArtifactFileIcon filename={entry.name} />
                        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    </button>
                )
            })}
            {state.truncated && (
                <p
                    className="py-1 pr-2 text-muted-foreground text-xs"
                    style={{ paddingLeft: indentPx }}
                >
                    Showing first 200 items
                </p>
            )}
        </div>
    )
}

export const ArtifactsPanel = memo(function ArtifactsPanel({
    messages,
    threadKey,
    isActiveRoute,
    allowComputer,
    includeAttachments = true,
    onJumpToMessage
}: {
    messages: ReadonlyArray<Pick<UIMessage, "id" | "role" | "parts">>
    threadKey: string
    isActiveRoute: boolean
    allowComputer: boolean
    includeAttachments?: boolean
    onJumpToMessage?: (messageId: string) => void
}) {
    const isMobile = useIsMobile()
    // Desktop visibility belongs to the shell. Its toggle should never re-render
    // the file list, remount the viewer or restart a computer subscription.
    const drawerOpen = useArtifactsPanelStore((state) => isMobile && state.isOpen)
    const setOpen = useArtifactsPanelStore((state) => state.setOpen)
    const setAvailability = useArtifactsPanelStore((state) => state.setAvailability)
    const desktopSlot = useArtifactsPanelStore((state) => state.desktopSlot)

    // On phones with a computer available, availability is already true while the
    // drawer is closed; defer scanning message markdown until the drawer opens.
    const needsThreadArtifacts = isActiveRoute && (!isMobile || drawerOpen || !allowComputer)
    const threadArtifacts = useMemo(
        () =>
            needsThreadArtifacts ? extractThreadArtifacts(messages, { includeAttachments }) : [],
        [messages, needsThreadArtifacts, includeAttachments]
    )

    const [selectionState, setSelectionState] = useState<{
        threadKey: string
        selection: SelectedArtifact
    } | null>(null)
    const selection = selectionState?.threadKey === threadKey ? selectionState.selection : null
    const selected =
        selection?.source === "computer"
            ? allowComputer && selection
            : selection &&
              threadArtifacts.some((item) => item.id === selection.artifact.id) &&
              selection
    const setSelected = useCallback(
        (selection: SelectedArtifact | null) => {
            setSelectionState(selection ? { threadKey, selection } : null)
        },
        [threadKey]
    )
    const [computerExpanded, setComputerExpanded] = useState(false)
    const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set())
    const [dirCache, setDirCache] = useState<Record<string, DirectoryState>>({})

    // Only subscribe to metadata here. Reading the workspace still needs an explicit expansion.
    const computer = useQuery(
        api.computers.getMyComputer,
        allowComputer && isActiveRoute ? {} : "skip"
    )
    const listComputerDirectory = useAction(api.computers_node.listComputerDirectory)

    const available = allowComputer || threadArtifacts.length > 0
    useEffect(() => {
        if (!isActiveRoute) return
        setAvailability(available)
        return () => setAvailability(false)
    }, [available, isActiveRoute, setAvailability])

    const applyDirectoryResult = useCallback(
        (path: string, result: ListComputerDirectoryResult) => {
            if (result.status === "ready") {
                setDirCache((current) => ({
                    ...current,
                    [path]: {
                        status: "ready",
                        entries: result.entries,
                        truncated: result.truncated
                    }
                }))
                return
            }
            if (result.status === "asleep") {
                setDirCache((current) => ({ ...current, [path]: { status: "asleep" } }))
                return
            }
            if (result.status === "missing") {
                setDirCache((current) => ({
                    ...current,
                    [path]: { status: "error", message: "Silky's computer isn't set up yet" }
                }))
                return
            }
            setDirCache((current) => ({
                ...current,
                [path]: { status: "error", message: result.message }
            }))
        },
        []
    )

    const loadDirectory = useCallback(
        async (path: string, wake: boolean) => {
            setDirCache((current) => ({ ...current, [path]: { status: "loading" } }))
            try {
                const result = await listComputerDirectory({ path, wake })
                applyDirectoryResult(path, result)
            } catch (error) {
                setDirCache((current) => ({
                    ...current,
                    [path]: {
                        status: "error",
                        message: error instanceof Error ? error.message : "Could not load workspace"
                    }
                }))
            }
        },
        [applyDirectoryResult, listComputerDirectory]
    )

    // Only try once per expansion or refresh. The workspace can be asleep even
    // while the last reported computer state still says it's awake.
    const root = dirCache[""]
    useEffect(() => {
        if (!computerExpanded || !computer || root) return
        if (computer.state === "awake" || computer.state === "working") {
            void loadDirectory("", false)
        } else if (computer.state === "asleep" || computer.state === "archived") {
            setDirCache({ "": { status: "asleep" } })
        }
    }, [computer, computerExpanded, root, loadDirectory])

    const handleRefreshComputer = () => {
        setExpandedDirs(new Set())
        setDirCache({})
    }

    const handleToggleComputer = () => {
        if (!computerExpanded && root?.status !== "ready") handleRefreshComputer()
        setComputerExpanded(!computerExpanded)
    }

    const handleToggleDir = (path: string) => {
        const next = new Set(expandedDirs)
        if (!next.delete(path)) {
            next.add(path)
            const state = Object.hasOwn(dirCache, path) ? dirCache[path] : undefined
            if (!state || state.status === "asleep" || state.status === "error") {
                void loadDirectory(path, false)
            }
        }
        setExpandedDirs(next)
    }

    const handleSelectThreadArtifact = (artifact: ThreadArtifact) => {
        setSelected({ source: "thread", artifact })
    }

    const handleSelectComputerFile = (entry: ComputerWorkspaceEntry) => {
        setSelected({ source: "computer", path: entry.path, name: entry.name })
    }

    const handleJumpToMessage = useCallback(
        (messageId: string) => {
            if (!onJumpToMessage) return
            if (isMobile) setOpen(false)
            onJumpToMessage(messageId)
        },
        [isMobile, onJumpToMessage, setOpen]
    )

    if (!isActiveRoute || (isMobile && !drawerOpen)) return null

    const showThisChat = threadArtifacts.length > 0
    const showComputer = allowComputer && Boolean(computer)
    const computerTitle =
        computer?.name && computer.name !== COMPUTER_DEFAULT_NAME
            ? computer.name
            : "Silky's Computer"

    const computerUnavailableStatus =
        computer?.state === "setting_up"
            ? "Silky's computer is setting up..."
            : computer?.state === "busy"
              ? "Silky's computer is busy"
              : computer?.state === "stuck"
                ? "Silky's computer is not responding"
                : null

    const panelBody = selected ? (
        <ArtifactViewer
            key={
                selected.source === "thread"
                    ? `thread:${selected.artifact.id}`
                    : `computer:${selected.path}`
            }
            selection={selected}
            onBack={() => setSelected(null)}
            onClose={isMobile ? () => setOpen(false) : undefined}
            onJumpToMessage={onJumpToMessage ? handleJumpToMessage : undefined}
        />
    ) : (
        <div className="flex min-h-0 flex-1 flex-col">
            {!isMobile && (
                <div className="flex h-16 shrink-0 items-center border-border border-b pr-14 pl-4">
                    <span className="font-medium text-sm">Artifacts</span>
                </div>
            )}

            <div
                className={cn(
                    "min-h-0 flex-1 space-y-4 overflow-y-auto",
                    isMobile ? "px-4 pt-5 pb-6" : "p-2.5"
                )}
            >
                {!showThisChat && !showComputer && (
                    <p className="px-2 py-4 text-muted-foreground text-sm">
                        No files in this chat yet
                    </p>
                )}

                {showThisChat && (
                    <section aria-label="This Chat" className="space-y-0.5">
                        <h2 className="px-2 py-1 font-medium text-muted-foreground text-xs">
                            This Chat
                        </h2>
                        <div className="space-y-0.5">
                            {threadArtifacts.map((artifact) => (
                                <button
                                    key={artifact.id}
                                    type="button"
                                    className="flex h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => handleSelectThreadArtifact(artifact)}
                                >
                                    <ThreadArtifactIcon artifact={artifact} />
                                    <span className="min-w-0 flex-1 truncate">
                                        {artifact.title}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </section>
                )}

                {showComputer && (
                    <section aria-label={computerTitle} className="space-y-0.5">
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 text-left font-medium text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={handleToggleComputer}
                                aria-expanded={computerExpanded}
                            >
                                <ChevronRight
                                    className={cn(
                                        "size-3.5 shrink-0 transition-transform",
                                        computerExpanded && "rotate-90"
                                    )}
                                />
                                <HardDrive className="size-3.5 shrink-0" />
                                <span className="min-w-0 flex-1 truncate">{computerTitle}</span>
                            </button>

                            {computerExpanded && !computerUnavailableStatus && (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="size-7 shrink-0 rounded-[var(--radius-sm)] text-muted-foreground hover:text-foreground"
                                            onClick={handleRefreshComputer}
                                            aria-label="Refresh Files"
                                        >
                                            <RefreshCw className="size-3.5" />
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom">Refresh Files</TooltipContent>
                                </Tooltip>
                            )}
                        </div>

                        {computerExpanded && (
                            <div className="pt-0.5">
                                {computerUnavailableStatus ? (
                                    <p className="px-3 py-1.5 text-muted-foreground text-xs">
                                        {computerUnavailableStatus}
                                    </p>
                                ) : (
                                    <ComputerTreeBranch
                                        dirPath=""
                                        depth={0}
                                        dirCache={dirCache}
                                        expandedDirs={expandedDirs}
                                        onToggleDir={handleToggleDir}
                                        onSelectFile={handleSelectComputerFile}
                                        onWake={(path) => void loadDirectory(path, true)}
                                    />
                                )}
                            </div>
                        )}
                    </section>
                )}
            </div>
        </div>
    )

    if (isMobile) {
        return (
            <Drawer open={drawerOpen} onOpenChange={setOpen}>
                <DrawerContent className="flex max-h-[85dvh] min-h-[50dvh] flex-col overflow-hidden">
                    <DrawerTitle className="sr-only">Artifacts</DrawerTitle>
                    <DrawerDescription className="sr-only">
                        Browse and preview files.
                    </DrawerDescription>
                    {panelBody}
                </DrawerContent>
            </Drawer>
        )
    }

    if (!desktopSlot) return null

    return createPortal(panelBody, desktopSlot)
})
