import { SidebarProvider, useSidebar } from "@/components/ui/sidebar"
import { useArtifactsPanelStore } from "@/lib/artifacts-panel-store"
import { parseSidebarWidthPx } from "@/lib/library-grid-sizes"
import {
    type CSSProperties,
    type ReactNode,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore
} from "react"

const WIDTH_KEY = "artifacts:width"
const MIN_WIDTH = 304
const DEFAULT_WIDTH = 384
const CHAT_SHARE = 0.45
const MIN_CHAT_WIDTH = 408
const INSET = 8

function subscribeViewport(onResize: () => void) {
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
}

const noopSubscribe = () => () => {}

const viewportWidth = () => window.innerWidth
const serverWidth = () => 0

function readWidth() {
    try {
        const saved = Number(localStorage.getItem(WIDTH_KEY))
        if (Number.isFinite(saved) && saved >= MIN_WIDTH) return saved
    } catch {
        // Storage may be disabled.
    }
    return DEFAULT_WIDTH
}

export function ChatSidebars({ children }: { children: ReactNode }) {
    return (
        <SidebarProvider className="relative md:overflow-clip">
            <ChatSidebarLayout>{children}</ChatSidebarLayout>
        </SidebarProvider>
    )
}

// Keep drag updates local to the shell. The chat and file viewer stay mounted.
function ChatSidebarLayout({ children }: { children: ReactNode }) {
    const {
        isMobile,
        open: threadsOpen,
        setOpen: setThreadsOpen,
        width: threadsWidth,
        isDraggingRail
    } = useSidebar()
    const isOpen = useArtifactsPanelStore((state) => state.isOpen) && !isMobile
    const setArtifactsOpen = useArtifactsPanelStore((state) => state.setOpen)
    const setSlot = useArtifactsPanelStore((state) => state.setDesktopSlot)
    const [width, setWidth] = useState(readWidth)
    const layout = useRef<HTMLDivElement>(null)
    const [drag, setDrag] = useState<{
        x: number
        startWidth: number
        width: number
        chatWidth?: number
    } | null>(null)
    if (!isOpen && drag) setDrag(null)

    // Account for the whole left rail and both inset margins before sizing files.
    // A constrained window must not overwrite the user's saved width. Skip window
    // resize work on phones, where the desktop artifacts rail is hidden.
    const viewport = useSyncExternalStore(
        isMobile ? noopSubscribe : subscribeViewport,
        isMobile ? serverWidth : viewportWidth,
        serverWidth
    )
    const chatMinimum = Math.max(MIN_CHAT_WIDTH, Math.ceil(viewport * CHAT_SHARE))
    const available = viewport - chatMinimum - INSET
    const rail = parseSidebarWidthPx(threadsWidth)
    const fitsBoth = available >= rail + MIN_WIDTH
    const maximum = available - (threadsOpen && fitsBoth ? rail : INSET)
    const fitWidth = (value: number) => Math.max(MIN_WIDTH, Math.min(Math.round(value), maximum))
    const activeDrag = isOpen ? drag : null
    const displayedWidth = fitWidth(activeDrag ? activeDrag.width : width)

    const previousThreadsOpen = useRef(threadsOpen)
    useLayoutEffect(() => {
        const openingThreads = threadsOpen && !previousThreadsOpen.current
        previousThreadsOpen.current = threadsOpen
        if (!isOpen || !threadsOpen || fitsBoth || !viewport) return
        if (openingThreads || isDraggingRail) setArtifactsOpen(false)
        else setThreadsOpen(false)
    }, [isOpen, threadsOpen, fitsBoth, viewport, isDraggingRail, setThreadsOpen, setArtifactsOpen])

    const saveWidth = (value: number) => {
        const next = fitWidth(value)
        setWidth(next)
        try {
            localStorage.setItem(WIDTH_KEY, String(next))
        } catch {
            // The current session can still use the chosen width.
        }
    }

    const isDragging = !!activeDrag || isDraggingRail

    return (
        <div
            ref={layout}
            className="chat-layout contents"
            data-artifacts-open={isOpen}
            style={
                isMobile
                    ? undefined
                    : ({
                          "--artifacts-width": `${displayedWidth}px`,
                          "--drag-chat-width": activeDrag?.chatWidth
                              ? `${activeDrag.chatWidth}px`
                              : undefined
                      } as CSSProperties)
            }
        >
            {children}
            <div
                aria-hidden="true"
                className="hidden w-(--artifacts-space) shrink-0 transition-[width] duration-200 ease-linear data-[dragging=true]:transition-none motion-reduce:transition-none md:block"
                data-dragging={isDragging}
            />
            <aside
                aria-label="Artifacts"
                inert={!isOpen}
                data-open={isOpen}
                data-dragging={isDragging}
                className="absolute inset-y-2 right-0 hidden w-(--artifacts-width) translate-x-full pr-2 transition-[translate,width] duration-200 ease-linear data-[open=true]:translate-x-0 data-[dragging=true]:transition-none motion-reduce:transition-none md:flex"
            >
                <div
                    ref={setSlot}
                    className="flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-xl)] bg-background text-foreground shadow-sm"
                />
                {isOpen && (
                    <button
                        type="button"
                        aria-label="Resize Artifacts"
                        title="Resize Artifacts"
                        className="absolute inset-y-2 left-0 z-10 w-3 -translate-x-1/2 cursor-ew-resize touch-none select-none after:absolute after:inset-y-2 after:left-1/2 after:w-px hover:after:bg-sidebar-ring focus-visible:after:bg-sidebar-ring active:after:bg-sidebar-ring"
                        onPointerDown={(event) => {
                            if (event.button !== 0 || !event.isPrimary) return
                            event.preventDefault()
                            event.currentTarget.setPointerCapture(event.pointerId)
                            // Let the divider follow the pointer, but reflow the conversation
                            // only once on release. Each reflow can remeasure dozens of rows.
                            setDrag({
                                x: event.clientX,
                                startWidth: displayedWidth,
                                width: displayedWidth,
                                chatWidth:
                                    layout.current?.querySelector<HTMLElement>(".chat-viewport")
                                        ?.offsetWidth
                            })
                        }}
                        onPointerMove={(event) => {
                            if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId))
                                return
                            const next = fitWidth(drag.startWidth + drag.x - event.clientX)
                            setDrag((current) =>
                                current && current.width !== next
                                    ? { ...current, width: next }
                                    : current
                            )
                        }}
                        onLostPointerCapture={() => {
                            setDrag(null)
                            if (drag && displayedWidth !== drag.startWidth)
                                saveWidth(displayedWidth)
                        }}
                        onKeyDown={(event) => {
                            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
                            event.preventDefault()
                            const next = fitWidth(
                                displayedWidth + (event.key === "ArrowLeft" ? 16 : -16)
                            )
                            if (next !== displayedWidth) saveWidth(next)
                        }}
                    />
                )}
            </aside>
        </div>
    )
}
