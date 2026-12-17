export const ARTIFACT_TEXT_PREVIEW_MAX_BYTES = 512 * 1024
export const ARTIFACT_MARKDOWN_RENDER_MAX_BYTES = 512 * 1024

export type ArtifactFileKind =
    | "markdown"
    | "mermaid"
    | "html"
    | "table"
    | "code"
    | "text"
    | "image"
    | "pdf"
    | "audio"
    | "video"
    | "binary"

export type ArtifactPreviewMode = "markdown" | "mermaid" | "html" | "table" | "app"

export const DEFAULT_RENDER_PREFERENCES: Readonly<Record<ArtifactPreviewMode, boolean>> = {
    markdown: false,
    mermaid: true,
    html: true,
    table: true,
    app: true
}

const MARKDOWN_EXTENSIONS = new Set([".md", ".mdx", ".markdown", ".mdown", ".mkd"])
const MERMAID_EXTENSIONS = new Set([".mmd", ".mermaid"])
const HTML_EXTENSIONS = new Set([".html", ".htm"])
const IMAGE_EXTENSIONS = new Set([
    ".png",
    ".jpg",
    ".jpeg",
    ".jfif",
    ".gif",
    ".webp",
    ".avif",
    ".bmp",
    ".ico",
    ".apng",
    ".svg"
])
const VIDEO_EXTENSIONS = new Set([".mp4", ".m4v", ".webm", ".ogv", ".mov", ".mkv", ".avi"])
const AUDIO_EXTENSIONS = new Set([
    ".mp3",
    ".wav",
    ".ogg",
    ".oga",
    ".flac",
    ".aac",
    ".m4a",
    ".opus",
    ".weba"
])
const PLAIN_TEXT_EXTENSIONS = new Set([
    ".txt",
    ".text",
    ".log",
    ".ini",
    ".cfg",
    ".conf",
    ".properties",
    ".diff",
    ".patch",
    ".rst",
    ".adoc",
    ".tex",
    ".bib",
    ".srt",
    ".vtt",
    ".ics",
    ".vcf"
])
const PLAIN_TEXT_BASENAMES = new Set([
    "readme",
    "license",
    "licence",
    "copying",
    "changelog",
    "authors",
    "contributors",
    "notice"
])

const CODE_EXTENSION_TO_LANGUAGE: Readonly<Record<string, string>> = {
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "jsx",
    ".ts": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".tsx": "tsx",
    ".json": "json",
    ".jsonc": "json",
    ".json5": "json",
    ".jsonl": "json",
    ".ndjson": "json",
    ".py": "python",
    ".pyi": "python",
    ".sql": "sql",
    ".css": "css",
    ".scss": "scss",
    ".sass": "scss",
    ".less": "less",
    ".xml": "xml",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".sh": "bash",
    ".bash": "bash",
    ".zsh": "bash",
    ".fish": "bash",
    ".ps1": "powershell",
    ".bat": "batch",
    ".cmd": "batch",
    ".go": "go",
    ".rs": "rust",
    ".java": "java",
    ".c": "c",
    ".h": "c",
    ".cc": "cpp",
    ".cpp": "cpp",
    ".hpp": "cpp",
    ".cs": "csharp",
    ".rb": "ruby",
    ".php": "php",
    ".swift": "swift",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".dart": "dart",
    ".vue": "vue",
    ".svelte": "svelte",
    ".astro": "astro",
    ".graphql": "graphql",
    ".gql": "graphql",
    ".lua": "lua",
    ".r": "r",
    ".zig": "zig",
    ".ex": "elixir",
    ".exs": "elixir",
    ".scala": "scala",
    ".tf": "hcl",
    ".hcl": "hcl",
    ".prisma": "prisma",
    ".proto": "protobuf",
    ".env": "bash",
    ".dockerfile": "dockerfile"
}

