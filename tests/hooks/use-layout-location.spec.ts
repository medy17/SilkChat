// @vitest-environment jsdom

import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const { useLocationMock } = vi.hoisted(() => ({ useLocationMock: vi.fn() }))

vi.mock("@tanstack/react-router", () => ({ useLocation: useLocationMock }))

import { useChatLayoutLocation, useChatLayoutLocationSelect } from "@/hooks/use-layout-location"

describe("useChatLayoutLocation", () => {
    it("follows the layout's own pages and holds the last one while leaving for another", () => {
        const goTo = (pathname: string) => useLocationMock.mockReturnValue({ pathname })
        goTo("/thread/thread-1")
        const { result, rerender } = renderHook(() => useChatLayoutLocation().pathname)
        expect(result.current).toBe("/thread/thread-1")

        goTo("/library")
        rerender()
        expect(result.current).toBe("/library")

        goTo("/settings/profile")
        rerender()
        expect(result.current).toBe("/library")

        // The navigation was abandoned for another page in the layout.
        goTo("/")
        rerender()
        expect(result.current).toBe("/")
    })

    it("does not trigger an extra render when navigating between owned paths", () => {
        const goTo = (pathname: string) => useLocationMock.mockReturnValue({ pathname })
        goTo("/thread/thread-1")
        let renderCount = 0
        const { result, rerender } = renderHook(() => {
            renderCount += 1
            return useChatLayoutLocation().pathname
        })
        expect(renderCount).toBe(1)
        expect(result.current).toBe("/thread/thread-1")

        goTo("/library")
        rerender()
        expect(renderCount).toBe(2)
        expect(result.current).toBe("/library")
    })
})

describe("useChatLayoutLocationSelect", () => {
    it("selects from owned paths and holds the last selection when leaving the layout", () => {
        const setLocation = (pathname: string) =>
            useLocationMock.mockImplementation(
                (options?: { select?: (loc: { pathname: string }) => unknown }) =>
                    options?.select ? options.select({ pathname }) : { pathname }
            )

        setLocation("/thread/thread-1")
        const { result, rerender } = renderHook(() =>
            useChatLayoutLocationSelect((loc) => loc.pathname.startsWith("/library"))
        )
        expect(result.current).toBe(false)

        setLocation("/library")
        rerender()
        expect(result.current).toBe(true)

        setLocation("/settings/profile")
        rerender()
        expect(result.current).toBe(true)

        setLocation("/")
        rerender()
        expect(result.current).toBe(false)
    })
})
