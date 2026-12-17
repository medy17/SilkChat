// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"
import {
    ARTIFACT_MARKDOWN_RENDER_MAX_BYTES,
    DEFAULT_RENDER_PREFERENCES,
    canRenderMarkdown,
    getArtifactFileKind,
    getFileToggleMode,
    getPreviewToggleLabel,
    getRenderPreferenceStorageKey,
    inferArtifactCodeLanguage,
    readLimitedTextResponse,
    readRenderPreference,
    writeRenderPreference
} from "../../src/lib/artifact-file-preview"

afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
})

describe("getArtifactFileKind", () => {
    it("classifies markdown, mermaid, html, and delimited table files", () => {
        expect(getArtifactFileKind("notes.md")).toBe("markdown")
        expect(getArtifactFileKind("guide.mdx", "application/x-genesis-32x-rom")).toBe("markdown")
        expect(getArtifactFileKind("README.MDOWN")).toBe("markdown")
        expect(getArtifactFileKind("spec.mkd")).toBe("markdown")
        expect(getArtifactFileKind("doc", "text/markdown; charset=utf-8")).toBe("markdown")

        expect(getArtifactFileKind("flow.mmd")).toBe("mermaid")
        expect(getArtifactFileKind("architecture.mermaid", "text/plain")).toBe("mermaid")
        expect(getArtifactFileKind("diagram", "text/vnd.mermaid")).toBe("mermaid")

        expect(getArtifactFileKind("index.html")).toBe("html")
        expect(getArtifactFileKind("page.htm", "application/octet-stream")).toBe("html")
        expect(getArtifactFileKind("snippet", "text/html")).toBe("html")

        expect(getArtifactFileKind("metrics.csv")).toBe("table")
        expect(getArtifactFileKind("metrics.csv", "application/vnd.ms-excel")).toBe("table")
        expect(getArtifactFileKind("metrics.tsv", "text/plain")).toBe("table")
        expect(getArtifactFileKind("export", "text/tab-separated-values")).toBe("table")
    })

    it("classifies code, plain text, images including SVG, PDF, audio, video, and binary", () => {
        expect(getArtifactFileKind("config.json")).toBe("code")
        expect(getArtifactFileKind("app.tsx")).toBe("code")
        expect(getArtifactFileKind("Dockerfile")).toBe("code")
        expect(getArtifactFileKind(".env.local")).toBe("code")
        expect(getArtifactFileKind("go.mod", "audio/x-mod")).toBe("code")
        expect(getArtifactFileKind("payload", "application/json")).toBe("code")

        expect(getArtifactFileKind("notes.txt")).toBe("text")
        expect(getArtifactFileKind("server.log")).toBe("text")
        expect(getArtifactFileKind("LICENSE")).toBe("text")
        expect(getArtifactFileKind("output", "text/plain")).toBe("text")

        expect(getArtifactFileKind("chart.png")).toBe("image")
        expect(getArtifactFileKind("logo.svg")).toBe("image")
        expect(getArtifactFileKind("vector", "image/svg+xml")).toBe("image")

        expect(getArtifactFileKind("report.pdf")).toBe("pdf")
        expect(getArtifactFileKind("clip.mp3")).toBe("audio")
        expect(getArtifactFileKind("demo.mp4")).toBe("video")

        expect(getArtifactFileKind("archive.zip")).toBe("binary")
        expect(getArtifactFileKind("sheet.xlsx")).toBe("binary")
        expect(getArtifactFileKind("unknown.bin", "application/octet-stream")).toBe("binary")
    })
})

describe("inferArtifactCodeLanguage", () => {
    it("maps extensions, special basenames, and MIME types to highlighter languages", () => {
        expect(inferArtifactCodeLanguage("src/app.tsx")).toBe("tsx")
        expect(inferArtifactCodeLanguage("flow.mmd")).toBe("mermaid")
        expect(inferArtifactCodeLanguage("notes.mdown")).toBe("markdown")
        expect(inferArtifactCodeLanguage("Dockerfile")).toBe("dockerfile")
        expect(inferArtifactCodeLanguage("go.mod")).toBe("go")
        expect(inferArtifactCodeLanguage("data", "application/json")).toBe("json")
        expect(inferArtifactCodeLanguage("notes.txt")).toBe("plaintext")
    })
})

