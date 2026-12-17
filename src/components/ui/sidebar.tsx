"use client"

import { Slot } from "@radix-ui/react-slot"
import { type VariantProps, cva } from "class-variance-authority"
import { PanelLeft } from "lucide-react"
import * as React from "react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useIsMobile } from "@/hooks/use-mobile"
import { matchesSidebarToggleShortcut } from "@/lib/keyboard-shortcuts"
import { useOverlayBackDismiss } from "@/hooks/use-overlay-back-dismiss"
import { useSidebarResize } from "@/hooks/use-sidebar-resize"
import { mergeButtonRefs } from "@/lib/merge-button-refs"
import { cn } from "@/lib/utils"

const SIDEBAR_COOKIE_NAME = "sidebar:state"
const SIDEBAR_WIDTH_COOKIE_NAME = "sidebar:width"
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = "19rem"
const SIDEBAR_WIDTH_MOBILE = "18rem"
const SIDEBAR_WIDTH_ICON = "3rem"
const MOBILE_CLOSE_FALLBACK_MS = 400

const runAfterNextPaint = (action: () => void) => {
    if (typeof window.requestAnimationFrame !== "function") {
        window.setTimeout(action, 0)
        return
    }

    window.requestAnimationFrame(() => {
        window.requestAnimationFrame(action)
    })
}
//* new constants for sidebar resizing
// The full aspect-ratio row needs 16rem, with another 3rem consumed by the
// library section and inset-shell padding. Model rows fit within the same floor
// while retaining a dedicated checkmark lane.
const MIN_SIDEBAR_WIDTH = "19rem"
const MAX_SIDEBAR_WIDTH = "22rem"

type SidebarContext = {
    state: "expanded" | "collapsed"
    open: boolean
    setOpen: (open: boolean) => void
    openMobile: boolean
    setOpenMobile: (open: boolean) => void
    closeMobileThen: (action: () => void) => void
    completeMobileClose: () => void
    isMobile: boolean
    toggleSidebar: () => void
    //* new properties for sidebar resizing
    width: string
    setWidth: (width: string) => void
    //* new properties for tracking is dragging rail
    isDraggingRail: boolean
    setIsDraggingRail: (isDraggingRail: boolean) => void
}

const SidebarContext = React.createContext<SidebarContext | null>(null)
const SidebarActionsContext = React.createContext<{
    isMobile: boolean
    setOpenMobile: (open: boolean) => void
    closeMobileThen: (action: () => void) => void
} | null>(null)

function useSidebar() {
    const context = React.useContext(SidebarContext)
    if (!context) {
        throw new Error("useSidebar must be used within a SidebarProvider.")
    }

    return context
}

function useSidebarActions() {
    const context = React.useContext(SidebarActionsContext)
    if (!context) {
        throw new Error("useSidebarActions must be used within a SidebarProvider.")
    }

    return context
}

const SidebarProvider = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<"div"> & {
        defaultOpen?: boolean
        open?: boolean
        onOpenChange?: (open: boolean) => void
        //* new prop for default width
        defaultWidth?: string
    }
