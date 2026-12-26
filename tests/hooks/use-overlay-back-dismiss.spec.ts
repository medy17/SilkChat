// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { afterOverlayBack, useOverlayBackDismiss } from "@/hooks/use-overlay-back-dismiss"

const nextPop = () =>
    new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true })
    )

const renderOverlay = (onClose = vi.fn()) =>
    renderHook(({ open }) => useOverlayBackDismiss({ open, onClose, enabled: true }), {
        initialProps: { open: true }
    })

describe("afterOverlayBack", () => {
    afterEach(() => {
        vi.useRealTimers()
        window.history.replaceState(null, "", "/")
    })

    it("navigates only after a closing overlay has gone back over its entry", async () => {
        const overlay = renderOverlay()
        const navigate = vi.fn(() => window.history.pushState(null, "", "/destination"))

        const popped = nextPop()
        act(() => {
            afterOverlayBack(navigate)
            overlay.rerender({ open: false })
        })
        expect(navigate).not.toHaveBeenCalled()

        await popped
        await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce())
        expect(window.location.pathname).toBe("/destination")
    })

    it("navigates right away when no overlay added an entry", () => {
        const navigate = vi.fn()
        afterOverlayBack(navigate)
        expect(navigate).toHaveBeenCalledOnce()
    })

    it("still navigates, once, when the overlay on top stays open", () => {
        vi.useFakeTimers()
        renderOverlay()
        const navigate = vi.fn()

        afterOverlayBack(navigate)
        expect(navigate).not.toHaveBeenCalled()
        vi.runAllTimers()
        window.dispatchEvent(new PopStateEvent("popstate"))
        expect(navigate).toHaveBeenCalledOnce()
    })
})
