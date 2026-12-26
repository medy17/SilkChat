// @vitest-environment jsdom

import { act, cleanup, fireEvent, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { serverSettings } = vi.hoisted(() => ({
    serverSettings: { current: undefined as Record<string, unknown> | undefined }
}))

vi.mock("convex-helpers/react/cache", () => ({
    useQuery: (_query: unknown, args: unknown) =>
        args === "skip" ? undefined : serverSettings.current
}))

import { useGreetingSettings } from "@/hooks/use-greeting-settings"
import { usePandaGreeting } from "@/hooks/use-panda-greeting"

const renderGreeting = () => {
    const { result, rerender } = renderHook(
        ({ isEnabled }) => {
            const settings = useGreetingSettings("user-1", "Ahmed Test", false)
            const greeting = usePandaGreeting({ settings, accountCreatedAt: undefined, isEnabled })
            return { settings, greeting }
        },
        { initialProps: { isEnabled: true } }
    )
    return {
        name: () => result.current.settings?.name,
        text: () => result.current.greeting?.text,
        openThread: () => rerender({ isEnabled: false }),
        openNewChat: () => rerender({ isEnabled: true })
    }
}

describe("usePandaGreeting", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        localStorage.clear()
        serverSettings.current = {}
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
    })

    it("goes by the day a new chat opens, not the day the page did", () => {
        vi.setSystemTime(new Date("2029-12-24T23:50"))
        const greeting = renderGreeting()
        expect(greeting.text()).toBe("What's on your list, Ahmed?")

        greeting.openThread()
        vi.setSystemTime(new Date("2029-12-26T00:10"))
        greeting.openNewChat()
        expect(greeting.text()).toBe("There are leftovers, Ahmed.")
    })

    it("catches up when someone comes back in the evening, and only then", () => {
        vi.setSystemTime(new Date("2028-12-12T12:00"))
        const greeting = renderGreeting()
        expect(greeting.text()).toBeUndefined()

        act(() => vi.setSystemTime(new Date("2028-12-12T18:00")))
        expect(greeting.text()).toBeUndefined()
        fireEvent.focus(window)
        expect(greeting.text()).toBe("Happy Hanukkah, Ahmed.")
    })

    it("never shows a commemorative day before knowing they are turned on", () => {
        vi.setSystemTime(new Date("2027-01-27T12:00"))
        serverSettings.current = undefined
        // Written before the setting existed.
        localStorage.setItem(
            "DISK_CACHE:greeting-name",
            JSON.stringify({ userId: "user-1", name: "Ahmed" })
        )
        const beforeSettings = renderGreeting()
        expect(beforeSettings.name()).toBeUndefined()
        expect(beforeSettings.text()).toBeUndefined()
        cleanup()

        serverSettings.current = { showCommemorativeDays: false }
        renderGreeting()
        cleanup()

        // The next visit answers from the cache.
        serverSettings.current = undefined
        const nextVisit = renderGreeting()
        expect(nextVisit.name()).toBe("Ahmed")
        expect(nextVisit.text()).toBeUndefined()
    })
})
