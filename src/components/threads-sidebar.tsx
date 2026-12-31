import { CommandK } from "@/components/commandk"
import {
    openDevModerationNotice,
    openDevOnboarding,
    openDevProWelcome,
    openDevRenewalNudge,
    openDevUsageResetNotice
} from "@/components/onboarding/dev-onboarding"
import { Button } from "@/components/ui/button"
import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarRail,
    useSidebarActions
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { afterOverlayBack } from "@/hooks/use-overlay-back-dismiss"
import { useSession } from "@/hooks/auth-hooks"
import { useChatLayoutLocationSelect } from "@/hooks/use-layout-location"
import { useFunction } from "@/hooks/use-function"
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll"
import { useIsMobile } from "@/hooks/use-mobile"
import { useThreadDraftCleanup } from "@/hooks/use-thread-draft-cleanup"
import { useIsTouchDevice } from "@/hooks/use-touch-device"
import { useDiskCachedPaginatedQuery, useDiskCachedQuery } from "@/lib/convex-cached-query"
import { useShowContextualDevTools } from "@/lib/dev-tools"
import {
    isEditableShortcutTarget,
    matchesClearSidebarSelectionShortcut,
    matchesDeleteCurrentThreadShortcut,
    matchesNewChatShortcut
} from "@/lib/keyboard-shortcuts"
import { validateLibrarySearch } from "@/lib/library-search"
import { exportMultipleThreads, exportSingleThread } from "@/lib/thread-export-client"
import { cn } from "@/lib/utils"
import { useNavigate, useParams } from "@tanstack/react-router"
import { useConvex, useConvexAuth, useMutation, useQuery } from "convex/react"
import { PlayCircle } from "lucide-react"
import type { MouseEvent } from "react"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ImageGenerationSidebar } from "./library/image-generation-sidebar"
import { ImportThreadDialog } from "./threads/import-thread-button"
import { BulkDeleteThreadsDialog, BulkMoveThreadsDialog } from "./threads/sidebar-bulk-dialogs"
import {
    SidebarDialogsContainer,
    type SidebarDialogsHandle
} from "./threads/sidebar-dialogs-container"
import {
    MOBILE_SIDEBAR_HEADER_ACTIONS_HEIGHT,
    ThreadsSidebarHeader
} from "./threads/sidebar-header"
import { ImportJobsGroup } from "./threads/sidebar-import-jobs"
import {
    FoldersSection,
    LibraryLink,
    LoadMoreThreadRow,
    ThreadSections,
    groupThreadsByTime
} from "./threads/sidebar-sections"
import { applyThreadRangeSelection } from "./threads/selection-range"
import { SelectionToolbar } from "./threads/sidebar-selection-toolbar"
import type { SidebarProject, Thread, ThreadSelectionOptions } from "./threads/types"

function ThreadItemSkeleton() {
    return (
        <div className="flex h-9 w-full items-center px-2">
            <Skeleton className="h-4 w-[85%] rounded-md" />
        </div>
    )
}

function LoadingSkeleton() {
    return (
        <div className="flex flex-col gap-2 py-2">
            <div className="px-2">
                <Skeleton className="h-8 w-full" />
            </div>
            <div className="mt-4 flex flex-col gap-2 px-2">
                <div className="mb-2 flex flex-col gap-2">
                    <Skeleton className="h-4 w-20" />
                    <div className="flex flex-col">
                        <ThreadItemSkeleton />
                        <ThreadItemSkeleton />
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-4 w-24" />
                    <div className="flex flex-col">
                        <ThreadItemSkeleton />
                        <ThreadItemSkeleton />
                        <ThreadItemSkeleton />
                    </div>
                </div>
            </div>
        </div>
    )
}

function EmptyState({ message }: { message: string }) {
    return (
        <SidebarGroup>
            <SidebarGroupContent>
                <div className="p-4 text-center text-muted-foreground">{message}</div>
            </SidebarGroupContent>
        </SidebarGroup>
    )
}

function DevToolsGroup({
    onShowOnboarding,
    onShowProWelcome,
    onShowRenewalNudge,
    onShowWarningNotice,
    onShowStrikeNotice,
    onShowUsageResetNotice
}: {
    onShowOnboarding: () => void
    onShowProWelcome: () => void
    onShowRenewalNudge: () => void
    onShowWarningNotice: () => void
    onShowStrikeNotice: () => void
    onShowUsageResetNotice: (delivery: "instant" | "banked") => void
}) {
    return (
        <SidebarGroup>
            <SidebarGroupLabel>Dev</SidebarGroupLabel>
            <SidebarGroupContent>
                <div className="space-y-2 px-2">
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={onShowOnboarding}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Onboarding
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={onShowRenewalNudge}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Renewal Nudge
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={onShowProWelcome}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Pro Welcome
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={onShowWarningNotice}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Warning Notice
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={onShowStrikeNotice}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Strike Notice
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={() => onShowUsageResetNotice("instant")}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Usage Reset Notice
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 w-full justify-start"
                        onClick={() => onShowUsageResetNotice("banked")}
                    >
                        <PlayCircle className="h-4 w-4" />
                        Show Banked Reset Notice
                    </Button>
                </div>
            </SidebarGroupContent>
        </SidebarGroup>
    )
}

