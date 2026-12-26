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
            const currentState = window.history.state as Record<string, unknown> | null
            entryIdRef.current = null

            if (currentState?.[OVERLAY_HISTORY_KEY] === entryId) {
                suppressNextPopCloseRef.current = true
                window.history.back()
            }
        }
    }, [enabled, open])
}
