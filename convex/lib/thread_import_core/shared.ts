import { collapseBlankLines, replaceOutsideFences } from "@/lib/markdown-scan"
import { isDocumentExtension, isSupportedFile } from "../file_constants"
import type { ImportedMessageRole, ParsedAttachmentReference } from "./types"

// Exports put each attachment alone on its own line, so anything inside a sentence stays there.
// Older SilkChat exports list reference images as bullets. URLs may hold balanced brackets, as in
// "notes (1).txt".
const IMAGE_ATTACHMENT_REGEX =
    /^(?:- )?!\[([^\]\n]*)\]\(\s*(https?:\/\/(?:[^()]|\([^()]*\))*?)\s*\)[ \t]*$/gm
const FILE_ATTACHMENT_REGEX =
    /^\[([^\]\n]+)\]\(\s*(https?:\/\/(?:[^()]|\([^()]*\))*?)\s*\)[ \t]*$/gm

const MIME_EXTENSION_MAP: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
    "image/x-icon": ".ico",
    "image/svg+xml": ".svg",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/javascript": ".js",
    "application/javascript": ".js",
    "application/typescript": ".ts",
    "application/json": ".json",
    "text/html": ".html",
    "text/css": ".css"
}

export const normalizeSpacing = (value: string) =>
    collapseBlankLines(value.replace(/\r\n/g, "\n")).trim()

export const normalizeTitle = (value: string) =>
    value
        .replace(/[\r\n]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100)

export const extractLeadingFrontmatter = (value: string) => {
    const normalized = value.replace(/\r\n/g, "\n")
    const frontmatterMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?/)

    if (!frontmatterMatch) {
        return {
            body: normalized,
            frontmatter: {} as Record<string, string>
        }
    }

    const parsed = Object.fromEntries(
        frontmatterMatch[1]
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
                const separatorIndex = line.indexOf(":")
                if (separatorIndex === -1) {
                    return null
                }

                const key = line.slice(0, separatorIndex).trim()
                const rawValue = line.slice(separatorIndex + 1).trim()

                if (!key) {
                    return null
                }

                if (rawValue.startsWith('"') && rawValue.endsWith('"')) {
                    try {
                        return [key, JSON.parse(rawValue) as string]
                    } catch {
                        return [key, rawValue.slice(1, -1)]
                    }
                }

                if (rawValue.startsWith("'") && rawValue.endsWith("'")) {
                    return [key, rawValue.slice(1, -1)]
                }

                return [key, rawValue]
            })
            .filter((entry): entry is [string, string] => Boolean(entry))
    )

    return {
        body: normalized.slice(frontmatterMatch[0].length),
        frontmatter: parsed
    }
}

export const parseImportTimestamp = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return value < 1_000_000_000_000 ? Math.trunc(value * 1000) : Math.trunc(value)
    }

    if (typeof value === "string") {
        const trimmed = value.trim()
        if (!trimmed) return undefined

        const asNumber = Number(trimmed)
        if (Number.isFinite(asNumber) && asNumber > 0) {
            return asNumber < 1_000_000_000_000 ? Math.trunc(asNumber * 1000) : Math.trunc(asNumber)
        }

        const parsed = Date.parse(trimmed)
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed
        }
    }

    return undefined
}

export const mapRoleHeaderToRole = (header: string): ImportedMessageRole => {
    const normalized = header.trim().toLowerCase()
    if (normalized === "system") return "system"
    if (normalized.startsWith("assistant")) return "assistant"
    return "user"
}

const getExtension = (name: string) => {
    const match = name.toLowerCase().match(/\.[^.]+$/)
    return match?.[0]
}

export const sanitizeFilename = (value: string, fallback = "attachment") => {
    const decoded = (() => {
        try {
            return decodeURIComponent(value)
        } catch {
            return value
        }
    })()

    const cleaned = decoded
        .replace(/[?#].*$/, "")
        .replace(/[\\/:*?"<>|]/g, "-")
        .trim()

    return cleaned || fallback
}

export const inferFilenameFromUrl = (url: string) => {
    try {
        const parsed = new URL(url)
        const fromPath = parsed.pathname.split("/").pop() || ""
        return sanitizeFilename(fromPath, "attachment")
    } catch {
        const fromPath = url.split("/").pop() || ""
        return sanitizeFilename(fromPath, "attachment")
    }
}

// Moves images and attached files out of the text. Other services' exports don't mark their
// attachments, so a link only counts as a file when its name or address has a file type.
// `allLinksAreFiles` is for text known to hold nothing but attachments.
export const stripAttachmentMarkup = (content: string, { allLinksAreFiles = false } = {}) => {
    const attachments: ParsedAttachmentReference[] = []

    const withoutImages = replaceOutsideFences(content, IMAGE_ATTACHMENT_REGEX, (_, alt, url) => {
        const normalizedUrl = url.replace(/\s+/g, "")
        const filename = sanitizeFilename(alt || inferFilenameFromUrl(normalizedUrl), "image")
        attachments.push({
            type: "image",
            url: normalizedUrl,
            filename
        })
        return ""
    })

    const withoutFiles = replaceOutsideFences(
        withoutImages,
        FILE_ATTACHMENT_REGEX,
        (match, label, url) => {
            const normalizedUrl = url.replace(/\s+/g, "")
            const urlFilename = inferFilenameFromUrl(normalizedUrl)
            const isFile =
                allLinksAreFiles ||
                isSupportedFile(label) ||
                isDocumentExtension(urlFilename) ||
                /\.pdf$/i.test(urlFilename)
            if (!isFile) return match

            const filename = sanitizeFilename(
                label || inferFilenameFromUrl(normalizedUrl),
                "attachment"
            )
            attachments.push({
                type: "file",
                url: normalizedUrl,
                filename
            })
            return ""
        }
    )

    return {
        text: normalizeSpacing(withoutFiles),
        attachments
    }
}

const extensionFromMimeType = (mimeType?: string) => {
    if (!mimeType) return undefined
    return MIME_EXTENSION_MAP[mimeType.toLowerCase()]
}

export const ensureAttachmentFilename = ({
    fileNameHint,
    url,
    mimeType
}: {
    fileNameHint: string
    url: string
    mimeType?: string
}) => {
    const hint = sanitizeFilename(fileNameHint, "attachment")
    if (getExtension(hint)) {
        return hint
    }

    const fromUrl = inferFilenameFromUrl(url)
    if (getExtension(fromUrl)) {
        return sanitizeFilename(fromUrl, hint)
    }

    const extension = extensionFromMimeType(mimeType)
    if (extension) {
        return `${hint}${extension}`
    }

    return `${hint}.bin`
}
