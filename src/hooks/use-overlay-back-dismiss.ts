import { useRouter } from "@tanstack/react-router"
import * as React from "react"

const OVERLAY_HISTORY_KEY = "__silkchatOverlayBackDismiss"

const getHistoryState = () => {
    const state = window.history.state
    if (state && typeof state === "object") {
        return state as Record<string, unknown>
    }

    return {}
}

const createOverlayEntryId = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID()
    }

    return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * Navigates once a closing drawer, sheet or mobile sidebar has given back its history entry.
 *
 * On phones each of those adds an entry so Back closes it, and closing it any other way goes back
 * over that entry. A navigation made at the same moment is undone by it. So close the overlay,
 * then navigate in here:
 *
 *     setOpen(false)
 *     afterOverlayBack(() => navigate({ to: "/settings/billing" }))
 *
 * With no such entry on top, as on desktop, it navigates right away.
 */
export const afterOverlayBack = (navigate: () => void) => {
    if (!(OVERLAY_HISTORY_KEY in getHistoryState())) {
        navigate()
        return
    }

    const run = () => {
        window.removeEventListener("popstate", run)
        window.clearTimeout(fallbackId)
        navigate()
    }
    window.addEventListener("popstate", run)
    // The overlay on top may be another one that stays open, and then nothing pops.
    const fallbackId = window.setTimeout(run, 150)
}

export const useOverlayBackDismiss = ({
    open,
    onClose,
    enabled
}: {
    open: boolean
    onClose: () => void
    enabled: boolean
}) => {
    // Undefined, despite its type, in a test that renders a drawer without the app.
    const router = useRouter({ warn: false })
    const entryIdRef = React.useRef<string | null>(null)
    const suppressNextPopCloseRef = React.useRef(false)
    const onCloseRef = React.useRef(onClose)

    React.useEffect(() => {
        onCloseRef.current = onClose
    }, [onClose])

    React.useEffect(() => {
        if (!enabled) {
            return
        }

        const handlePopState = (event: PopStateEvent) => {
            // Spent on the pop it was set for, even though closing already cleared the entry.
            // Left set, it would swallow the next Back press and leave the overlay open.
            const isOwnPop = suppressNextPopCloseRef.current
            suppressNextPopCloseRef.current = false

            const entryId = entryIdRef.current
            if (!entryId) {
                return
            }

            const nextState = event.state as Record<string, unknown> | null
            // Ignore pops from nested overlays back to this overlay's history marker.
            if (nextState?.[OVERLAY_HISTORY_KEY] === entryId) {
                return
            }

            entryIdRef.current = null
            if (isOwnPop) return

            onCloseRef.current()
        }

        window.addEventListener("popstate", handlePopState)
        return () => {
            window.removeEventListener("popstate", handlePopState)
        }
    }, [enabled])

    React.useEffect(() => {
        if (!enabled) {
            entryIdRef.current = null
            return
        }

        if (open && !entryIdRef.current) {
            const entryId = createOverlayEntryId()
            entryIdRef.current = entryId

            window.history.pushState(
                { ...getHistoryState(), [OVERLAY_HISTORY_KEY]: entryId },
                "",
                window.location.href
            )
            return
        }

        if (!open && entryIdRef.current) {
            const entryId = entryIdRef.current
            entryIdRef.current = null

            if (getHistoryState()[OVERLAY_HISTORY_KEY] !== entryId) return

            // A navigation reaches the router's location at once and the browser's a moment later.
            // When only the browser is still on this overlay's entry, one is on its way, and going
            // back would undo it. Leaving the entry costs an extra Back press later instead.
            // This misses a navigation that a blocker, such as the message editor's, is still
            // checking, so callers can't rely on it.
            const routerState = router?.history.location.state as unknown as
                | Record<string, unknown>
                | undefined
            if (routerState && routerState[OVERLAY_HISTORY_KEY] !== entryId) {
                if (import.meta.env.DEV) {
                    console.error(
                        "An overlay closed while a navigation was starting. Navigate inside afterOverlayBack instead, or Back needs an extra press."
                    )
                }
                return
            }

            suppressNextPopCloseRef.current = true
            window.history.back()
        }
    }, [enabled, open, router])
}
