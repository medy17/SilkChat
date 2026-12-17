// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Fragment, Profiler, createElement } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const { list, read, metadata, mobileState } = vi.hoisted(() => ({
    list: vi.fn(),
    read: vi.fn(),
    metadata: vi.fn(),
    mobileState: { value: false }
}))

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mobileState.value }))
vi.mock("convex/react", async (importOriginal) => {
    const { getFunctionName } = await import("convex/server")
    return {
        ...(await importOriginal<typeof import("convex/react")>()),
        useQuery: metadata,
        useAction: (action: Parameters<typeof getFunctionName>[0]) =>
            getFunctionName(action).endsWith("listComputerDirectory") ? list : read
    }
})

import { ArtifactsPanel } from "@/components/artifacts/artifacts-panel"
import { ChatSidebars } from "@/components/artifacts/chat-sidebars"
import { Sidebar, SidebarInset, SidebarRail, SidebarTrigger } from "@/components/ui/sidebar"
import { useArtifactsPanelStore } from "@/lib/artifacts-panel-store"

const open = (value: boolean) => act(() => useArtifactsPanelStore.getState().setOpen(value))

const mount = (allowComputer = true) =>
    render(
        createElement(ChatSidebars, {
            children: createElement(ArtifactsPanel, {
                messages: [],
                threadKey: "chat",
                isActiveRoute: true,
                allowComputer
            })
        })
    )

beforeEach(() => {
    mobileState.value = false
    vi.stubGlobal("innerWidth", 1440)
    metadata.mockReturnValue({ state: "awake" })
    list.mockResolvedValue({
        status: "ready",
        entries: [{ name: "chart.png", path: "chart.png", kind: "file" }],
        truncated: false
    })
    read.mockResolvedValue({
        status: "ready",
        filename: "chart.png",
        mediaType: "image/png",
        encoding: "base64",
        content: "AQID"
    })
})

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    document.cookie = "sidebar:state=; path=/; max-age=0"
    document.cookie = "sidebar:width=; path=/; max-age=0"
    useArtifactsPanelStore.setState(useArtifactsPanelStore.getInitialState())
    localStorage.removeItem("artifacts:width")
    vi.clearAllMocks()
})

const panelWidth = (container: HTMLElement) =>
    container
        .querySelector<HTMLElement>(".chat-layout")
        ?.style.getPropertyValue("--artifacts-width")

function resizeWindow(width: number) {
    vi.stubGlobal("innerWidth", width)
    fireEvent(window, new Event("resize"))
}

it("reserves 45% for chat alongside the full thread list and restores the preferred file width", () => {
    document.cookie = "sidebar:width=20rem; path=/"
    localStorage.setItem("artifacts:width", "560")
    resizeWindow(1222)
    const { container } = mount()
    open(true)
    // 1222 - 320 (threads) - 8 (inset) - 550 (chat).
    expect(panelWidth(container)).toBe("344px")
    const rail = screen.getByRole("button", { name: "Resize Artifacts" })
    fireEvent.keyDown(rail, { key: "ArrowLeft" })
    rail.setPointerCapture = vi.fn()
    rail.hasPointerCapture = () => true
    const pointer = { pointerId: 1, isPrimary: true, button: 0 }
    fireEvent.pointerDown(rail, { ...pointer, clientX: 600 })
    fireEvent.pointerMove(rail, { ...pointer, clientX: 540 })
    fireEvent.lostPointerCapture(rail, pointer)
    expect(localStorage.getItem("artifacts:width")).toBe("560")
    resizeWindow(1800)
    expect(panelWidth(container)).toBe("560px")
})

it("keeps the newly opened sidebar when a narrow desktop can only fit one", () => {
    resizeWindow(768)
    const { container } = render(
        createElement(ChatSidebars, {
            children: createElement(
                Fragment,
                null,
                createElement(Sidebar, { variant: "inset" }),
                createElement(SidebarTrigger)
            )
        })
    )
    const threads = container.querySelector('[data-variant="inset"]')
    expect(threads?.getAttribute("data-state")).toBe("expanded")
    open(true)
    expect(threads?.getAttribute("data-state")).toBe("collapsed")
    expect(panelWidth(container)).toBe("344px")
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }))
    expect(threads?.getAttribute("data-state")).toBe("expanded")
    expect(useArtifactsPanelStore.getState().isOpen).toBe(false)
})