const CODE_BASENAME_TO_LANGUAGE: Readonly<Record<string, string>> = {
    dockerfile: "dockerfile",
    containerfile: "dockerfile",
    makefile: "makefile",
    gnumakefile: "makefile",
    justfile: "makefile",
    procfile: "yaml",
    gemfile: "ruby",
    rakefile: "ruby",
    pipfile: "toml",
    "go.mod": "go",
    "go.sum": "plaintext",
    ".gitignore": "plaintext",
    ".gitattributes": "plaintext",
    ".editorconfig": "ini",
    ".env": "bash",
    ".npmrc": "ini",
    ".eslintrc": "json",
    ".prettierrc": "json"
}

const CODE_MIME_TO_LANGUAGE: Readonly<Record<string, string>> = {
    "application/json": "json",
    "application/json5": "json",
    "application/x-ndjson": "json",
    "application/javascript": "javascript",
    "application/x-javascript": "javascript",
    "text/javascript": "javascript",
    "application/typescript": "typescript",
    "text/css": "css",
    "application/xml": "xml",
    "text/xml": "xml",
    "application/yaml": "yaml",
    "application/x-yaml": "yaml",
    "text/yaml": "yaml",
    "application/toml": "toml",
    "application/sql": "sql",
    "application/x-sql": "sql",
    "application/x-sh": "bash",
    "application/x-shellscript": "bash",
    "text/x-shellscript": "bash",
    "text/x-python": "python"
}

const GENERIC_MIME_TYPES = new Set([
    "",
    "application/octet-stream",
    "binary/octet-stream",
    "text/plain"
])

const normalizeMime = (mediaType?: string) =>
    mediaType?.split(";", 1)[0]?.trim().toLowerCase() ?? ""

const getBasename = (filename: string) => filename.trim().toLowerCase().split(/[\\/]/).at(-1) ?? ""

const getExtension = (basename: string) => {
    const dotIndex = basename.lastIndexOf(".")
    return dotIndex > 0 ? basename.slice(dotIndex) : ""
}

const isCodeDotBasename = (basename: string) =>
    basename.startsWith(".env.") ||
    basename.startsWith("dockerfile.") ||
    basename.startsWith("makefile.") ||
    Object.hasOwn(CODE_BASENAME_TO_LANGUAGE, basename)

export function getArtifactFileKind(filename: string, mediaType?: string): ArtifactFileKind {
    const mime = normalizeMime(mediaType)
    const basename = getBasename(filename)
    const ext = getExtension(basename)
    const isGeneric = GENERIC_MIME_TYPES.has(mime)

    if (mime === "application/pdf" || mime === "application/x-pdf") return "pdf"
    if (isGeneric && ext === ".pdf") return "pdf"

    if (mime === "text/html") return "html"
    if (isGeneric && HTML_EXTENSIONS.has(ext)) return "html"

    if (mime === "text/markdown" || mime === "text/x-markdown") return "markdown"
    if (
        MARKDOWN_EXTENSIONS.has(ext) &&
        (isGeneric || (ext === ".mdx" && mime === "application/x-genesis-32x-rom"))
    ) {
        return "markdown"
    }

    if (mime === "text/vnd.mermaid") return "mermaid"
    if (isGeneric && MERMAID_EXTENSIONS.has(ext)) return "mermaid"

    if (mime === "text/csv" || mime === "text/tab-separated-values") return "table"
    if (
        ext === ".csv" &&
        (isGeneric || mime === "application/csv" || mime === "application/vnd.ms-excel")
    ) {
        return "table"
    }
    if (ext === ".tsv" && isGeneric) return "table"

    if (mime.startsWith("image/")) return "image"
    if (ext === ".svg" && (isGeneric || mime === "application/xml" || mime === "text/xml")) {
        return "image"
    }
    if (isGeneric && IMAGE_EXTENSIONS.has(ext)) return "image"

    if (
        basename === "go.mod" &&
        (isGeneric || mime === "audio/x-mod" || mime === "application/x-object")
    ) {
        return "code"
    }

    if (mime.startsWith("video/")) return "video"
    if (isGeneric && VIDEO_EXTENSIONS.has(ext)) return "video"

    if (mime.startsWith("audio/")) return "audio"
    if (isGeneric && AUDIO_EXTENSIONS.has(ext)) return "audio"

    const isTextLikeMime =
        isGeneric ||
        mime.startsWith("text/") ||
        Object.hasOwn(CODE_MIME_TO_LANGUAGE, mime) ||
        mime.endsWith("+json") ||
        mime.endsWith("+xml")

    if (isTextLikeMime && ext && Object.hasOwn(CODE_EXTENSION_TO_LANGUAGE, ext)) {
        return "code"
    }
    if ((isGeneric || mime.startsWith("text/")) && isCodeDotBasename(basename)) {
        return "code"
    }
    if (
        Object.hasOwn(CODE_MIME_TO_LANGUAGE, mime) ||
        mime.endsWith("+json") ||
        mime.endsWith("+xml")
    ) {
        return "code"
    }

    if ((isGeneric || mime.startsWith("text/")) && PLAIN_TEXT_EXTENSIONS.has(ext)) {
        return "text"
    }
    if ((isGeneric || mime.startsWith("text/")) && PLAIN_TEXT_BASENAMES.has(basename)) {
        return "text"
    }
    if (mime.startsWith("text/")) return "text"

    return "binary"
}

