// @vitest-environment jsdom
import { useMediaQuery } from "@/hooks/use-media-query"
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

function createMockMatchMedia(initialMatches: boolean) {
    let matches = initialMatches
    const listeners = new Set<() => void>()

    const mediaQueryList = {
        get matches() {
            return matches
        },
        media: "",
        onchange: null,
        addListener: vi.fn((listener: () => void) => {
            listeners.add(listener)
        }),
        removeListener: vi.fn((listener: () => void) => {
            listeners.delete(listener)
        }),
        addEventListener: vi.fn((_event: string, listener: () => void) => {
            listeners.add(listener)
        }),
        removeEventListener: vi.fn((_event: string, listener: () => void) => {
            listeners.delete(listener)
        }),
        dispatchEvent: vi.fn(() => true)
    }

    const matchMedia = vi.fn(() => mediaQueryList)
    vi.stubGlobal("matchMedia", matchMedia)

    return {
        matchMedia,
        mediaQueryList,
        setMatches(next: boolean) {
            matches = next
            for (const listener of listeners) {
                listener()
            }
        }
    }
}

describe("useMediaQuery", () => {
    it("skips subscribing while disabled and syncs immediately when enabled", () => {
        const mock = createMockMatchMedia(true)

        const { result, rerender } = renderHook(
            ({ enabled }) =>
                useMediaQuery("(min-height: 820px)", { enabled, initializeWithValue: false }),
            { initialProps: { enabled: false } }
        )

        expect(result.current).toBe(false)
        expect(mock.matchMedia).not.toHaveBeenCalled()

        rerender({ enabled: true })
        expect(result.current).toBe(true)
        expect(mock.matchMedia).toHaveBeenCalledWith("(min-height: 820px)")

        act(() => {
            mock.setMatches(false)
        })
        expect(result.current).toBe(false)
    })
})
