// @vitest-environment jsdom

import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const { useLocationMock } = vi.hoisted(() => ({ useLocationMock: vi.fn() }))

vi.mock("@tanstack/react-router", () => ({ useLocation: useLocationMock }))

import { useChatLayoutLocation } from "@/hooks/use-layout-location"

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
})
