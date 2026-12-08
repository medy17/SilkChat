// @vitest-environment jsdom

import {
    CatchBoundary,
    RouterProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from "@tanstack/react-router"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let pageError: Error | null = null

function Page() {
    if (pageError) throw pageError
    return "Page content"
}

const renderCrashedPage = async () => {
    // A reload under way is remembered until the page is gone, so each test loads a fresh page.
    vi.resetModules()
    const { RecoveryPage } = await import("@/components/recovery-page")
    const router = createRouter({
        routeTree: createRootRoute({
            component: () =>
                createElement(CatchBoundary, {
                    getResetKey: () => "app",
                    errorComponent: RecoveryPage,
                    children: createElement(Page)
                })
        }),
        history: createMemoryHistory({ initialEntries: ["/"] })
    })
    render(createElement(RouterProvider, { router }))
}

const serveBuild = (buildId: string) =>
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ buildId }))
    )

describe("RecoveryPage", () => {
    beforeEach(() => {
        pageError = new Error("boom")
        window.__SILK_BUILD_ID__ = "build-1"
        vi.spyOn(console, "error").mockImplementation(() => {})
        vi.spyOn(console, "warn").mockImplementation(() => {})
        vi.stubGlobal("scrollTo", vi.fn())
    })

    afterEach(() => {
        cleanup()
        window.__SILK_BUILD_ID__ = undefined
        window.sessionStorage.clear()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it("only offers a refresh when a newer build is live", async () => {
        serveBuild("build-2")
        await renderCrashedPage()

        expect(await screen.findByRole("button", { name: "Refresh" })).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    })

    it("recovers through Try again when the build is current", async () => {
        serveBuild("build-1")
        await renderCrashedPage()

        const retry = await screen.findByRole("button", { name: "Try again" })
        pageError = null
        fireEvent.click(retry)
        expect(await screen.findByText("Page content")).toBeTruthy()
    })

    it("treats a failed build check as a crash", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
        await renderCrashedPage()

        expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy()
    })

    it("reloads for a missing asset, and explains itself only if that didn't help", async () => {
        pageError = new TypeError("Failed to fetch dynamically imported module")
        serveBuild("build-1")
        await renderCrashedPage()

        await waitFor(() => expect(window.sessionStorage.length).toBe(1))
        expect(fetch).not.toHaveBeenCalled()
        expect(screen.queryByRole("button")).toBeNull()

        cleanup()
        await renderCrashedPage()
        expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy()
    })
})