export const isArtifactTextKind = (kind: ArtifactFileKind) =>
    kind === "markdown" ||
    kind === "mermaid" ||
    kind === "html" ||
    kind === "table" ||
    kind === "code" ||
    kind === "text"

export const isArtifactSvg = (filename: string, mediaType?: string) => {
    const mime = normalizeMime(mediaType)
    const ext = getExtension(getBasename(filename))
    return ext === ".svg" || mime === "image/svg+xml"
}

export function inferArtifactCodeLanguage(filename: string, mediaType?: string): string {
    const basename = getBasename(filename)
    const ext = getExtension(basename)
    const mime = normalizeMime(mediaType)

    if (ext && Object.hasOwn(CODE_EXTENSION_TO_LANGUAGE, ext)) {
        return CODE_EXTENSION_TO_LANGUAGE[ext]
    }
    if (MARKDOWN_EXTENSIONS.has(ext)) return "markdown"
    if (MERMAID_EXTENSIONS.has(ext)) return "mermaid"
    if (HTML_EXTENSIONS.has(ext)) return "html"
    if (ext === ".csv") return "csv"
    if (ext === ".tsv") return "plaintext"
    if (ext === ".svg") return "xml"
    if (Object.hasOwn(CODE_BASENAME_TO_LANGUAGE, basename)) {
        return CODE_BASENAME_TO_LANGUAGE[basename]
    }
    if (basename.startsWith(".env.")) return "bash"
    if (basename.startsWith("dockerfile.")) return "dockerfile"
    if (basename.startsWith("makefile.")) return "makefile"

    if (Object.hasOwn(CODE_MIME_TO_LANGUAGE, mime)) return CODE_MIME_TO_LANGUAGE[mime]
    if (mime === "text/markdown" || mime === "text/x-markdown") return "markdown"
    if (mime === "text/vnd.mermaid") return "mermaid"
    if (mime === "text/html") return "html"
    if (mime === "text/csv") return "csv"
    if (mime.endsWith("+json")) return "json"
    if (mime.endsWith("+xml")) return "xml"

    return "plaintext"
}

export function getFileToggleMode(kind: ArtifactFileKind): ArtifactPreviewMode | null {
    if (kind === "markdown" || kind === "mermaid" || kind === "html" || kind === "table") {
        return kind
    }
    return null
}

