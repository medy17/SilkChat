// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { readComputerFile } = vi.hoisted(() => ({
    readComputerFile: vi.fn()
}))

vi.mock("convex/react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("convex/react")>()),
    useAction: () => readComputerFile
}))

vi.mock("@/components/artifact-preview", () => ({
    ArtifactPreview: ({ code, language }: { code: string; language: string }) =>
        createElement(
            "div",
            { "data-testid": `mock-artifact-preview-${language}` },
            `${language}:${code}`
        )
}))

import { ArtifactViewer, type SelectedArtifact } from "@/components/artifacts/artifact-viewer"
import { TooltipProvider } from "@/components/ui/tooltip"
import { TABULAR_PREVIEW_MAX_ROWS } from "@/lib/tabular-file-preview"

const renderViewer = (selection: SelectedArtifact) =>
    render(
        createElement(
            TooltipProvider,
            null,
            createElement(ArtifactViewer, {
                selection,
                onBack: vi.fn()
            })
        )
    )

const threadFile = (overrides: {
    id?: string
    title: string
    url?: string
    mediaType?: string
    size?: number
}): SelectedArtifact => ({
    source: "thread",
    artifact: {
        id: overrides.id ?? `file:${overrides.title}`,
        kind: "file",
        title: overrides.title,
        messageId: "msg-1",
        url: overrides.url ?? `https://files.example.test/${overrides.title}`,
        mediaType: overrides.mediaType,
        size: overrides.size
    }
})

beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
})

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
    readComputerFile.mockReset()
})