>(
    (
        {
            defaultOpen = true,
            open: openProp,
            onOpenChange: setOpenProp,
            className,
            style,
            children,
            defaultWidth = SIDEBAR_WIDTH,
            ...props
        },
        ref
    ) => {
        const isMobile = useIsMobile()

        // Helper function to get cookie value
        const getCookie = React.useCallback((name: string): string | null => {
            if (typeof document === "undefined") return null
            const value = `; ${document.cookie}`
            const parts = value.split(`; ${name}=`)
            if (parts.length === 2) {
                return parts.pop()?.split(";").shift() || null
            }
            return null
        }, [])

        // Initialize width from cookie or default
        const [width, setWidth] = React.useState(() => {
            const savedWidth = getCookie(SIDEBAR_WIDTH_COOKIE_NAME)
            return savedWidth || defaultWidth
        })

        const [openMobile, setOpenMobile] = React.useState(false)
        const openMobileRef = React.useRef(openMobile)
        const isMobileRef = React.useRef(isMobile)
        openMobileRef.current = openMobile
        isMobileRef.current = isMobile
        const pendingMobileCloseActionRef = React.useRef<(() => void) | null>(null)
        const mobileCloseFallbackRef = React.useRef<number | null>(null)
        //* new state for tracking is dragging rail
        const [isDraggingRail, setIsDraggingRail] = React.useState(false)

        // This is the internal state of the sidebar.
        // We use openProp and setOpenProp for control from outside the component.
        const [_open, _setOpen] = React.useState(() => {
            const savedState = getCookie(SIDEBAR_COOKIE_NAME)
            if (savedState !== null) {
                return savedState === "true"
            }
            return defaultOpen
        })
        const open = openProp ?? _open
        const completeMobileClose = React.useCallback(() => {
            if (mobileCloseFallbackRef.current !== null) {
                window.clearTimeout(mobileCloseFallbackRef.current)
                mobileCloseFallbackRef.current = null
            }

            const action = pendingMobileCloseActionRef.current
            pendingMobileCloseActionRef.current = null
            if (action) {
                runAfterNextPaint(action)
            }
        }, [])
        const closeMobileThen = React.useCallback(
            (action: () => void) => {
                if (!isMobileRef.current || !openMobileRef.current) {
                    action()
                    return
                }

                pendingMobileCloseActionRef.current = action
                setOpenMobile(false)

                if (mobileCloseFallbackRef.current !== null) {
                    window.clearTimeout(mobileCloseFallbackRef.current)
                }
                mobileCloseFallbackRef.current = window.setTimeout(
                    completeMobileClose,
                    MOBILE_CLOSE_FALLBACK_MS
                )
            },
            [completeMobileClose]
        )

        React.useEffect(
            () => () => {
                if (mobileCloseFallbackRef.current !== null) {
                    window.clearTimeout(mobileCloseFallbackRef.current)
                }
            },
            []
        )
        const setOpen = React.useCallback(
            (value: boolean | ((value: boolean) => boolean)) => {
                const openState = typeof value === "function" ? value(open) : value
                if (setOpenProp) {
                    setOpenProp(openState)
                } else {
                    _setOpen(openState)
                }

                // This sets the cookie to keep the sidebar state.
                document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
            },
            [setOpenProp, open]
        )

        // Enhanced setWidth function to persist to cookies
        const setWidthWithPersistence = React.useCallback((newWidth: string) => {
            setWidth(newWidth)
            // Save width to cookie
            document.cookie = `${SIDEBAR_WIDTH_COOKIE_NAME}=${newWidth}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
        }, [])

        // Helper to toggle the sidebar.
        const toggleSidebar = React.useCallback(() => {
            return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open)
        }, [
            isMobile,
            setOpen
            //* remove setOpenMobile from dependencies because setOpenMobile are state setters created by useState
            // setOpenMobile
        ])

        // Adds a keyboard shortcut to toggle the sidebar.
        React.useEffect(() => {
            const handleKeyDown = (event: KeyboardEvent) => {
                if (!matchesSidebarToggleShortcut(event)) return
                event.preventDefault()
                toggleSidebar()
            }

            window.addEventListener("keydown", handleKeyDown)
            return () => window.removeEventListener("keydown", handleKeyDown)
        }, [toggleSidebar])

        // We add a state so that we can do data-state="expanded" or "collapsed".
        // This makes it easier to style the sidebar with Tailwind classes.
        const state = open ? "expanded" : "collapsed"

        const contextValue = React.useMemo<SidebarContext>(
            () => ({
                state,
                open,
                setOpen,
                isMobile,
                openMobile,
                setOpenMobile,
                closeMobileThen,
                completeMobileClose,
                toggleSidebar,
                //* new context for sidebar resizing
                width,
                setWidth: setWidthWithPersistence,
                //* new context for tracking is dragging rail
                isDraggingRail,
                setIsDraggingRail
            }),
            [
                state,
                open,
                setOpen,
                isMobile,
                openMobile,
                closeMobileThen,
                completeMobileClose,
                //* remove setOpenMobile from dependencies because setOpenMobile are state setters created by useState
                // setOpenMobile,
                toggleSidebar,
                //* add width to dependencies
                width,
                //* add isDraggingRail to dependencies
                isDraggingRail,
                setWidthWithPersistence
            ]
        )
        const actionsContextValue = React.useMemo(
            () => ({ isMobile, setOpenMobile, closeMobileThen }),
            [closeMobileThen, isMobile]
        )

        return (
            <SidebarContext.Provider value={contextValue}>
                <SidebarActionsContext.Provider value={actionsContextValue}>
                    <TooltipProvider delayDuration={0}>
                        <div
                            style={
                                {
                                    // * update '--sidebar-width' to use the new width state
                                    // Mirror the composer's container-aware sizing: let CSS enforce
                                    // the content-safe bounds, including for older saved widths.
                                    "--sidebar-width": `clamp(${MIN_SIDEBAR_WIDTH}, ${width}, ${MAX_SIDEBAR_WIDTH})`,
                                    "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
                                    ...style
                                } as React.CSSProperties
                            }
                            className={cn(
                                "group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar",
                                className
                            )}
                            ref={ref}
                            {...props}
                        >
                            {children}
                        </div>
                    </TooltipProvider>
                </SidebarActionsContext.Provider>
            </SidebarContext.Provider>
        )
    }
)
SidebarProvider.displayName = "SidebarProvider"

const MOBILE_OPEN_MS = 500
const MOBILE_CLOSE_MS = 100
const MOBILE_SCRIM_MS = 150
const MOBILE_SLIDE_EASING = "cubic-bezier(0.4, 0, 0.2, 1)"

// The sidebar on phones. Its content mounts once and stays mounted, so opening only slides a
// finished panel in and the thread list and image panel keep their state. That rules out Sheet:
// a Radix dialog unmounts when closed, and force-mounting a modal one hides the rest of the app
// from assistive tech for as long as it is mounted.
function MobileSidebarPanel({
    side,
    warm,
    children
}: {
    side: "left" | "right"
    warm: boolean
    children: React.ReactNode
}) {
    const { openMobile: open, setOpenMobile, completeMobileClose } = useSidebar()
    const panelRef = React.useRef<HTMLDivElement>(null)
    const [hasMountedContent, setHasMountedContent] = React.useState(false)
    if ((open || warm) && !hasMountedContent) setHasMountedContent(true)
    // Skip layout, style, and ResizeObserver work inside the mounted offscreen
    // drawer once its close slide finishes, so mobile keyboard resizes don't
    // re-layout the entire thread list and image panel on every step.
    const [isCloseSettled, setIsCloseSettled] = React.useState(!open)
    if (open && isCloseSettled) setIsCloseSettled(false)

    React.useEffect(() => {
        if (open || isCloseSettled) return
        const timeoutId = window.setTimeout(() => setIsCloseSettled(true), MOBILE_CLOSE_MS + 50)
        return () => window.clearTimeout(timeoutId)
    }, [open, isCloseSettled])

    useOverlayBackDismiss({
        open,
        enabled: true,
        onClose: () => setOpenMobile(false)
    })

    React.useEffect(() => {
        if (!open) return

        const handleKeyDown = (event: KeyboardEvent) => {
            // A menu or dialog opened from the sidebar takes its own Escape first.
            if (event.key !== "Escape" || event.defaultPrevented) return
            event.preventDefault()
            setOpenMobile(false)
        }
        // Keeps Tab out of the covered page. Dialogs and menus portal outside it, so they
        // can still take focus.
        const handleFocusIn = (event: FocusEvent) => {
            if (event.target instanceof Element && event.target.closest('[data-sidebar="inset"]')) {
                panelRef.current?.focus({ preventScroll: true })
            }
        }

        document.addEventListener("keydown", handleKeyDown)
        document.addEventListener("focusin", handleFocusIn)
        return () => {
            document.removeEventListener("keydown", handleKeyDown)
            document.removeEventListener("focusin", handleFocusIn)
        }
    }, [open, setOpenMobile])

    const visibility = open ? "visible" : "hidden"
    const contentVisibility = !open && isCloseSettled ? "hidden" : "visible"
    const slideMs = open ? MOBILE_OPEN_MS : MOBILE_CLOSE_MS
    const closedTranslate = side === "left" ? "-100%" : "100%"

    return createPortal(
        <>
            <div
                aria-hidden="true"
                className="glass-scrim fixed inset-0 z-50 touch-none"
                // Inline, like the panel below: both are always mounted, so a stylesheet that
                // lags behind this component would leave them covering the whole app.
                style={{
                    opacity: open ? 1 : 0,
                    visibility,
                    transition: `opacity ${MOBILE_SCRIM_MS}ms, visibility ${MOBILE_SCRIM_MS}ms`
                }}
                onClick={() => setOpenMobile(false)}
            />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label="Sidebar"
                tabIndex={-1}
                // Hidden isn't enough while closed: content inside can set itself visible.
                inert={!open}
                data-sidebar="sidebar"
                data-mobile="true"
                data-state={open ? "open" : "closed"}
                className={cn(
                    "fixed inset-y-0 z-60 flex h-full flex-col bg-sidebar font-sans text-sidebar-foreground shadow-lg outline-hidden",
                    side === "left" ? "left-0 border-r" : "right-0 border-l"
                )}
                style={{
                    width: SIDEBAR_WIDTH_MOBILE,
                    translate: open ? "0" : closedTranslate,
                    visibility,
                    contentVisibility,
                    transition: `translate ${slideMs}ms ${MOBILE_SLIDE_EASING}, visibility ${slideMs}ms`
                }}
                onTransitionEnd={(event) => {
                    if (
                        !open &&
                        event.target === event.currentTarget &&
                        event.propertyName === "translate"
                    ) {
                        setIsCloseSettled(true)
                        completeMobileClose()
                    }
                }}
            >
                {hasMountedContent ? children : null}
            </div>
        </>,
        document.body
    )
}

const Sidebar = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<"div"> & {
        side?: "left" | "right"
        variant?: "sidebar" | "floating" | "inset"
        collapsible?: "offcanvas" | "icon" | "none"
        /** Mount the mobile panel ahead of its first open. */
        warmMobile?: boolean
    }
>(
    (
        {
            side = "left",
            variant = "sidebar",
            collapsible = "offcanvas",
            warmMobile = false,
            className,
            children,
            ...props
        },
        ref
    ) => {
        const {
            isMobile,
            state,
            //* new property for tracking is dragging rail
            isDraggingRail
        } = useSidebar()

        if (collapsible === "none") {
            return (
                <div
                    className={cn(
                        "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
                        className
                    )}
                    ref={ref}
                    {...props}
                >
                    {children}
                </div>
            )
        }

        if (isMobile) {
            return (
                <MobileSidebarPanel side={side} warm={warmMobile}>
                    {children}
                </MobileSidebarPanel>
            )
        }

        return (
            <div
                ref={ref}
                className="group peer hidden text-sidebar-foreground md:block"
                data-state={state}
                data-collapsible={state === "collapsed" ? collapsible : ""}
                data-variant={variant}
                data-side={side}
                //* add data-dragging attribute
                data-dragging={isDraggingRail}
            >
                {/* This is what handles the sidebar gap on desktop */}
                <div
                    className={cn(
                        "relative h-svh w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear motion-reduce:transition-none",
                        "group-data-[collapsible=offcanvas]:w-0",
                        "group-data-[side=right]:rotate-180",
                        variant === "floating" || variant === "inset"
                            ? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
                            : "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
                        //* set duration to 0 for all elements when dragging
                        "group-data-[dragging=true]_*:!duration-0 group-data-[dragging=true]:duration-0!"
                    )}
                />
                <div
                    className={cn(
                        "fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[translate,width] duration-200 ease-linear motion-reduce:transition-none md:flex",
                        side === "left"
                            ? "left-0 group-data-[collapsible=offcanvas]:-translate-x-full"
                            : "right-0 group-data-[collapsible=offcanvas]:translate-x-full",
                        // Adjust the padding for floating and inset variants.
                        variant === "floating" || variant === "inset"
                            ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
                            : "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
                        //* set duration to 0 for all elements when dragging
                        "group-data-[dragging=true]_*:!duration-0 group-data-[dragging=true]:duration-0!",
                        className
                    )}
                    {...props}
                >
                    <div
                        data-sidebar="sidebar"
                        className="flex h-full w-full flex-col bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:border group-data-[variant=floating]:border-sidebar-border group-data-[variant=floating]:shadow-sm"
                    >
                        {children}
                    </div>
                </div>
            </div>
        )
    }
)
Sidebar.displayName = "Sidebar"

const SidebarTrigger = React.forwardRef<
    React.ElementRef<typeof Button>,
    React.ComponentProps<typeof Button>
>(({ className, onClick, ...props }, ref) => {
    const { toggleSidebar } = useSidebar()

    return (
        <Button
            ref={ref}
            data-sidebar="trigger"
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", className)}
            onClick={(event) => {
                onClick?.(event)
                toggleSidebar()
            }}
            {...props}
        >
            <PanelLeft />
            <span className="sr-only">Toggle Sidebar</span>
        </Button>
    )
})
SidebarTrigger.displayName = "SidebarTrigger"

const SidebarRail = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<"button"> & {
        //* new prop for enabling drag
        enableDrag?: boolean
    }
>(({ className, enableDrag = true, ...props }, ref) => {
    const { toggleSidebar, setWidth, state, width, setIsDraggingRail } = useSidebar()

    const { dragRef, handleMouseDown } = useSidebarResize({
        direction: "right",
        enableDrag,
        onResize: setWidth,
        onToggle: toggleSidebar,
        currentWidth: width,
        isCollapsed: state === "collapsed",
        minResizeWidth: MIN_SIDEBAR_WIDTH,
        maxResizeWidth: MAX_SIDEBAR_WIDTH,
        setIsDraggingRail,
        widthCookieName: SIDEBAR_WIDTH_COOKIE_NAME,
        widthCookieMaxAge: SIDEBAR_COOKIE_MAX_AGE
    })

    //* Merge external ref with our dragRef
    const combinedRef = React.useMemo(() => mergeButtonRefs([ref, dragRef]), [ref, dragRef])

    return (
        <button
            //* updated ref to use combinedRef
            ref={combinedRef}
            data-sidebar="rail"
            aria-label="Toggle Sidebar"
            tabIndex={-1}
            // onClick={toggleSidebar}
            //* replace onClick with onMouseDown
            onMouseDown={handleMouseDown}
            title="Toggle Sidebar"
            className={cn(
                "absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] group-data-[side=left]:-right-4 group-data-[side=right]:left-0 sm:flex",
                "in-data-[side=left]:cursor-ew-resize in-data-[side=right]:cursor-ew-resize",
                "[[data-side=left][data-state=collapsed]_&]:cursor-ew-resize [[data-side=right][data-state=collapsed]_&]:cursor-ew-resize",
                "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full",
                "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
                "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
                className
            )}
            {...props}
        />
    )
})
SidebarRail.displayName = "SidebarRail"

const SidebarInset = React.forwardRef<HTMLDivElement, React.ComponentProps<"main">>(
    ({ className, ...props }, ref) => {
        const { isMobile, openMobile } = useSidebar()

        return (
            <main
                ref={ref}
                data-sidebar="inset"
                aria-hidden={(isMobile && openMobile) || undefined}
                className={cn(
                    "relative flex min-h-svh flex-1 flex-col bg-background",
                    "peer-data-[variant=inset]:min-h-[calc(100svh-(--spacing(4)))] md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2 md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:overflow-hidden md:peer-data-[variant=inset]:rounded-[var(--radius-xl)] md:peer-data-[variant=inset]:shadow-sm",
                    className
                )}
                {...props}
            />
        )
    }
)
SidebarInset.displayName = "SidebarInset"

const SidebarInput = React.forwardRef<
    React.ElementRef<typeof Input>,
    React.ComponentProps<typeof Input>
>(({ className, ...props }, ref) => {
    return (
        <Input
            ref={ref}
            data-sidebar="input"
            className={cn(
                "h-8 w-full bg-background shadow-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                className
            )}
            {...props}
        />
    )
})
SidebarInput.displayName = "SidebarInput"

const SidebarHeader = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => {
        return (
            <div
                ref={ref}
                data-sidebar="header"
                className={cn("flex flex-col gap-2 p-2", className)}
                {...props}
            />
        )
    }
)
SidebarHeader.displayName = "SidebarHeader"

const SidebarFooter = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => {
        return (
            <div
                ref={ref}
                data-sidebar="footer"
                className={cn("flex flex-col gap-2 p-2", className)}
                {...props}
            />
        )
    }
)
SidebarFooter.displayName = "SidebarFooter"

const SidebarSeparator = React.forwardRef<
    React.ElementRef<typeof Separator>,
    React.ComponentProps<typeof Separator>
>(({ className, ...props }, ref) => {
    return (
        <Separator
            ref={ref}
            data-sidebar="separator"
            className={cn("mx-2 w-auto bg-sidebar-border", className)}
            {...props}
        />
    )
})
SidebarSeparator.displayName = "SidebarSeparator"

const SidebarContent = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => {
        return (
            <div
                ref={ref}
                data-sidebar="content"
                className={cn(
                    "flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden",
                    className
                )}
                {...props}
            />
        )
    }
)
SidebarContent.displayName = "SidebarContent"

const SidebarGroup = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => {
        return (
            <div
                ref={ref}
                data-sidebar="group"
                className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
                {...props}
            />
        )
    }
)
SidebarGroup.displayName = "SidebarGroup"

const SidebarGroupLabel = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<"div"> & { asChild?: boolean }
>(({ className, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "div"

    return (
        <Comp
            ref={ref}
            data-sidebar="group-label"
            className={cn(
                "flex h-8 shrink-0 items-center rounded-md px-2 font-medium text-sidebar-foreground/70 text-xs outline-hidden ring-sidebar-ring transition-[margin,opa] duration-200 ease-linear focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
                "group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0",
                className
            )}
            {...props}
        />
    )
})
SidebarGroupLabel.displayName = "SidebarGroupLabel"

const SidebarGroupAction = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<"button"> & { asChild?: boolean }
>(({ className, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"

    return (
        <Comp
            ref={ref}
            data-sidebar="group-action"
            className={cn(
                "absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-hidden ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
                // Increases the hit area of the button on mobile.
                "after:absolute after:-inset-2 md:after:hidden",
                "group-data-[collapsible=icon]:hidden",
                className
            )}
            {...props}
        />
    )
})
SidebarGroupAction.displayName = "SidebarGroupAction"

const SidebarGroupContent = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => (
        <div
            ref={ref}
            data-sidebar="group-content"
            className={cn("w-full text-sm", className)}
            {...props}
        />
    )
)
SidebarGroupContent.displayName = "SidebarGroupContent"

const SidebarMenu = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>(
    ({ className, ...props }, ref) => (
        <ul
            ref={ref}
            data-sidebar="menu"
            className={cn("flex w-full min-w-0 flex-col gap-1", className)}
            {...props}
        />
    )
)
SidebarMenu.displayName = "SidebarMenu"

const SidebarMenuItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>(
    ({ className, ...props }, ref) => (
        <li
            ref={ref}
            data-sidebar="menu-item"
            className={cn("group/menu-item relative", className)}
            {...props}
        />
    )
)
SidebarMenuItem.displayName = "SidebarMenuItem"

const sidebarMenuButtonVariants = cva(
    "peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 group-has-data-[sidebar=menu-action]/menu-item:pr-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[state=open]:hover:bg-sidebar-accent data-[state=open]:hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0",
    {
        variants: {
            variant: {
                default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                outline:
                    "bg-background shadow-[0_0_0_1px_hsl(var(--sidebar-border))] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_hsl(var(--sidebar-accent))]"
            },
            size: {
                default: "h-8 text-sm",
                sm: "h-7 text-xs",
                lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!"
            }
        },
        defaultVariants: {
            variant: "default",
            size: "default"
        }
    }
)

const SidebarMenuButton = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<"button"> & {
        asChild?: boolean
        isActive?: boolean
        tooltip?: string | React.ComponentProps<typeof TooltipContent>
    } & VariantProps<typeof sidebarMenuButtonVariants>
>(
    (
        {
            asChild = false,
            isActive = false,
            variant = "default",
            size = "default",
            tooltip,
            className,
            ...props
        },
        ref
    ) => {
        const Comp = asChild ? Slot : "button"
        const button = (
            <Comp
                ref={ref}
                data-sidebar="menu-button"
                data-size={size}
                data-active={isActive}
                className={cn(sidebarMenuButtonVariants({ variant, size }), className)}
                {...props}
            />
        )

        if (!tooltip) {
            return button
        }

        if (typeof tooltip === "string") {
            tooltip = {
                children: tooltip
            }
        }

        return <SidebarMenuButtonTooltip button={button} tooltip={tooltip} />
    }
)
SidebarMenuButton.displayName = "SidebarMenuButton"

function SidebarMenuButtonTooltip({
    button,
    tooltip
}: {
    button: React.ReactElement
    tooltip: React.ComponentProps<typeof TooltipContent>
}) {
    const { isMobile, state } = useSidebar()

    return (
        <Tooltip>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent
                side="right"
                align="center"
                hidden={state !== "collapsed" || isMobile}
                {...tooltip}
            />
        </Tooltip>
    )
}

const SidebarMenuAction = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<"button"> & {
        asChild?: boolean
        showOnHover?: boolean
    }
>(({ className, asChild = false, showOnHover = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"

    return (
        <Comp
            ref={ref}
            data-sidebar="menu-action"
            className={cn(
                "absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-hidden ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 peer-hover/menu-button:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0",
                // Increases the hit area of the button on mobile.
                "after:absolute after:-inset-2 md:after:hidden",
                "peer-data-[size=sm]/menu-button:top-1",
                "peer-data-[size=default]/menu-button:top-1.5",
                "peer-data-[size=lg]/menu-button:top-2.5",
                "group-data-[collapsible=icon]:hidden",
                showOnHover &&
                    "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-[state=open]:opacity-100 peer-data-[active=true]/menu-button:text-sidebar-accent-foreground md:opacity-0",
                className
            )}
            {...props}
        />
    )
})
SidebarMenuAction.displayName = "SidebarMenuAction"

const SidebarMenuBadge = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
    ({ className, ...props }, ref) => (
        <div
            ref={ref}
            data-sidebar="menu-badge"
            className={cn(
                "pointer-events-none absolute right-1 flex h-5 min-w-5 select-none items-center justify-center rounded-md px-1 font-medium text-sidebar-foreground text-xs tabular-nums",
                "peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[active=true]/menu-button:text-sidebar-accent-foreground",
                "peer-data-[size=sm]/menu-button:top-1",
                "peer-data-[size=default]/menu-button:top-1.5",
                "peer-data-[size=lg]/menu-button:top-2.5",
                "group-data-[collapsible=icon]:hidden",
                className
            )}
            {...props}
        />
    )
)
SidebarMenuBadge.displayName = "SidebarMenuBadge"

const SidebarMenuSkeleton = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<"div"> & {
        showIcon?: boolean
    }
>(({ className, showIcon = false, ...props }, ref) => {
    // Random width between 50 to 90%.
    const width = React.useMemo(() => {
        return `${Math.floor(Math.random() * 40) + 50}%`
    }, [])

    return (
        <div
            ref={ref}
            data-sidebar="menu-skeleton"
            className={cn("flex h-8 items-center gap-2 rounded-md px-2", className)}
            {...props}
        >
            {showIcon && (
                <Skeleton className="size-4 rounded-md" data-sidebar="menu-skeleton-icon" />
            )}
            <Skeleton
                className="h-4 max-w-(--skeleton-width) flex-1"
                data-sidebar="menu-skeleton-text"
                style={
                    {
                        "--skeleton-width": width
                    } as React.CSSProperties
                }
            />
        </div>
    )
})
SidebarMenuSkeleton.displayName = "SidebarMenuSkeleton"

const SidebarMenuSub = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>(
    ({ className, ...props }, ref) => (
        <ul
            ref={ref}
            data-sidebar="menu-sub"
            className={cn(
                "mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-sidebar-border border-l px-2.5 py-0.5",
                "group-data-[collapsible=icon]:hidden",
                className
            )}
            {...props}
        />
    )
)
SidebarMenuSub.displayName = "SidebarMenuSub"

const SidebarMenuSubItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>(
    ({ ...props }, ref) => <li ref={ref} {...props} />
)
SidebarMenuSubItem.displayName = "SidebarMenuSubItem"

const SidebarMenuSubButton = React.forwardRef<
    HTMLAnchorElement,
    React.ComponentProps<"a"> & {
        asChild?: boolean
        size?: "sm" | "md"
        isActive?: boolean
    }
>(({ asChild = false, size = "md", isActive, className, ...props }, ref) => {
    const Comp = asChild ? Slot : "a"

    return (
        <Comp
            ref={ref}
            data-sidebar="menu-sub-button"
            data-size={size}
            data-active={isActive}
            className={cn(
                "flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sidebar-foreground outline-hidden ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground",
                "data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground",
                size === "sm" && "text-xs",
                size === "md" && "text-sm",
                "group-data-[collapsible=icon]:hidden",
                className
            )}
            {...props}
        />
    )
})
SidebarMenuSubButton.displayName = "SidebarMenuSubButton"

export {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInput,
    SidebarInset,
    SidebarMenu,
    SidebarMenuAction,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSkeleton,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarProvider,
    SidebarRail,
    SidebarSeparator,
    SidebarTrigger,
    useSidebar,
    useSidebarActions
}