it("closes threads on window shrink and closes Artifacts when dragging the threads rail wider", () => {
    resizeWindow(1136)
    const { container } = render(
        createElement(ChatSidebars, {
            children: createElement(Sidebar, { variant: "inset" }, createElement(SidebarRail))
        })
    )
    const threads = container.querySelector('[data-variant="inset"]')
    open(true)
    expect(threads?.getAttribute("data-state")).toBe("expanded")
    expect(useArtifactsPanelStore.getState().isOpen).toBe(true)

    const rail = container.querySelector<HTMLElement>('[data-sidebar="rail"]')!
    fireEvent.mouseDown(rail, { clientX: 304 })
    fireEvent.mouseMove(document, { clientX: 340 })
    fireEvent.mouseUp(document)
    expect(threads?.getAttribute("data-state")).toBe("expanded")
    expect(useArtifactsPanelStore.getState().isOpen).toBe(false)

    resizeWindow(1222)
    open(true)
    expect(threads?.getAttribute("data-state")).toBe("expanded")
    expect(useArtifactsPanelStore.getState().isOpen).toBe(true)

    resizeWindow(1000)
    expect(threads?.getAttribute("data-state")).toBe("collapsed")
    expect(useArtifactsPanelStore.getState().isOpen).toBe(true)
})

it("clears the frozen drag chat width if Artifacts closes mid-drag", () => {
    const { container } = render(
        createElement(ChatSidebars, {
            children: createElement("div", { className: "chat-viewport" })
        })
    )
    const viewport = container.querySelector<HTMLElement>(".chat-viewport")!
    Object.defineProperty(viewport, "offsetWidth", { value: 700, configurable: true })
    open(true)
    const rail = screen.getByRole("button", { name: "Resize Artifacts" })
    rail.setPointerCapture = vi.fn()
    rail.hasPointerCapture = () => true
    fireEvent.pointerDown(rail, { pointerId: 1, isPrimary: true, button: 0, clientX: 600 })
    const layout = container.querySelector<HTMLElement>(".chat-layout")!
    expect(layout.style.getPropertyValue("--drag-chat-width")).toBe("700px")
    open(false)
    expect(layout.style.getPropertyValue("--drag-chat-width")).toBe("")
})

it("keeps the active workspace and preview mounted when the desktop panel closes", async () => {
    mount()
    expect(list).not.toHaveBeenCalled()
    open(true)
    fireEvent.click(screen.getByRole("button", { name: "Silky's Computer" }))
    const row = await screen.findByRole("button", { name: "chart.png" })
    open(false)
    open(true)
    expect(screen.getByRole("button", { name: "chart.png" })).toBe(row)
    fireEvent.click(row)
    const image = await screen.findByRole("img", { name: "chart.png" })
    open(false)
    expect(image.closest("aside")?.hasAttribute("inert")).toBe(true)
    open(true)
    expect(screen.getByRole("img", { name: "chart.png" })).toBe(image)
    expect(metadata.mock.calls.every(([, args]) => args !== "skip")).toBe(true)
    expect(list).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(1)
})

it("does not subscribe to a computer in shared chats", () => {
    mount(false)
    expect(metadata).toHaveBeenCalled()
    expect(metadata.mock.calls.every(([, args]) => args === "skip")).toBe(true)
    expect(list).not.toHaveBeenCalled()
})

it("grows the right panel when dragged left and saves the width only on release", () => {
    localStorage.setItem("artifacts:width", "360")
    mount()
    open(true)
    const rail = screen.getByRole("button", { name: "Resize Artifacts" })
    rail.setPointerCapture = vi.fn()
    rail.hasPointerCapture = () => true
    const pointer = { pointerId: 1, isPrimary: true, button: 0 }
    fireEvent.pointerDown(rail, { ...pointer, clientX: 600 })
    fireEvent.pointerMove(rail, { ...pointer, clientX: 540 })
    expect(localStorage.getItem("artifacts:width")).toBe("360")
    fireEvent.lostPointerCapture(rail, pointer)
    expect(localStorage.getItem("artifacts:width")).toBe("420")
})