export function getPreviewToggleLabel(mode: ArtifactPreviewMode, rendered: boolean): string {
    switch (mode) {
        case "markdown":
            return rendered ? "Show Markdown Source" : "Show Rendered Markdown"
        case "mermaid":
            return rendered ? "Show Mermaid Source" : "Show Rendered Diagram"
        case "html":
            return rendered ? "Show HTML Source" : "Show Rendered Page"
        case "table":
            return rendered ? "Show Source" : "Show Table"
        case "app":
            return rendered ? "Show Source" : "Show Preview"
    }
}

export const getRenderPreferenceStorageKey = (mode: ArtifactPreviewMode) =>
    `artifacts:render:${mode}`

export function readRenderPreference(mode: ArtifactPreviewMode): boolean {
    try {
        const stored = localStorage.getItem(getRenderPreferenceStorageKey(mode))
        if (stored === "true") return true
        if (stored === "false") return false
    } catch {
        // Storage may be unavailable or restricted.
    }
    return DEFAULT_RENDER_PREFERENCES[mode]
}

export function writeRenderPreference(mode: ArtifactPreviewMode, rendered: boolean): void {
    try {
        localStorage.setItem(getRenderPreferenceStorageKey(mode), String(rendered))
    } catch {
        // Storage may be unavailable or full.
    }
}

export function readAllRenderPreferences(): Record<ArtifactPreviewMode, boolean> {
    return {
        markdown: readRenderPreference("markdown"),
        mermaid: readRenderPreference("mermaid"),
        html: readRenderPreference("html"),
        table: readRenderPreference("table"),
        app: readRenderPreference("app")
    }
}

export const canRenderMarkdown = (byteLength: number, truncated: boolean) =>
    !truncated && byteLength <= ARTIFACT_MARKDOWN_RENDER_MAX_BYTES

export function formatArtifactFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatTruncatedPreviewNotice(sizeBytes?: number): string {
    if (sizeBytes !== undefined && sizeBytes > ARTIFACT_TEXT_PREVIEW_MAX_BYTES) {
        return `Showing the first 512 KB of a ${formatArtifactFileSize(sizeBytes)} file. Download to view the full file.`
    }
    return "Showing the first 512 KB of this file. Download to view the full file."
}

export type LimitedTextReadResult =
    | { kind: "text"; text: string; byteLength: number; truncated: boolean }
    | { kind: "binary" }

export async function readLimitedTextResponse(
    response: Pick<Response, "body" | "text">,
    maxBytes = ARTIFACT_TEXT_PREVIEW_MAX_BYTES
): Promise<LimitedTextReadResult> {
    if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let collectedBytes = 0
        let truncated = false

        try {
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                if (!value || value.byteLength === 0) continue

                const remaining = maxBytes - collectedBytes
                const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
                if (slice.includes(0)) {
                    await reader.cancel().catch(() => undefined)
                    return { kind: "binary" }
                }
                if (slice.byteLength > 0) {
                    chunks.push(slice)
                    collectedBytes += slice.byteLength
                }
                if (value.byteLength > remaining) {
                    truncated = true
                    await reader.cancel().catch(() => undefined)
                    break
                }
            }
        } finally {
            reader.releaseLock()
        }

        const combined = new Uint8Array(collectedBytes)
        let offset = 0
        for (const chunk of chunks) {
            combined.set(chunk, offset)
            offset += chunk.byteLength
        }
        const text = new TextDecoder("utf-8").decode(combined, { stream: truncated })
        return { kind: "text", text, byteLength: collectedBytes, truncated }
    }

    const fullText = await response.text()
    if (fullText.includes("\0")) return { kind: "binary" }
    const encoded = new TextEncoder().encode(fullText)
    if (encoded.byteLength > maxBytes) {
        const slice = encoded.subarray(0, maxBytes)
        const text = new TextDecoder("utf-8").decode(slice, { stream: true })
        return { kind: "text", text, byteLength: maxBytes, truncated: true }
    }
    return { kind: "text", text: fullText, byteLength: encoded.byteLength, truncated: false }
}