type SelectionScope = "thread" | "folder" | null

const EMPTY_THREAD_IDS: string[] = []

export const ThreadsSidebar = memo(function ThreadsSidebar({
    warmMobile
}: {
    warmMobile: boolean
}) {
    const [showGradient, setShowGradient] = useState(false)
    const [commandKOpen, setCommandKOpen] = useState(false)
    const [importOpen, setImportOpen] = useState(false)
    const [importDialogJobId, setImportDialogJobId] = useState<Id<"importJobs"> | null>(null)
    const [isSidebarHovered, setIsSidebarHovered] = useState(false)
    const [isSelectionMode, setIsSelectionMode] = useState(false)
    const [selectionScope, setSelectionScope] = useState<SelectionScope>(null)
    const [selectedThreadIds, setSelectedThreadIds] = useState<string[]>([])
    const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false)
    const [showBulkMoveDialog, setShowBulkMoveDialog] = useState(false)
    const [bulkMoveProjectId, setBulkMoveProjectId] = useState<string>("no-folder")
    const [isApplyingSelectionAction, setIsApplyingSelectionAction] = useState(false)
    const [isAltPressed, setIsAltPressed] = useState(false)

    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const selectionAnchorIdRef = useRef<string | null>(null)
    const importJobStatusRef = useRef<Record<string, string>>({})
    const dialogsRef = useRef<SidebarDialogsHandle>(null)
    const { data: session } = useSession()
    const navigate = useNavigate()
    const sidebarRouteState = useChatLayoutLocationSelect((location) => {
        if (!location.pathname.startsWith("/library")) return "chat"
        const librarySearch = validateLibrarySearch(location.search as Record<string, unknown>)
        return librarySearch.view === "archived" ? "library-archived" : "library-active"
    })
    const isLibraryMode = sidebarRouteState !== "chat"
    const isLibraryArchiveView = sidebarRouteState === "library-archived"
    const params = useParams({ strict: false }) as { threadId?: string; folderId?: string }
    const isMobile = useIsMobile()
    // Gate touch-vs-mouse interactions (context menu, long-press, Alt preview) on
    // actual pointer capability, not viewport width. Browser zoom shrinks the CSS
    // width below the mobile breakpoint, which must not disable mouse interactions.
    const isTouchDevice = useIsTouchDevice()
    const { closeMobileThen, setOpenMobile } = useSidebarActions()
    const auth = useConvexAuth()
    const convex = useConvex()
    const togglePinMutation = useMutation(api.threads.togglePinThread)
    const deleteThreadMutation = useMutation(api.threads.deleteThread)
    const moveThreadMutation = useMutation(api.folders.moveThreadToProject)
    const { deleteThreadDraft, flushPendingDraftAttachments } = useThreadDraftCleanup()

    useEffect(() => {
        if (auth.isLoading || !session?.user?.id) return
        void flushPendingDraftAttachments()
    }, [auth.isLoading, flushPendingDraftAttachments, session?.user?.id])

    const importJobs = useQuery(
        api.import_jobs.listImportJobs,
        session?.user?.id && !auth.isLoading ? { limit: 6 } : "skip"
    )
    const activeThread = useQuery(
        api.threads.getThread,
        params.threadId && session?.user?.id && !auth.isLoading
            ? { threadId: params.threadId as Id<"threads"> }
            : "skip"
    )
    const {
        results: allThreads,
        status,
        loadMore
    } = useDiskCachedPaginatedQuery(
        api.threads.getUserThreadsPaginated,
        {
            key: "threads",
            maxItems: 50
        },
        session?.user?.id && !auth.isLoading
            ? {
                  includeInFolder: false
              }
            : "skip",
        {
            initialNumItems: 50
        }
    )

    const projects = useDiskCachedQuery(
        api.folders.getUserProjects,
        {
            key: "projects",
            default: [],
            forceCache: true
        },
        session?.user?.id && !auth.isLoading ? {} : "skip"
    )

    const hasError = false
    const hasProjectsError = "error" in projects
    const resolvedProjects: SidebarProject[] = hasProjectsError ? [] : projects

    const isLoading = auth.isLoading && allThreads.length === 0 && resolvedProjects.length === 0

    const sentinelRef = useInfiniteScroll({
        hasMore: status === "CanLoadMore",
        isLoading: status === "LoadingMore",
        onLoadMore: () => loadMore(25),
        rootMargin: "200px",
        threshold: 0.1
    })

    const shouldShowDevTools = useShowContextualDevTools() && Boolean(session?.user?.id)

    const currentThreadForShortcut = useMemo(
        () =>
            (activeThread && !("error" in activeThread)
                ? (activeThread as Thread)
                : allThreads.find((thread) => thread._id === params.threadId)) ?? null,
        [activeThread, allThreads, params.threadId]
    )

    const selectedThreadsQuery = useQuery(
        api.threads.getUserThreadsByIds,
        selectedThreadIds.length > 0 && session?.user?.id && !auth.isLoading
            ? {
                  threadIds: selectedThreadIds as Id<"threads">[]
              }
            : "skip"
    )

    const selectedThreads = useMemo(() => selectedThreadsQuery ?? [], [selectedThreadsQuery])
    const selectedThreadsCount = selectedThreadIds.length
    const canBulkTogglePin =
        selectedThreads.length === selectedThreadsCount && selectedThreadsCount > 0
    const areAllSelectedPinned =
        canBulkTogglePin && selectedThreads.every((thread) => thread.pinned)
    const selectedThreadCountsByProject = useMemo(() => {
        const counts = new Map<string, number>()
        for (const thread of selectedThreads) {
            if (!thread.projectId) continue
            counts.set(thread.projectId, (counts.get(thread.projectId) ?? 0) + 1)
        }
        return counts
    }, [selectedThreads])
    const isThreadSelectionMode = isSelectionMode && selectionScope === "thread"
    const isFolderSelectionMode = isSelectionMode && selectionScope === "folder"
    const isDesktopSelectionPreview =
        !isTouchDevice && !isLibraryMode && isAltPressed && isSidebarHovered && !isSelectionMode

    const groupedNonProjectThreads = useMemo(() => groupThreadsByTime(allThreads), [allThreads])

    const activeImportJob = useMemo(
        () =>
            importJobs?.find(
                (job) =>
                    job.status === "queued" ||
                    job.status === "preparing" ||
                    job.status === "importing"
            ) ?? null,
        [importJobs]
    )
    useEffect(() => {
        if (!selectedThreadsQuery || selectedThreadIds.length === 0) {
            return
        }

        if (selectedThreadsQuery.length === selectedThreadIds.length) {
            return
        }

        const existingIds = new Set(selectedThreadsQuery.map((thread) => String(thread._id)))
        setSelectedThreadIds((previous) => previous.filter((threadId) => existingIds.has(threadId)))
    }, [selectedThreadIds.length, selectedThreadsQuery])

    useEffect(() => {
        if (isSelectionMode && selectedThreadIds.length === 0) {
            setIsSelectionMode(false)
            setSelectionScope(null)
            selectionAnchorIdRef.current = null
        }
    }, [isSelectionMode, selectedThreadIds.length])

    useEffect(() => {
        if (activeImportJob && !importDialogJobId) {
            setImportDialogJobId(activeImportJob._id)
        }
    }, [activeImportJob, importDialogJobId])

    useEffect(() => {
        if (!importJobs) return

        const nextStatuses: Record<string, string> = {}
        for (const job of importJobs) {
            const previousStatus = importJobStatusRef.current[job._id]
            nextStatuses[job._id] = job.status

            if (previousStatus === undefined || previousStatus === job.status) {
                continue
            }

            if (job.status === "completed") {
                toast.success(`Background import completed (${job.importedThreads} threads)`)
            } else if (job.status === "completed_with_errors") {
                toast.warning(
                    `Import finished with issues (${job.importedThreads} imported, ${job.failedThreads} failed)`
                )
            } else if (job.status === "failed") {
                toast.error("Background import failed")
            }
        }

        importJobStatusRef.current = nextStatuses
    }, [importJobs])

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (isEditableShortcutTarget(event.target)) {
                return
            }

            if (!matchesNewChatShortcut(event)) return

            event.preventDefault()
            navigate({ to: "/" })
        }

        document.addEventListener("keydown", handleKeyDown)
        return () => document.removeEventListener("keydown", handleKeyDown)
    }, [navigate])

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Alt") {
                return
            }

            if (isEditableShortcutTarget(event.target)) {
                return
            }

            setIsAltPressed(true)
        }

        const handleKeyUp = (event: KeyboardEvent) => {
            if (event.key !== "Alt") {
                return
            }

            setIsAltPressed(false)
        }

        const handleWindowBlur = () => {
            setIsAltPressed(false)
            setIsSidebarHovered(false)
        }

        document.addEventListener("keydown", handleKeyDown)
        document.addEventListener("keyup", handleKeyUp)
        window.addEventListener("blur", handleWindowBlur)

        return () => {
            document.removeEventListener("keydown", handleKeyDown)
            document.removeEventListener("keyup", handleKeyUp)
            window.removeEventListener("blur", handleWindowBlur)
        }
    }, [])

    useEffect(() => {
        const container = scrollContainerRef.current
        if (!container) return

        const handleScroll = () => {
            const { scrollTop, scrollHeight, clientHeight } = container
            // Ignore hidden measurements when the thread list uses content-visibility: hidden.
            if (clientHeight === 0) return
            const hasScrollableContent = scrollHeight > clientHeight
            const isScrolledToBottom = scrollHeight - scrollTop - clientHeight < 5
            setShowGradient(hasScrollableContent && !isScrolledToBottom)
        }

        handleScroll()
        container.addEventListener("scroll", handleScroll)

        const resizeObserver = new ResizeObserver(handleScroll)
        resizeObserver.observe(container)

        const mutationObserver = new MutationObserver(handleScroll)
        mutationObserver.observe(container, {
            childList: true,
            subtree: true
        })

        return () => {
            container.removeEventListener("scroll", handleScroll)
            resizeObserver.disconnect()
            mutationObserver.disconnect()
        }
    }, [])

    const handleOpenRenameDialog = useFunction((thread: Thread) => {
        dialogsRef.current?.openRename(thread)
    })

    const handleOpenMoveDialog = useFunction((thread: Thread) => {
        dialogsRef.current?.openMove(thread)
    })

    const handleOpenDeleteDialog = useFunction((thread: Thread) => {
        dialogsRef.current?.openDelete(thread)
    })

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (isEditableShortcutTarget(event.target)) {
                return
            }

            if (!currentThreadForShortcut || !matchesDeleteCurrentThreadShortcut(event)) {
                return
            }

            event.preventDefault()
            handleOpenDeleteDialog(currentThreadForShortcut)
        }

        document.addEventListener("keydown", handleKeyDown)
        return () => document.removeEventListener("keydown", handleKeyDown)
    }, [currentThreadForShortcut, handleOpenDeleteDialog])

    const handleStartSelection = useFunction((thread: Thread) => {
        setSelectionScope("thread")
        setIsSelectionMode(true)
        setSelectedThreadIds([thread._id])
        selectionAnchorIdRef.current = thread._id
    })

    const handleToggleSelection = useFunction(
        (thread: Thread, options?: ThreadSelectionOptions) => {
            if (!isSelectionMode) {
                setIsSelectionMode(true)
            }

            if (selectionScope !== "thread") {
                setSelectionScope("thread")
            }

            const anchorId = selectionAnchorIdRef.current
            selectionAnchorIdRef.current = thread._id

            // Folder threads load per folder, so the rendered rows are the only
            // place the full visible order exists.
            const orderedThreadIds =
                options?.extendRange && anchorId
                    ? Array.from(
                          scrollContainerRef.current?.querySelectorAll<HTMLElement>(
                              "[data-sidebar-thread-id]"
                          ) ?? [],
                          (element) => element.dataset.sidebarThreadId ?? ""
                      )
                    : null

            setSelectedThreadIds((previous) => {
                if (orderedThreadIds && anchorId) {
                    const ranged = applyThreadRangeSelection({
                        orderedThreadIds,
                        selectedThreadIds: previous,
                        anchorId,
                        targetId: thread._id
                    })
                    if (ranged) return ranged
                }

                return previous.includes(thread._id)
                    ? previous.filter((threadId) => threadId !== thread._id)
                    : [...previous, thread._id]
            })
        }
    )

    const handleExitSelectionMode = useFunction(() => {
        setIsSelectionMode(false)
        setSelectionScope(null)
        setSelectedThreadIds([])
        selectionAnchorIdRef.current = null
        setShowBulkDeleteDialog(false)
        setShowBulkMoveDialog(false)
        setBulkMoveProjectId("no-folder")
    })

    useEffect(() => {
        if (!isSelectionMode) return

        const handleKeyDown = (event: KeyboardEvent) => {
            // Radix prevents the Escape it uses to dismiss a dialog or menu, so
            // closing one of those leaves the selection intact.
            if (event.defaultPrevented || isEditableShortcutTarget(event.target)) {
                return
            }

            if (!matchesClearSidebarSelectionShortcut(event)) return

            event.preventDefault()
            handleExitSelectionMode()
        }

        document.addEventListener("keydown", handleKeyDown)
        return () => document.removeEventListener("keydown", handleKeyDown)
    }, [isSelectionMode, handleExitSelectionMode])

    const handleOpenImportJob = useFunction((jobId: Id<"importJobs">) => {
        setImportDialogJobId(jobId)
        closeMobileThen(() => setImportOpen(true))
    })

    const handleSelectAllThreads = useFunction(() => {
        if (!isThreadSelectionMode) return

        setSelectedThreadIds((previous) =>
            Array.from(new Set([...previous, ...allThreads.map((thread) => thread._id)]))
        )
    })

    const handleStartFolderSelection = useFunction(async (project: SidebarProject) => {
        if (project.threadCount === 0) return

        try {
            const threadIds = await convex.query(api.threads.getThreadIdsByProject, {
                projectId: project._id
            })

            if (threadIds.length === 0) return

            setSelectionScope("folder")
            setIsSelectionMode(true)
            setSelectedThreadIds(threadIds)
        } catch (error) {
            console.error("Failed to load folder threads for selection:", error)
            toast.error("Failed to select folder threads")
        }
    })

    const handleToggleFolderSelection = useFunction(async (project: SidebarProject) => {
        if (project.threadCount === 0) return

        try {
            const threadIds = await convex.query(api.threads.getThreadIdsByProject, {
                projectId: project._id
            })

            if (threadIds.length === 0) return

            if (selectionScope !== "folder") {
                setSelectionScope("folder")
            }

            if (!isSelectionMode) {
                setIsSelectionMode(true)
            }

            const folderThreadIdSet = new Set(threadIds.map(String))
            setSelectedThreadIds((previous) => {
                const isFullySelected = threadIds.every((threadId) => previous.includes(threadId))

                if (isFullySelected) {
                    return previous.filter((threadId) => !folderThreadIdSet.has(threadId))
                }

                return Array.from(new Set([...previous, ...threadIds]))
            })
        } catch (error) {
            console.error("Failed to toggle folder thread selection:", error)
            toast.error("Failed to update folder selection")
        }
    })

    const getFolderSelectionState = useFunction(
        (project: SidebarProject, threadCount: number): "none" | "some" | "all" => {
            if (threadCount === 0) return "none"

            const selectedCount = selectedThreadCountsByProject.get(project._id) ?? 0
            if (selectedCount === 0) return "none"
            if (selectedCount >= threadCount) return "all"
            return "some"
        }
    )

    const handleExportThread = useFunction(async (thread: Thread) => {
        try {
            await exportSingleThread({
                convex,
                threadId: thread._id
            })
        } catch (error) {
            console.error("Failed to export thread:", error)
            toast.error(error instanceof Error ? error.message : "Failed to export conversation")
        }
    })

    const handleExportSelectedThreads = useFunction(async () => {
        if (selectedThreadsCount === 0) return

        setIsApplyingSelectionAction(true)
        try {
            await exportMultipleThreads({
                convex,
                threadIds: selectedThreadIds as Id<"threads">[]
            })
        } catch (error) {
            console.error("Failed to export selected threads:", error)
            toast.error(
                error instanceof Error ? error.message : "Failed to export selected threads"
            )
        } finally {
            setIsApplyingSelectionAction(false)
        }
    })

    const handleBulkTogglePin = useFunction(async () => {
        if (selectedThreads.length === 0 || selectedThreads.length !== selectedThreadsCount) return

        const shouldPin = !selectedThreads.every((thread) => thread.pinned)
        const threadsToToggle = selectedThreads.filter(
            (thread) => Boolean(thread.pinned) !== shouldPin
        )

        if (threadsToToggle.length === 0) return

        setIsApplyingSelectionAction(true)
        try {
            await Promise.all(
                threadsToToggle.map((thread) => togglePinMutation({ threadId: thread._id }))
            )
            toast.success(
                shouldPin
                    ? `Pinned ${threadsToToggle.length} thread${threadsToToggle.length === 1 ? "" : "s"}`
                    : `Unpinned ${threadsToToggle.length} thread${threadsToToggle.length === 1 ? "" : "s"}`
            )
        } catch (error) {
            console.error("Failed to update selected thread pins:", error)
            toast.error("Failed to update selected threads")
        } finally {
            setIsApplyingSelectionAction(false)
        }
    })

    const handleConfirmBulkDelete = useFunction(async () => {
        if (selectedThreadsCount === 0) return

        setIsApplyingSelectionAction(true)
        try {
            if (selectedThreadIds.includes(params.threadId as string)) {
                navigate({ to: "/", replace: true })
            }

            const results = await Promise.all(
                selectedThreadIds.map((threadId) =>
                    deleteThreadMutation({ threadId: threadId as Id<"threads"> })
                )
            )
            results.forEach((result, index) => {
                if (!result || !("error" in result)) {
                    deleteThreadDraft(selectedThreadIds[index])
                }
            })
            if (results.some((result) => result && "error" in result)) {
                throw new Error("One or more threads could not be deleted")
            }
            toast.success(
                `Deleted ${selectedThreadsCount} thread${selectedThreadsCount === 1 ? "" : "s"}`
            )
            handleExitSelectionMode()
        } catch (error) {
            console.error("Failed to delete selected threads:", error)
            toast.error("Failed to delete selected threads")
        } finally {
            setIsApplyingSelectionAction(false)
            setShowBulkDeleteDialog(false)
        }
    })

    const handleOpenBulkMoveDialog = useFunction(() => {
        setBulkMoveProjectId("no-folder")
        setShowBulkMoveDialog(true)
    })

    const handleOpenBulkDeleteDialog = useFunction(() => {
        setShowBulkDeleteDialog(true)
    })

    const handleConfirmBulkMove = useFunction(async () => {
        if (selectedThreadsCount === 0) return

        const targetProjectId =
            bulkMoveProjectId === "no-folder" ? undefined : (bulkMoveProjectId as Id<"projects">)

        setIsApplyingSelectionAction(true)
        try {
            await Promise.all(
                selectedThreadIds.map((threadId) =>
                    moveThreadMutation({
                        threadId: threadId as Id<"threads">,
                        projectId: targetProjectId
                    })
                )
            )

            const targetName = targetProjectId
                ? resolvedProjects.find((project) => project._id === targetProjectId)?.name ||
                  "folder"
                : "General"

            toast.success(
                `Moved ${selectedThreadsCount} thread${selectedThreadsCount === 1 ? "" : "s"} to ${targetName}`
            )
            handleExitSelectionMode()
        } catch (error) {
            console.error("Failed to move selected threads:", error)
            toast.error("Failed to move selected threads")
        } finally {
            setIsApplyingSelectionAction(false)
            setShowBulkMoveDialog(false)
        }
    })

    const handleNewChatClick = useFunction((event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        document.dispatchEvent(new CustomEvent("new_chat"))
        setOpenMobile(false)

        afterOverlayBack(() => navigate({ to: "/" }))
    })

    const handleImportClick = useFunction(() => {
        setImportDialogJobId(activeImportJob?._id ?? null)
        closeMobileThen(() => setImportOpen(true))
    })

    const handleImportedThread = useFunction((threadId: Id<"threads">) => {
        setImportOpen(false)
        afterOverlayBack(() => navigate({ to: "/thread/$threadId", params: { threadId } }))
    })

    const handleSearchClick = useFunction(() => {
        setOpenMobile(false)
        setCommandKOpen(true)
    })

    const handleShowOnboardingClick = useFunction(() => {
        setOpenMobile(false)
        openDevOnboarding()
    })

    const handleShowRenewalNudgeClick = useFunction(() => {
        setOpenMobile(false)
        openDevRenewalNudge()
    })

    const handleShowProWelcomeClick = useFunction(() => {
        setOpenMobile(false)
        openDevProWelcome()
    })

    const handleShowWarningNoticeClick = useFunction(() => {
        setOpenMobile(false)
        openDevModerationNotice("warning")
    })

    const handleShowStrikeNoticeClick = useFunction(() => {
        setOpenMobile(false)
        openDevModerationNotice("strike")
    })

    const handleShowUsageResetNoticeClick = useFunction((delivery: "instant" | "banked") => {
        setOpenMobile(false)
        openDevUsageResetNotice(delivery)
    })

    const renderContent = () => {
        if (isLoading) {
            return <LoadingSkeleton />
        }

        if (hasError || hasProjectsError) {
            return <></>
        }

        const hasProjects = resolvedProjects.length > 0
        const hasNonProjectThreads = allThreads.length > 0

        if (!hasProjects && !hasNonProjectThreads) {
            return (
                <>
                    <LibraryLink />
                    <FoldersSection
                        projects={resolvedProjects}
                        currentFolderId={params.folderId}
                        isSelectionMode={isFolderSelectionMode || isDesktopSelectionPreview}
                        getFolderSelectionState={getFolderSelectionState}
                        onToggleFolderSelection={handleToggleFolderSelection}
                        onStartFolderSelection={handleStartFolderSelection}
                    />
                    <EmptyState message="No threads found" />
                </>
            )
        }

        return (
            <>
                <LibraryLink />
                {importJobs && importJobs.length > 0 && (
                    <ImportJobsGroup jobs={importJobs} onOpenJob={handleOpenImportJob} />
                )}
                <FoldersSection
                    projects={resolvedProjects}
                    currentFolderId={params.folderId}
                    isSelectionMode={isFolderSelectionMode || isDesktopSelectionPreview}
                    activeThreadId={params.threadId}
                    nestedThreadSelectionMode={isThreadSelectionMode || isDesktopSelectionPreview}
                    selectedThreadIds={
                        isThreadSelectionMode || isDesktopSelectionPreview
                            ? selectedThreadIds
                            : EMPTY_THREAD_IDS
                    }
                    canBulkTogglePin={canBulkTogglePin}
                    areAllSelectedPinned={areAllSelectedPinned}
                    getFolderSelectionState={getFolderSelectionState}
                    onToggleFolderSelection={handleToggleFolderSelection}
                    onStartFolderSelection={handleStartFolderSelection}
                    onOpenRenameThreadDialog={handleOpenRenameDialog}
                    onOpenMoveThreadDialog={handleOpenMoveDialog}
                    onOpenDeleteThreadDialog={handleOpenDeleteDialog}
                    onExportThread={handleExportThread}
                    onExportSelected={handleExportSelectedThreads}
                    onToggleThreadSelection={handleToggleSelection}
                    onStartThreadSelection={handleStartSelection}
                    onBulkTogglePin={handleBulkTogglePin}
                    onOpenBulkMoveDialog={handleOpenBulkMoveDialog}
                    onOpenBulkDeleteDialog={handleOpenBulkDeleteDialog}
                />
                {allThreads.length > 0 && (
                    <ThreadSections
                        groupedThreads={groupedNonProjectThreads}
                        activeThreadId={params.threadId}
                        isSelectionMode={isThreadSelectionMode || isDesktopSelectionPreview}
                        selectedThreadIds={
                            isThreadSelectionMode || isDesktopSelectionPreview
                                ? selectedThreadIds
                                : EMPTY_THREAD_IDS
                        }
                        canBulkTogglePin={canBulkTogglePin}
                        areAllSelectedPinned={areAllSelectedPinned}
                        onOpenRenameDialog={handleOpenRenameDialog}
                        onOpenMoveDialog={handleOpenMoveDialog}
                        onOpenDeleteDialog={handleOpenDeleteDialog}
                        onExportThread={handleExportThread}
                        onExportSelected={handleExportSelectedThreads}
                        onToggleSelection={handleToggleSelection}
                        onStartSelection={handleStartSelection}
                        onBulkTogglePin={handleBulkTogglePin}
                        onOpenBulkMoveDialog={handleOpenBulkMoveDialog}
                        onOpenBulkDeleteDialog={handleOpenBulkDeleteDialog}
                        trailingItem={
                            status === "CanLoadMore" || status === "LoadingMore" ? (
                                <LoadMoreThreadRow
                                    isLoading={status === "LoadingMore"}
                                    sentinelRef={sentinelRef}
                                />
                            ) : undefined
                        }
                    />
                )}
            </>
        )
    }

    return (
        <>
            <Sidebar variant="inset" warmMobile={warmMobile}>
                <ThreadsSidebarHeader
                    onNewChat={handleNewChatClick}
                    onImportClick={handleImportClick}
                    onSearchClick={handleSearchClick}
                    isLibraryMode={isLibraryMode}
                    isMobile={isMobile}
                />
                <div
                    className={cn(
                        "relative flex min-h-0 flex-1 overflow-hidden",
                        isMobile && "pointer-events-none"
                    )}
                    onPointerEnter={isMobile ? undefined : () => setIsSidebarHovered(true)}
                    onPointerLeave={isMobile ? undefined : () => setIsSidebarHovered(false)}
                >
                    <div
                        style={
                            isMobile
                                ? {
                                      transform: isLibraryMode
                                          ? "translate3d(0, 0, 0)"
                                          : `translate3d(0, ${MOBILE_SIDEBAR_HEADER_ACTIONS_HEIGHT}, 0)`
                                  }
                                : undefined
                        }
                        className={cn(
                            "relative flex min-h-0 flex-1 flex-col",
                            isMobile &&
                                "pointer-events-auto bg-sidebar pt-2 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
                        )}
                        onPointerEnter={isMobile ? () => setIsSidebarHovered(true) : undefined}
                        onPointerLeave={isMobile ? () => setIsSidebarHovered(false) : undefined}
                    >
                        <div className="relative flex min-h-0 flex-1">
                            <SidebarContent
                                ref={scrollContainerRef}
                                aria-hidden={isLibraryMode}
                                style={
                                    isMobile
                                        ? {
                                              zIndex: isLibraryMode ? 0 : 1,
                                              contentVisibility: isLibraryMode
                                                  ? "hidden"
                                                  : "visible",
                                              paddingBottom: MOBILE_SIDEBAR_HEADER_ACTIONS_HEIGHT
                                          }
                                        : undefined
                                }
                                className={cn(
                                    "scrollbar-hide absolute inset-0 overscroll-contain",
                                    isMobile
                                        ? "transition-none"
                                        : "transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
                                    !isMobile &&
                                        (isLibraryMode
                                            ? "pointer-events-none -translate-x-4 opacity-0"
                                            : "translate-x-0 opacity-100")
                                )}
                            >
                                {shouldShowDevTools && (
                                    <DevToolsGroup
                                        onShowOnboarding={handleShowOnboardingClick}
                                        onShowProWelcome={handleShowProWelcomeClick}
                                        onShowRenewalNudge={handleShowRenewalNudgeClick}
                                        onShowWarningNotice={handleShowWarningNoticeClick}
                                        onShowStrikeNotice={handleShowStrikeNoticeClick}
                                        onShowUsageResetNotice={handleShowUsageResetNoticeClick}
                                    />
                                )}
                                {renderContent()}
                            </SidebarContent>

                            <div
                                aria-hidden={!isLibraryMode}
                                style={
                                    isMobile
                                        ? {
                                              zIndex: isLibraryMode ? 1 : 0,
                                              contentVisibility: isLibraryMode
                                                  ? "visible"
                                                  : "hidden"
                                          }
                                        : undefined
                                }
                                className={cn(
                                    "absolute inset-0 flex flex-col bg-sidebar",
                                    !isMobile &&
                                        (isLibraryMode
                                            ? "pointer-events-auto visible"
                                            : "pointer-events-none invisible")
                                )}
                            >
                                <div
                                    className={cn(
                                        "h-full w-full",
                                        isMobile
                                            ? "transition-none"
                                            : "transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
                                        !isMobile &&
                                            (isLibraryMode
                                                ? "translate-x-0 opacity-100"
                                                : "translate-x-4 opacity-0")
                                    )}
                                >
                                    <ImageGenerationSidebar disabled={isLibraryArchiveView} />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div
                    className={cn(
                        "pointer-events-none absolute right-0 bottom-0 left-0 h-20 bg-gradient-to-t from-sidebar via-sidebar/60 to-transparent transition-opacity duration-300",
                        showGradient && !isLibraryMode ? "opacity-100" : "opacity-0"
                    )}
                />
                {isSelectionMode && (
                    <SelectionToolbar
                        selectedThreads={selectedThreads}
                        selectedCount={selectedThreadsCount}
                        canSelectAllThreads={isThreadSelectionMode}
                        isApplyingSelectionAction={isApplyingSelectionAction}
                        onSelectAllThreads={handleSelectAllThreads}
                        onBulkTogglePin={handleBulkTogglePin}
                        onOpenBulkMoveDialog={handleOpenBulkMoveDialog}
                        onOpenBulkDeleteDialog={handleOpenBulkDeleteDialog}
                        onExitSelectionMode={handleExitSelectionMode}
                    />
                )}
                <SidebarDialogsContainer ref={dialogsRef} projects={resolvedProjects} />
                <SidebarRail />
            </Sidebar>
            <BulkMoveThreadsDialog
                open={showBulkMoveDialog}
                onOpenChange={setShowBulkMoveDialog}
                selectedThreadsCount={selectedThreadsCount}
                bulkMoveProjectId={bulkMoveProjectId}
                onBulkMoveProjectIdChange={setBulkMoveProjectId}
                isApplyingSelectionAction={isApplyingSelectionAction}
                projects={resolvedProjects}
                onConfirm={handleConfirmBulkMove}
            />
            <BulkDeleteThreadsDialog
                open={showBulkDeleteDialog}
                onOpenChange={setShowBulkDeleteDialog}
                selectedThreadsCount={selectedThreadsCount}
                isApplyingSelectionAction={isApplyingSelectionAction}
                onConfirm={handleConfirmBulkDelete}
            />
            <ImportThreadDialog
                open={importOpen}
                onOpenChange={setImportOpen}
                projects={resolvedProjects}
                jobId={importDialogJobId}
                onJobIdChange={setImportDialogJobId}
                onImported={handleImportedThread}
            />
            <CommandK open={commandKOpen} onOpenChange={setCommandKOpen} />
        </>
    )
})
