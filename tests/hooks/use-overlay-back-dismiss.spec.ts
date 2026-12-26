// @vitest-environment jsdom

import {
    RouterContextProvider,
    createBrowserHistory,
    createRootRoute,
    createRoute,
    createRouter
} from "@tanstack/react-router"
import { act, renderHook } from "@testing-library/react"
import { type ReactNode, createElement } from "react"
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

describe("closing an overlay while navigating without afterOverlayBack", () => {
    const setup = () => {
        const rootRoute = createRootRoute()
        const router = createRouter({
            routeTree: rootRoute.addChildren(
                ["/", "/destination"].map((path) =>
                    createRoute({ getParentRoute: () => rootRoute, path })
                )
            ),
            history: createBrowserHistory()
        })
        const overlay = renderHook(
            ({ open }) => useOverlayBackDismiss({ open, onClose: vi.fn(), enabled: true }),
            {
                initialProps: { open: true },
                wrapper: ({ children }: { children: ReactNode }) =>
                    createElement(RouterContextProvider, { router } as never, children)
            }
        )
        return { router, overlay }
    }

    afterEach(() => {
        vi.restoreAllMocks()
        window.history.replaceState(null, "", "/")
    })

    it.each([true, false])("keeps the navigation and reports it (replace: %s)", async (replace) => {
        const report = vi.spyOn(console, "error").mockImplementation(() => {})
        const back = vi.spyOn(window.history, "back").mockImplementation(() => {})
        const { router, overlay } = setup()

        act(() => {
            void router.navigate({ to: "/destination", replace } as never)
            overlay.rerender({ open: false })
        })

        expect(back).not.toHaveBeenCalled()
        await vi.waitFor(() => expect(window.location.pathname).toBe("/destination"))
        expect(report).toHaveBeenCalledWith(expect.stringContaining("afterOverlayBack"))
        router.history.destroy()
    })

    it("still goes back over its entry when nothing is navigating", () => {
        const report = vi.spyOn(console, "error").mockImplementation(() => {})
        const back = vi.spyOn(window.history, "back").mockImplementation(() => {})
        const { router, overlay } = setup()

        overlay.rerender({ open: false })

        expect(back).toHaveBeenCalledOnce()
        expect(report).not.toHaveBeenCalled()
        router.history.destroy()
    })
})
