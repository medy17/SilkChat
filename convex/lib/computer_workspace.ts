import { COMPUTER_WORKSPACE_PATH } from "./computer_policy"

export const COMPUTER_DIR_MAX_ENTRIES = 200
export const COMPUTER_TEXT_PREVIEW_MAX_BYTES = 512 * 1024
export const COMPUTER_BINARY_PREVIEW_MAX_BYTES = 5 * 1024 * 1024
export const COMPUTER_DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024

export type ComputerWorkspaceEntry = {
    name: string
    path: string
    kind: "directory" | "file"
}

export type ResolvedWorkspacePath = {
    absolutePath: string
    relativePath: string
    isRoot: boolean
}

const hasControlCharacters = (value: string) => {
    for (const char of value) {
        const code = char.codePointAt(0) ?? 0
        if (code < 32 || code === 127) return true
    }
    return false
}

const normalizePosixPath = (input: string) => {
    const segments: string[] = []
    for (const segment of input.split("/")) {
        if (!segment || segment === ".") continue
        if (segment === "..") {
            segments.pop()
            continue
        }
        segments.push(segment)
    }
    return `/${segments.join("/")}`
}

/**
 * Resolves a user-supplied workspace path to an absolute POSIX path inside
 * `COMPUTER_WORKSPACE_PATH`. Returns `null` for traversal outside the workspace
 * or invalid control characters.
 */
export const resolveComputerWorkspacePath = (
    requestedPath?: string
): ResolvedWorkspacePath | null => {
    if (requestedPath !== undefined && hasControlCharacters(requestedPath)) {
        return null
    }

    const trimmed = requestedPath?.trim() ?? ""
    if (!trimmed || trimmed === "." || trimmed === "/") {
        return {
            absolutePath: COMPUTER_WORKSPACE_PATH,
            relativePath: "",
            isRoot: true
        }
    }

    const candidate = trimmed.startsWith("/") ? trimmed : `${COMPUTER_WORKSPACE_PATH}/${trimmed}`
    const absolutePath = normalizePosixPath(candidate)

    if (absolutePath === COMPUTER_WORKSPACE_PATH) {
        return {
            absolutePath,
            relativePath: "",
            isRoot: true
        }
    }

    const prefix = `${COMPUTER_WORKSPACE_PATH}/`
    if (!absolutePath.startsWith(prefix)) {
        return null
    }

    return {
        absolutePath,
        relativePath: absolutePath.slice(prefix.length),
        isRoot: false
    }
}

const stripTrailingSlashes = (value: string) => {
    if (value === "/") return "/"
    return value.replace(/\/+$/, "")
}

/**
 * Verifies that a symlink-resolved `realpath` stays inside the symlink-resolved
 * workspace root.
 */
export const isRealPathWithinWorkspace = (
    realPath: string,
    realWorkspaceRoot: string,
    { allowRoot }: { allowRoot: boolean }
) => {
    const normalizedRoot = stripTrailingSlashes(realWorkspaceRoot)
    const normalizedPath = stripTrailingSlashes(realPath)
    if (!normalizedRoot.startsWith("/") || !normalizedPath.startsWith("/")) {
        return false
    }
    if (normalizedPath === normalizedRoot) {
        return allowRoot
    }
    return normalizedPath.startsWith(`${normalizedRoot}/`)
}

export const sortAndCapWorkspaceEntries = (
    entries: readonly ComputerWorkspaceEntry[],
    maxEntries = COMPUTER_DIR_MAX_ENTRIES
): { entries: ComputerWorkspaceEntry[]; truncated: boolean } => {
    const sorted = [...entries].sort((left, right) => {
        if (left.kind !== right.kind) {
            return left.kind === "directory" ? -1 : 1
        }
        return left.name.localeCompare(right.name, undefined, {
            sensitivity: "base",
            numeric: true
        })
    })
    if (sorted.length <= maxEntries) {
        return { entries: sorted, truncated: false }
    }
    return { entries: sorted.slice(0, maxEntries), truncated: true }
}

const TEXT_MEDIA_TYPES = new Map<string, string>([
    [".txt", "text/plain"],
    [".log", "text/plain"],
    [".md", "text/markdown"],
    [".mdx", "text/markdown"],
    [".markdown", "text/markdown"],
    [".csv", "text/csv"],
    [".tsv", "text/tab-separated-values"],
    [".html", "text/html"],
    [".htm", "text/html"],
    [".css", "text/css"],
    [".scss", "text/css"],
    [".json", "application/json"],
    [".jsonl", "application/x-ndjson"],
    [".ndjson", "application/x-ndjson"],
    [".xml", "application/xml"],
    [".svg", "image/svg+xml"],
    [".yaml", "text/yaml"],
    [".yml", "text/yaml"],
    [".js", "text/javascript"],
    [".mjs", "text/javascript"],
    [".cjs", "text/javascript"],
    [".jsx", "text/javascript"],
    [".ts", "text/plain"],
    [".tsx", "text/plain"],
    [".py", "text/plain"],
    [".sql", "text/plain"],
    [".sh", "text/plain"],
    [".bash", "text/plain"],
    [".toml", "text/plain"],
    [".ini", "text/plain"],
    [".env", "text/plain"]
])

const getExtension = (filename: string) => filename.toLowerCase().match(/\.[^.]+$/)?.[0] ?? ""

const startsWithBytes = (bytes: Uint8Array, signature: readonly number[]) =>
    bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value)

export const detectBinaryPreviewMediaType = (bytes: Uint8Array): string | null => {
    if (startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"
    if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
    if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg"
    if (
        startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
        startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
    ) {
        return "image/gif"
    }
    if (
        bytes.length >= 12 &&
        startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return "image/webp"
    }
    return null
}

/**
 * Decodes UTF-8 bytes when the payload is valid text (no NUL bytes).
 * When `truncated` is true, trims up to 3 trailing bytes in case the cut fell
 * mid-codepoint.
 */
export const decodeUtf8WorkspaceText = (
    bytes: Uint8Array,
    { truncated = false }: { truncated?: boolean } = {}
): string | null => {
    if (bytes.includes(0)) return null

    const decoder = new TextDecoder("utf-8", { fatal: true })
    const maxTrim = truncated ? Math.min(3, bytes.length) : 0
    for (let trim = 0; trim <= maxTrim; trim += 1) {
        try {
            const slice = trim === 0 ? bytes : bytes.subarray(0, bytes.length - trim)
            return decoder.decode(slice)
        } catch {
            // Try trimming an incomplete trailing multi-byte sequence when truncated.
        }
    }
    return null
}

export const inferWorkspaceTextMediaType = (filename: string) =>
    TEXT_MEDIA_TYPES.get(getExtension(filename)) ?? "text/plain"

export const isBinaryPreviewExtension = (filename: string) => {
    const ext = getExtension(filename)
    return (
        ext === ".pdf" ||
        ext === ".png" ||
        ext === ".jpg" ||
        ext === ".jpeg" ||
        ext === ".gif" ||
        ext === ".webp"
    )
}
