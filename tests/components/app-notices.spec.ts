// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { getFunctionName, type FunctionReference } from "convex/server"
import { afterEach, expect, it, vi } from "vitest"
import { UsageResetGrantForm } from "@/components/moderation/usage-reset-controls"
import { AppNoticeProvider } from "@/components/notices/app-notice-provider"

const responses = new Map<string, unknown>()
const save = vi.fn()
vi.mock("convex/react", () => ({
    useQuery: (ref: FunctionReference<"query">) => responses.get(getFunctionName(ref)),
    useMutation: () => save
}))
vi.mock("@/hooks/auth-hooks", () => ({
    useSession: () => ({ data: { session: { id: "session" }, user: { id: "customer" } } })
}))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tanstack/react-router")>()),
    useNavigate: () => vi.fn()
}))
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }))
afterEach(() => {
    cleanup()
    responses.clear()
})

it("waits for moderation, requires explicit acknowledgement and retries before advancing to banked resets", async () => {
    responses.set("usage_resets:getMyUsageResetNotice", {
        id: "reset",
        createdAt: 123,
        window: "monthly",
        includesFiveHour: false
    })
    responses.set("usage_resets:getMyBankedResetNotices", [
        { id: "ticket", window: "five_hour", includesFiveHour: false, expiresAt: null }
    ])
    const view = render(createElement(AppNoticeProvider, { paused: false }))
    expect(screen.queryByRole("dialog")).toBeNull()
    responses.set("moderation:getMyModerationNotices", {
        standing: { activeStrikes: 0, strikeLimit: 3 },
        cases: [{ id: "case", action: "warning", violation: "Policy violation", expiresAt: null }]
    })
    view.rerender(createElement(AppNoticeProvider, { paused: false }))
    fireEvent.click(screen.getByRole("button", { name: "I Understand" }))
    const confirm = await screen.findByRole("button", { name: "Got It" })
    fireEvent.keyDown(document, { key: "Escape" })
    expect(save).toHaveBeenCalledTimes(1)
    save.mockRejectedValueOnce(new Error("Offline"))
    fireEvent.click(confirm)
    await screen.findByRole("alert")
    expect(screen.queryByRole("button", { name: "View Resets" })).toBeNull()
    fireEvent.click(confirm)
    await screen.findByRole("button", { name: "View Resets" })
    fireEvent.click(screen.getByRole("button", { name: "Got It" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

it("opens the ticket list only after View Resets saves the displayed grants", async () => {
    responses.set("moderation:getMyModerationNotices", null)
    responses.set("usage_resets:getMyUsageResetNotice", null)
    responses.set("usage_resets:getMyBankedResetNotices", [
        { id: "expired", window: "monthly", includesFiveHour: false, expiresAt: Date.now() - 1 },
        { id: "active", window: "monthly", includesFiveHour: true, expiresAt: null }
    ])
    const view = render(createElement(AppNoticeProvider, { paused: true }))
    expect(screen.queryByRole("dialog")).toBeNull()
    view.rerender(createElement(AppNoticeProvider, { paused: false }))
    fireEvent.click(screen.getByRole("button", { name: "View Resets" }))
    await screen.findByRole("dialog", { name: "Banked Resets" })
    expect(save).toHaveBeenCalledWith({ grantIds: ["active"] })
    fireEvent.keyDown(document, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

it("only acknowledges tickets with the artwork and message shown", async () => {
    responses.set("moderation:getMyModerationNotices", null)
    responses.set("usage_resets:getMyUsageResetNotice", null)
    const ticket = {
        window: "monthly",
        includesFiveHour: true,
        expiresAt: null,
        artwork: "no-files",
        message: "Thanks for your patience."
    }
    responses.set("usage_resets:getMyBankedResetNotices", [
        { ...ticket, id: "a" },
        { ...ticket, id: "b", artwork: "no-images" },
        { ...ticket, id: "c", message: "Happy New Year!" },
        { ...ticket, id: "d" },
        { ...ticket, id: "e", heading: "A little extra" }
    ])
    render(createElement(AppNoticeProvider, { paused: false }))
    expect(screen.getByRole("dialog").querySelector("img")?.getAttribute("src")).toBe(
        "/artwork/no-files.webp"
    )
    fireEvent.click(screen.getByRole("button", { name: "Got It" }))
    expect(save).toHaveBeenCalledWith({ grantIds: ["a", "d"] })
    await waitFor(() =>
        expect(screen.getByRole("dialog").querySelector("img")?.getAttribute("src")).toBe(
            "/artwork/no-images.webp"
        )
    )
    fireEvent.click(screen.getByRole("button", { name: "Got It" }))
    await screen.findByText("Happy New Year!")
    fireEvent.click(screen.getByRole("button", { name: "Got It" }))
    await screen.findByRole("dialog", { name: "A little extra" })
})

it("previews the chosen artwork and public copy without granting the reset or showing the private note", () => {
    render(createElement(UsageResetGrantForm, { target: { kind: "user", authUserId: "customer" } }))
    fireEvent.click(screen.getByRole("button", { name: "Change Artwork" }))
    fireEvent.click(screen.getByRole("button", { name: "Golden Ticket" }))
    const heading = screen.getByRole("textbox", { name: "Notice Heading" })
    fireEvent.change(heading, { target: { value: "A gift for you" } })
    fireEvent.change(screen.getByLabelText(/Message to User/), {
        target: { value: "Thanks for helping!" }
    })
    fireEvent.change(screen.getByLabelText(/Private Note/), { target: { value: "Internal only" } })
    fireEvent.click(screen.getByRole("button", { name: "Preview Notice" }))
    const dialog = screen.getByRole("dialog", { name: "A gift for you" })
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe("/artwork/usage-reset.webp")
    expect(dialog.textContent).toContain("Thanks for helping!")
    expect(dialog.textContent).not.toContain("Internal only")
    fireEvent.click(screen.getByRole("button", { name: "Close Preview" }))
    fireEvent.change(heading, { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Preview Notice" }))
    expect(screen.getByRole("dialog", { name: "Your usage has been reset" })).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
})