it("preserves a resized width when opening a preview, reopening the sidebar and remounting", async () => {
    const view = mount()
    open(true)
    const rail = screen.getByRole("button", { name: "Resize Artifacts" })
    const initial = panelWidth(view.container)
    fireEvent.keyDown(rail, { key: "ArrowLeft" })
    const resized = panelWidth(view.container)
    expect(resized).not.toBe(initial)
    fireEvent.click(screen.getByRole("button", { name: "Silky's Computer" }))
    fireEvent.click(await screen.findByRole("button", { name: "chart.png" }))
    expect(panelWidth(view.container)).toBe(resized)
    open(false)
    open(true)
    expect(panelWidth(view.container)).toBe(resized)
    view.unmount()
    expect(panelWidth(mount().container)).toBe(resized)
})

it("does not re-render the conversation or sidebar children when Artifacts opens or closes", () => {
    const renders = { threads: 0, chat: 0, panel: 0 }
    render(
        createElement(
            ChatSidebars,
            null,
            createElement(
                Profiler,
                {
                    id: "threads",
                    onRender: () => {
                        renders.threads += 1
                    }
                },
                createElement(Sidebar, { variant: "inset" })
            ),
            createElement(
                SidebarInset,
                null,
                createElement(
                    Profiler,
                    {
                        id: "chat",
                        onRender: () => {
                            renders.chat += 1
                        }
                    },
                    createElement("div", { className: "chat-viewport" }, "Conversation")
                ),
                createElement(
                    Profiler,
                    {
                        id: "panel",
                        onRender: () => {
                            renders.panel += 1
                        }
                    },
                    createElement(ArtifactsPanel, {
                        messages: [],
                        threadKey: "chat",
                        isActiveRoute: true,
                        allowComputer: true
                    })
                )
            )
        )
    )

    renders.threads = 0
    renders.chat = 0
    renders.panel = 0

    open(true)
    open(false)
    expect(renders).toEqual({ threads: 0, chat: 0, panel: 0 })
})

it("does not re-render children or ArtifactsPanel on viewport height resizes", () => {
    const renders = { chat: 0, panel: 0 }
    render(
        createElement(
            ChatSidebars,
            null,
            createElement(
                SidebarInset,
                null,
                createElement(
                    Profiler,
                    {
                        id: "chat",
                        onRender: () => {
                            renders.chat += 1
                        }
                    },
                    createElement("div", { className: "chat-viewport" }, "Conversation")
                ),
                createElement(
                    Profiler,
                    {
                        id: "panel",
                        onRender: () => {
                            renders.panel += 1
                        }
                    },
                    createElement(ArtifactsPanel, {
                        messages: [],
                        threadKey: "chat",
                        isActiveRoute: true,
                        allowComputer: true
                    })
                )
            )
        )
    )

    renders.chat = 0
    renders.panel = 0

    // Keyboard open/close changes innerHeight without changing innerWidth.
    vi.stubGlobal("innerHeight", 560)
    fireEvent(window, new Event("resize"))
    vi.stubGlobal("innerHeight", 915)
    fireEvent(window, new Event("resize"))

    expect(renders).toEqual({ chat: 0, panel: 0 })
})

it("skips desktop viewport resize subscriptions on phones", () => {
    mobileState.value = true
    const addListenerSpy = vi.spyOn(window, "addEventListener")
    const renders = { chat: 0, panel: 0 }

    render(
        createElement(
            ChatSidebars,
            null,
            createElement(
                SidebarInset,
                null,
                createElement(
                    Profiler,
                    {
                        id: "chat",
                        onRender: () => {
                            renders.chat += 1
                        }
                    },
                    createElement("div", { className: "chat-viewport" }, "Conversation")
                ),
                createElement(
                    Profiler,
                    {
                        id: "panel",
                        onRender: () => {
                            renders.panel += 1
                        }
                    },
                    createElement(ArtifactsPanel, {
                        messages: [],
                        threadKey: "chat",
                        isActiveRoute: true,
                        allowComputer: true
                    })
                )
            )
        )
    )

    expect(addListenerSpy.mock.calls.some(([event]) => event === "resize")).toBe(false)
    expect(useArtifactsPanelStore.getState().isAvailable).toBe(true)

    renders.chat = 0
    renders.panel = 0
    resizeWindow(412)
    expect(renders).toEqual({ chat: 0, panel: 0 })
})