describe("preview toggle helpers and preferences", () => {
    it("maps toggleable kinds and returns Title Case type-specific labels", () => {
        expect(getFileToggleMode("markdown")).toBe("markdown")
        expect(getFileToggleMode("mermaid")).toBe("mermaid")
        expect(getFileToggleMode("html")).toBe("html")
        expect(getFileToggleMode("table")).toBe("table")
        expect(getFileToggleMode("code")).toBeNull()
        expect(getFileToggleMode("image")).toBeNull()

        expect(getPreviewToggleLabel("markdown", false)).toBe("Show Rendered Markdown")
        expect(getPreviewToggleLabel("markdown", true)).toBe("Show Markdown Source")
        expect(getPreviewToggleLabel("mermaid", false)).toBe("Show Rendered Diagram")
        expect(getPreviewToggleLabel("mermaid", true)).toBe("Show Mermaid Source")
        expect(getPreviewToggleLabel("table", false)).toBe("Show Table")
        expect(getPreviewToggleLabel("table", true)).toBe("Show Source")
        expect(getPreviewToggleLabel("html", false)).toBe("Show Rendered Page")
        expect(getPreviewToggleLabel("html", true)).toBe("Show HTML Source")
    })

    it("uses T3 defaults, persists updates in localStorage, and survives storage errors", () => {
        expect(DEFAULT_RENDER_PREFERENCES).toEqual({
            markdown: false,
            mermaid: true,
            html: true,
            table: true,
            app: true
        })

        expect(readRenderPreference("markdown")).toBe(false)
        expect(readRenderPreference("mermaid")).toBe(true)
        expect(readRenderPreference("html")).toBe(true)
        expect(readRenderPreference("table")).toBe(true)

        writeRenderPreference("markdown", true)
        expect(localStorage.getItem(getRenderPreferenceStorageKey("markdown"))).toBe("true")
        expect(readRenderPreference("markdown")).toBe(true)

        localStorage.setItem(getRenderPreferenceStorageKey("table"), "unexpected")
        expect(readRenderPreference("table")).toBe(true)

        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        expect(readRenderPreference("markdown")).toBe(false)
        expect(() => writeRenderPreference("markdown", true)).not.toThrow()
    })

    it("gates rendered markdown on completeness and size", () => {
        expect(canRenderMarkdown(1024, false)).toBe(true)
        expect(canRenderMarkdown(ARTIFACT_MARKDOWN_RENDER_MAX_BYTES, false)).toBe(true)
        expect(canRenderMarkdown(ARTIFACT_MARKDOWN_RENDER_MAX_BYTES + 1, false)).toBe(false)
        expect(canRenderMarkdown(1024, true)).toBe(false)
    })
})

describe("readLimitedTextResponse", () => {
    it("reads complete text, caps oversized streams, and rejects binary NUL payloads", async () => {
        const complete = await readLimitedTextResponse(new Response("hello world"), 64)
        expect(complete).toEqual({
            kind: "text",
            text: "hello world",
            byteLength: 11,
            truncated: false
        })

        const capped = await readLimitedTextResponse(new Response("abcdefghij"), 4)
        expect(capped).toEqual({
            kind: "text",
            text: "abcd",
            byteLength: 4,
            truncated: true
        })

        const binary = await readLimitedTextResponse(
            new Response(new Uint8Array([0x41, 0x00, 0x42])),
            64
        )
        expect(binary).toEqual({ kind: "binary" })

        const fallback = await readLimitedTextResponse(
            { body: null, text: async () => "abcdef" },
            3
        )
        expect(fallback).toEqual({
            kind: "text",
            text: "abc",
            byteLength: 3,
            truncated: true
        })
    })
})
