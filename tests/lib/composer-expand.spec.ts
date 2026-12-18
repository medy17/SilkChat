// @vitest-environment jsdom

import { getExpandedComposerHeight, publishComposerHeight } from "@/lib/composer-expand"
import { afterEach, describe, expect, it, vi } from "vitest"

const viewport = { viewportHeight: 1000, headerHeight: 64 }

describe("getExpandedComposerHeight", () => {
    it("grows a docked composer up to just below the header, keeping its bottom edge", () => {
        expect(
            getExpandedComposerHeight({ anchor: "bottom", top: 780, bottom: 900, ...viewport })
        ).toBe(820)
    })

    it("grows a top-anchored composer down to just above the viewport bottom", () => {
        expect(
            getExpandedComposerHeight({ anchor: "top", top: 300, bottom: 420, ...viewport })
        ).toBe(684)
    })

    it("fills a centered composer's column with equal gaps", () => {
        expect(
            getExpandedComposerHeight({ anchor: "center", top: 480, bottom: 600, ...viewport })
        ).toBe(904)
    })
})

describe("publishComposerHeight", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        document.body.innerHTML = ""
    })

    it("writes --chat-composer-height to the message padding wrapper instead of the chat column", () => {
        const callbacks: ResizeObserverCallback[] = []
        class MockResizeObserver {
            constructor(callback: ResizeObserverCallback) {
                callbacks.push(callback)
            }
            observe() {}
            disconnect() {}
        }
        vi.stubGlobal("ResizeObserver", MockResizeObserver)

        const column = document.createElement("div")
        column.setAttribute("data-chat-column", "")
        const paddingWrapper = document.createElement("div")
        paddingWrapper.setAttribute("data-chat-messages-padding", "")
        const composer = document.createElement("div")
        column.append(paddingWrapper, composer)
        document.body.append(column)

        const cleanup = publishComposerHeight(composer)
        expect(callbacks).toHaveLength(1)

        callbacks[0](
            [{ borderBoxSize: [{ blockSize: 124 }] } as unknown as ResizeObserverEntry],
            {} as ResizeObserver
        )

        expect(paddingWrapper.style.getPropertyValue("--chat-composer-height")).toBe("124px")
        expect(column.style.getPropertyValue("--chat-composer-height")).toBe("")

        // A hidden pane (content-visibility: hidden) reports 0; keep the last height.
        callbacks[0](
            [{ borderBoxSize: [{ blockSize: 0 }] } as unknown as ResizeObserverEntry],
            {} as ResizeObserver
        )
        expect(paddingWrapper.style.getPropertyValue("--chat-composer-height")).toBe("124px")

        cleanup?.()
        expect(paddingWrapper.style.getPropertyValue("--chat-composer-height")).toBe("")
    })
})
