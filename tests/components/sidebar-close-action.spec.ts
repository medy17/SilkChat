// @vitest-environment jsdom

import { act, createEvent, fireEvent, render, screen } from "@testing-library/react"
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-mobile", () => ({
    useIsMobile: () => true
}))

import { Sidebar, SidebarProvider, useSidebar } from "@/components/ui/sidebar"

function SidebarCloseHarness({ onAction }: { onAction: () => void }) {
    const { closeMobileThen, setOpenMobile } = useSidebar()

    return React.createElement(
        React.Fragment,
        null,
        React.createElement(
            "button",
            { type: "button", onClick: () => setOpenMobile(true) },
            "Open sidebar"
        ),
        React.createElement(
            Sidebar,
            null,
            React.createElement(
                "button",
                { type: "button", onClick: () => closeMobileThen(onAction) },
                "Choose destination"
            )
        )
    )
}

const getPanel = () => document.querySelector<HTMLElement>("[data-mobile=true]")!

// jsdom has no TransitionEvent, so the property name has to be set by hand.
const finishSlide = () => {
    const event = createEvent.transitionEnd(getPanel())
    Object.defineProperty(event, "propertyName", { value: "translate" })
    fireEvent(getPanel(), event)
}

const nextPop = () =>
    new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true })
    )

const renderHarness = (onAction: () => void) =>
    render(
        React.createElement(
            SidebarProvider,
            null,
            React.createElement(SidebarCloseHarness, { onAction })
        )
    )

describe("mobile sidebar close actions", () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it("waits for the closing animation and following paint before running the action", () => {
        const animationFrames: FrameRequestCallback[] = []
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
            animationFrames.push(callback)
            return animationFrames.length
        })
        const onAction = vi.fn()
        renderHarness(onAction)

        fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }))
        fireEvent.click(screen.getByRole("button", { name: "Choose destination" }))

        expect(onAction).not.toHaveBeenCalled()

        expect(getPanel().dataset.state).toBe("closed")
        finishSlide()

        expect(onAction).not.toHaveBeenCalled()
        animationFrames.shift()?.(0)
        expect(onAction).not.toHaveBeenCalled()
        animationFrames.shift()?.(16)
        expect(onAction).toHaveBeenCalledOnce()
    })

    it("keeps the same content mounted across closing and reopening", () => {
        renderHarness(vi.fn())
        const open = screen.getByRole("button", { name: "Open sidebar" })

        fireEvent.click(open)
        const content = screen.getByRole("button", { name: "Choose destination" })
        fireEvent.keyDown(document, { key: "Escape" })
        finishSlide()

        expect(getPanel().hasAttribute("inert")).toBe(true)
        expect(getPanel().style.contentVisibility).toBe("hidden")
        expect(content.isConnected).toBe(true)

        fireEvent.click(open)
        expect(getPanel().hasAttribute("inert")).toBe(false)
        expect(getPanel().style.contentVisibility).toBe("visible")
        expect(screen.getByRole("button", { name: "Choose destination" })).toBe(content)
    })

    it("closes on Back after an earlier close that didn't use Back", async () => {
        renderHarness(vi.fn())
        const open = screen.getByRole("button", { name: "Open sidebar" })

        fireEvent.click(open)
        const ownPop = nextPop()
        fireEvent.keyDown(document, { key: "Escape" })
        await ownPop

        fireEvent.click(open)
        expect(getPanel().dataset.state).toBe("open")
        const backPress = nextPop()
        await act(async () => {
            window.history.back()
            await backPress
        })
        expect(getPanel().dataset.state).toBe("closed")
    })

    it("uses a fallback if the browser does not emit an animation event", () => {
        vi.useFakeTimers()
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
            callback(0)
            return 1
        })
        const onAction = vi.fn()
        renderHarness(onAction)

        fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }))
        fireEvent.click(screen.getByRole("button", { name: "Choose destination" }))

        vi.advanceTimersByTime(399)
        expect(onAction).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        expect(onAction).toHaveBeenCalledOnce()
    })
})