describe("ArtifactViewer", () => {
    it("defaults Markdown files to source, toggles to rendered, and remembers the preference", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("# Weekly Report\n\nBody text", { status: 200 }))
        )

        const first = renderViewer(threadFile({ title: "report.md", mediaType: "text/markdown" }))

        const toRendered = await screen.findByRole("button", { name: "Show Rendered Markdown" })
        expect(toRendered.getAttribute("aria-pressed")).toBe("false")
        expect(screen.getByRole("button", { name: "Copy Contents" })).toBeTruthy()
        expect(screen.queryByRole("heading", { name: "Weekly Report" })).toBeNull()

        fireEvent.click(toRendered)

        const toSource = await screen.findByRole("button", { name: "Show Markdown Source" })
        expect(toSource.getAttribute("aria-pressed")).toBe("true")
        expect(screen.getByRole("heading", { name: "Weekly Report" })).toBeTruthy()
        expect(localStorage.getItem("artifacts:render:markdown")).toBe("true")

        first.unmount()

        renderViewer(threadFile({ title: "second.md", mediaType: "text/markdown" }))
        const remembered = await screen.findByRole("button", { name: "Show Markdown Source" })
        expect(remembered.getAttribute("aria-pressed")).toBe("true")
        expect(screen.getByRole("heading", { name: "Weekly Report" })).toBeTruthy()
    })

    it("shows long source in full without chat code block controls", async () => {
        const lines = Array.from({ length: 30 }, (_, index) => `Line ${index + 1}`)
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(lines.join("\n"), { status: 200 }))
        )

        const { container } = renderViewer(
            threadFile({ title: "README.md", mediaType: "text/markdown" })
        )

        await screen.findByRole("button", { name: "Show Rendered Markdown" })
        await waitFor(() => expect(container.textContent).toContain("Line 30"))

        expect(container.querySelector("[data-message-code-block]")).toBeNull()
        expect(screen.queryByText(/more lines/)).toBeNull()
        expect(screen.queryByText("30 lines")).toBeNull()
        expect(screen.queryByRole("button", { name: "Copy Code" })).toBeNull()
        expect(screen.getAllByRole("button", { name: "Copy Contents" })).toHaveLength(1)
    })

    it("renders CSV files as a table by default, toggles to source, and notes row caps", async () => {
        const csvLines = [
            "Name,Score",
            ...Array.from(
                { length: TABULAR_PREVIEW_MAX_ROWS + 10 },
                (_, index) => `User ${index + 1},${index * 10}`
            )
        ].join("\n")

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(csvLines, { status: 200 }))
        )

        renderViewer(threadFile({ title: "scores.csv", mediaType: "text/csv" }))

        const toggle = await screen.findByRole("button", { name: "Show Source" })
        expect(toggle.getAttribute("aria-pressed")).toBe("true")
        expect(screen.getByRole("button", { name: "Copy Contents" })).toBeTruthy()
        expect(screen.getByRole("table")).toBeTruthy()
        expect(screen.getByRole("columnheader", { name: "Name" })).toBeTruthy()
        expect(screen.getByRole("cell", { name: "User 1" })).toBeTruthy()
        expect(screen.getByText(/Preview limited to 200 rows and 50 columns/i)).toBeTruthy()

        fireEvent.click(toggle)

        const toTable = await screen.findByRole("button", { name: "Show Table" })
        expect(toTable.getAttribute("aria-pressed")).toBe("false")
        expect(screen.queryByRole("table")).toBeNull()
        expect(localStorage.getItem("artifacts:render:table")).toBe("false")
    })

    it("defaults HTML and Mermaid files to rendered and swaps cleanly without nested preview tabs", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: string | URL) => {
                const url = String(input)
                if (url.endsWith("flow.mmd")) {
                    return new Response("graph TD\nA-->B", { status: 200 })
                }
                return new Response("<h1>Hello</h1>", { status: 200 })
            })
        )

        const htmlView = renderViewer(threadFile({ title: "page.html", mediaType: "text/html" }))
        expect(await screen.findByTestId("mock-artifact-preview-html")).toBeTruthy()
        const htmlToggle = screen.getByRole("button", { name: "Show HTML Source" })
        fireEvent.click(htmlToggle)
        expect(await screen.findByRole("button", { name: "Show Rendered Page" })).toBeTruthy()
        expect(screen.queryByRole("tab", { name: "Preview" })).toBeNull()
        htmlView.unmount()

        renderViewer(threadFile({ title: "flow.mmd" }))
        expect(await screen.findByTestId("mock-artifact-preview-mermaid")).toBeTruthy()
        const mermaidToggle = screen.getByRole("button", { name: "Show Mermaid Source" })
        fireEvent.click(mermaidToggle)
        expect(await screen.findByRole("button", { name: "Show Rendered Diagram" })).toBeTruthy()
    })

    it("keeps truncated computer Markdown as source without a render toggle or Copy button", async () => {
        localStorage.setItem("artifacts:render:markdown", "true")
        readComputerFile.mockResolvedValue({
            status: "ready",
            path: "large.md",
            filename: "large.md",
            mediaType: "text/markdown",
            size: 1024 * 1024,
            encoding: "utf8",
            content: "# Huge Doc\nPartial text",
            truncated: true,
            previewable: true,
            downloadable: true
        })

        renderViewer({ source: "computer", path: "large.md", name: "large.md" })

        expect(await screen.findByText(/Showing the first 512 KB of a 1\.0 MB file/i)).toBeTruthy()
        expect(screen.queryByRole("button", { name: /Show .*Markdown/i })).toBeNull()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
        expect(screen.queryByRole("heading", { name: "Huge Doc" })).toBeNull()
    })

    it("renders SVG, audio, video, binary fallbacks, and fetch errors without Copy on non-text", async () => {
        const fetchMock = vi.fn(async () => new Response("nope", { status: 500 }))
        vi.stubGlobal("fetch", fetchMock)

        const svgView = renderViewer(
            threadFile({ title: "diagram.svg", mediaType: "image/svg+xml" })
        )
        expect(screen.getByRole("img", { name: "diagram.svg" })).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
        svgView.unmount()

        const audioView = renderViewer(threadFile({ title: "voice.mp3", mediaType: "audio/mpeg" }))
        expect(document.querySelector("audio[controls]")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
        audioView.unmount()

        const videoView = renderViewer(threadFile({ title: "clip.mp4", mediaType: "video/mp4" }))
        expect(document.querySelector("video[controls]")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
        videoView.unmount()

        const binaryView = renderViewer(
            threadFile({ title: "archive.zip", mediaType: "application/zip", size: 4096 })
        )
        expect(screen.getByText("Preview unavailable")).toBeTruthy()
        expect(screen.getByText(/Binary file \(4\.0 KB\)/)).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
        binaryView.unmount()

        renderViewer(threadFile({ title: "notes.txt", mediaType: "text/plain" }))
        await waitFor(() => {
            expect(screen.getByText("Could not load this file")).toBeTruthy()
        })
        expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Copy Contents" })).toBeNull()
    })
})
