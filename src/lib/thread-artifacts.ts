import type { ArtifactLanguage } from "@/components/artifact-preview-shared"
import { isLargePasteMediaType } from "@/lib/attachment-tile"
import {
    type NativeChart,
    getNativeChartFromToolOutput,
    nativeChartSchema
} from "@/lib/native-chart"
import {
    type NativeNetwork,
    getNativeNetworkFromToolOutput,
    nativeNetworkSchema
} from "@/lib/native-network"
import { SILK_APP_LANGUAGE } from "@/lib/silk-app/protocol"
import type { UIMessage } from "ai"

export type ThreadFileArtifact = {
    id: string
    kind: "file"
    title: string
    messageId: string
    url: string
    storageKey?: string
    mediaType?: string
    size?: number
}

export type ThreadCodeArtifact = {
    id: string
    kind: "code-artifact"
    title: string
    messageId: string
    language: Extract<ArtifactLanguage, "mermaid" | "html" | "react" | "jsx" | "tsx">
    code: string
}

export type ThreadSilkAppArtifact = {
    id: string
    kind: "silk-app"
    title: string
    messageId: string
    code: string
}

export type ThreadChartArtifact = {
    id: string
    kind: "chart"
    title: string
    messageId: string
    chart: NativeChart
}

export type ThreadNetworkArtifact = {
    id: string
    kind: "network"
    title: string
    messageId: string
    network: NativeNetwork
}

export type ThreadArtifact =
    | ThreadFileArtifact
    | ThreadCodeArtifact
    | ThreadSilkAppArtifact
    | ThreadChartArtifact
    | ThreadNetworkArtifact

type UnknownRecord = Record<string, unknown>

const isRecord = (value: unknown): value is UnknownRecord =>
    typeof value === "object" && value !== null && !Array.isArray(value)

const asNonEmptyString = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined

const extractCanonicalFileKey = (value: string): string | undefined => {
    const trimmed = value.trim()
    if (!trimmed || trimmed.startsWith("data:")) return undefined

    if (
        !trimmed.startsWith("http://") &&
        !trimmed.startsWith("https://") &&
        !trimmed.startsWith("/")
    ) {
        return trimmed.replace(/^\/+/, "")
    }

    try {
        const parsed = new URL(trimmed, "https://silkchat.local")
        const queryKey = parsed.searchParams.get("key")
        if (queryKey) return decodeURIComponent(queryKey).replace(/^\/+/, "")

        const pathname = decodeURIComponent(parsed.pathname).replace(/^\/+/, "")
        if (
            pathname.startsWith("code-artifacts/") ||
            pathname.startsWith("attachments/") ||
            pathname.startsWith("generated-images/")
        ) {
            return pathname
        }
        return undefined
    } catch {
        return undefined
    }
}

const inferFileNameFromUrl = (url: string) => {
    if (url.startsWith("data:")) return "Inline file"

    const key = extractCanonicalFileKey(url)
    const rawSegment = (key ?? url.split("?")[0] ?? "").split("/").pop() ?? ""
    if (!rawSegment) return "File"

    // Code-execution artifacts look like `<timestamp>-<uuid>-<filename>`
    const artifactPrefixMatch = /^\d{10,}-[0-9a-fA-F-]{36}-(.+)$/.exec(rawSegment)
    if (artifactPrefixMatch?.[1]) return artifactPrefixMatch[1]

    // Uploaded attachments may also carry a leading `<timestamp>-<uuid>-` prefix.
    return rawSegment.length > 51 && rawSegment[13] === "-" ? rawSegment.slice(51) : rawSegment
}

const inferImageExtension = (reference: string) => {
    const clean = reference.split("?")[0]?.toLowerCase() ?? ""
    if (clean.endsWith(".jpg") || clean.endsWith(".jpeg"))
        return { ext: ".jpg", mime: "image/jpeg" }
    if (clean.endsWith(".webp")) return { ext: ".webp", mime: "image/webp" }
    if (clean.endsWith(".gif")) return { ext: ".gif", mime: "image/gif" }
    return { ext: ".png", mime: "image/png" }
}

const countNonEmptyLines = (value: string) =>
    value.split("\n").filter((line) => line.trim().length > 0).length

type ParsedCodeFence = {
    language: string
    code: string
}

/**
 * Extracts closed Markdown fenced code blocks from assistant prose. Unclosed
 * fences (still streaming) are ignored so partial artifacts don't flicker.
 */
export const parseClosedCodeFences = (markdown: string): ParsedCodeFence[] => {
    const fences: ParsedCodeFence[] = []
    const lines = markdown.split(/\r?\n/)
    let activeFence: {
        markerChar: string
        markerLength: number
        language: string
        lines: string[]
    } | null = null

    for (const line of lines) {
        if (!activeFence) {
            const openMatch = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`~]*)/.exec(line)
            if (!openMatch) continue
            const marker = openMatch[1]
            const language = (openMatch[2] ?? "").trim().toLowerCase()
            activeFence = {
                markerChar: marker[0],
                markerLength: marker.length,
                language,
                lines: []
            }
            continue
        }

        const closePattern = new RegExp(
            `^\\s{0,3}${activeFence.markerChar}{${activeFence.markerLength},}\\s*$`
        )
        if (closePattern.test(line)) {
            const code = activeFence.lines.join("\n")
            if (code.trim()) {
                fences.push({ language: activeFence.language, code })
            }
            activeFence = null
        } else {
            activeFence.lines.push(line)
        }
    }

    return fences
}

const inferMermaidTitle = (code: string) => {
    const firstLine = code
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0 && !line.startsWith("%%"))
    if (!firstLine) return "Mermaid Diagram"
    if (/^(flowchart|graph)\b/i.test(firstLine)) return "Flowchart"
    if (/^sequenceDiagram\b/i.test(firstLine)) return "Sequence Diagram"
    if (/^classDiagram\b/i.test(firstLine)) return "Class Diagram"
    if (/^stateDiagram/i.test(firstLine)) return "State Diagram"
    if (/^erDiagram\b/i.test(firstLine)) return "ER Diagram"
    if (/^gantt\b/i.test(firstLine)) return "Gantt Chart"
    if (/^pie\b/i.test(firstLine)) return "Pie Chart"
    if (/^mindmap\b/i.test(firstLine)) return "Mindmap"
    if (/^timeline\b/i.test(firstLine)) return "Timeline"
    return "Mermaid Diagram"
}

const inferHtmlTitle = (code: string) => {
    const titleMatch = /<title[^>]*>([^<]{1,80})<\/title>/i.exec(code)
    if (titleMatch?.[1]?.trim()) return titleMatch[1].trim()
    const headingMatch = /<h1[^>]*>([^<]{1,80})<\/h1>/i.exec(code)
    if (headingMatch?.[1]?.trim()) return headingMatch[1].trim()
    return "HTML Preview"
}

const inferReactTitle = (code: string) => {
    const fnMatch = /export\s+default\s+(?:function|class)\s+([A-Z][A-Za-z0-9_]*)/.exec(code)
    if (fnMatch?.[1]) return fnMatch[1]
    const constMatch = /(?:const|function)\s+([A-Z][A-Za-z0-9_]*)\s*(?:=|\()/.exec(code)
    if (constMatch?.[1]) return constMatch[1]
    return "React Component"
}

const inferSilkAppTitle = (code: string) => {
    const headingMatch = /<h1[^>]*>([^<{]{1,80})<\/h1>/i.exec(code)
    if (headingMatch?.[1]?.trim()) return headingMatch[1].trim()
    const titlePropMatch = /title=["']([^"']{1,80})["']/.exec(code)
    if (titlePropMatch?.[1]?.trim()) return titlePropMatch[1].trim()
    const fnMatch = /export\s+default\s+function\s+([A-Z][A-Za-z0-9_]*)/.exec(code)
    if (fnMatch?.[1] && fnMatch[1] !== "App") return fnMatch[1]
    return "Interactive App"
}

const isStandaloneHtmlArtifact = (code: string) => {
    const trimmed = code.trim()
    if (!trimmed) return false
    if (
        /<!doctype\s+html/i.test(trimmed) ||
        /<html[\s>]/i.test(trimmed) ||
        /<body[\s>]/i.test(trimmed)
    ) {
        return true
    }
    const hasMarkup = /<[a-z][\w-]*[\s>]/i.test(trimmed)
    return hasMarkup && (countNonEmptyLines(trimmed) >= 15 || trimmed.length >= 400)
}

const isRunnableReactArtifact = (code: string) => {
    const trimmed = code.trim()
    if (!trimmed) return false
    return /\bexport\s+default\b/.test(trimmed) && countNonEmptyLines(trimmed) >= 15
}

const FILE_ARTIFACT_TOOLS = new Set(["tool-execute_code", "tool-execute_math", "tool-computer_run"])

export const extractThreadArtifacts = (
    messages: ReadonlyArray<Pick<UIMessage, "id" | "role" | "parts">>,
    { includeAttachments = true } = {}
): ThreadArtifact[] => {
    const items: ThreadArtifact[] = []
    const fileIndexByKey = new Map<string, number>()
    const seenToolIds = new Set<string>()
    const seenCodeFingerprints = new Set<string>()

    const upsertFile = (candidate: {
        messageId: string
        url: string
        storageKey?: string
        filename?: string
        mediaType?: string
        size?: number
        hasExplicitFilename: boolean
    }) => {
        // A shared snapshot can contain the same attachment in tool output and file parts.
        if (!includeAttachments) return
        const canonicalKey = candidate.storageKey ?? extractCanonicalFileKey(candidate.url)
        const dedupeKey = canonicalKey ?? candidate.url
        if (!dedupeKey) return

        const existingIndex = fileIndexByKey.get(dedupeKey)
        const resolvedTitle = candidate.filename || inferFileNameFromUrl(candidate.url)

        if (existingIndex !== undefined) {
            const existing = items[existingIndex]
            if (existing?.kind === "file") {
                items[existingIndex] = {
                    ...existing,
                    title:
                        candidate.hasExplicitFilename && candidate.filename
                            ? candidate.filename
                            : existing.title,
                    storageKey: existing.storageKey ?? canonicalKey,
                    mediaType:
                        candidate.mediaType && candidate.mediaType !== "application/octet-stream"
                            ? candidate.mediaType
                            : existing.mediaType,
                    size: candidate.size ?? existing.size,
                    url: existing.url || candidate.url
                }
            }
            return
        }

        const item: ThreadFileArtifact = {
            id: `file:${dedupeKey}`,
            kind: "file",
            title: resolvedTitle,
            messageId: candidate.messageId,
            url: candidate.url,
            storageKey: canonicalKey,
            mediaType: candidate.mediaType,
            size: candidate.size
        }
        fileIndexByKey.set(dedupeKey, items.length)
        items.push(item)
    }

    for (const message of messages) {
        if (message.role !== "assistant" || !Array.isArray(message.parts)) continue

        let fenceIndex = 0
        for (const part of message.parts) {
            if (!part || typeof part !== "object") continue

            // 1. Delivered files from one-off sandboxes and Silky's Computer
            if (FILE_ARTIFACT_TOOLS.has(part.type)) {
                const invocation = part as { output?: unknown }
                if (isRecord(invocation.output) && Array.isArray(invocation.output.artifacts)) {
                    for (const rawArtifact of invocation.output.artifacts) {
                        if (!isRecord(rawArtifact)) continue
                        const key = asNonEmptyString(rawArtifact.key)
                        const rawUrl = asNonEmptyString(rawArtifact.url)
                        const url = rawUrl ?? (key ? `/r2?key=${key}` : undefined)
                        if (!url) continue
                        const filename = asNonEmptyString(rawArtifact.filename)
                        upsertFile({
                            messageId: message.id,
                            url,
                            storageKey: key,
                            filename,
                            mediaType: asNonEmptyString(rawArtifact.mediaType),
                            size:
                                typeof rawArtifact.size === "number" &&
                                Number.isFinite(rawArtifact.size)
                                    ? rawArtifact.size
                                    : undefined,
                            hasExplicitFilename: Boolean(filename)
                        })
                    }
                }
                continue
            }

            // 2. Direct file parts attached to assistant replies (dedupes against tool outputs above)
            if (part.type === "file") {
                const filePart = part as { url?: unknown; filename?: unknown; mediaType?: unknown }
                const url = asNonEmptyString(filePart.url)
                const mediaType = asNonEmptyString(filePart.mediaType)
                if (!url || isLargePasteMediaType(mediaType)) continue
                const filename = asNonEmptyString(filePart.filename)
                upsertFile({
                    messageId: message.id,
                    url,
                    filename,
                    mediaType,
                    hasExplicitFilename: Boolean(filename)
                })
                continue
            }

            // 3. Generated images (prepared SilkScreen cards & legacy image_generation)
            if (
                part.type === "tool-prepareImageGeneration" ||
                part.type === "tool-image_generation"
            ) {
                const invocation = part as { state?: string; output?: unknown }
                if (invocation.state !== "output-available" || !isRecord(invocation.output))
                    continue
                const assets = Array.isArray(invocation.output.assets)
                    ? invocation.output.assets
                    : []
                if (assets.length === 0) continue

                const portrait = isRecord(invocation.output.portrait)
                    ? asNonEmptyString(invocation.output.portrait.name)
                    : undefined
                const baseTitle = portrait
                    ? `Portrait · ${portrait}`
                    : (asNonEmptyString(invocation.output.title) ?? "Generated Image")

                assets.forEach((rawAsset, assetIndex) => {
                    if (!isRecord(rawAsset)) return
                    const storageKey = asNonEmptyString(rawAsset.storageKey)
                    const imageUrl = asNonEmptyString(rawAsset.imageUrl)
                    const reference = storageKey ?? imageUrl
                    if (!reference) return
                    const { ext, mime } = inferImageExtension(reference)
                    const label = assets.length > 1 ? `${baseTitle} (${assetIndex + 1})` : baseTitle
                    const filename = /\.[a-z0-9]{2,5}$/i.test(label) ? label : `${label}${ext}`
                    upsertFile({
                        messageId: message.id,
                        url: imageUrl ?? `/r2?key=${storageKey}`,
                        storageKey: storageKey ?? extractCanonicalFileKey(reference),
                        filename,
                        mediaType: mime,
                        hasExplicitFilename: true
                    })
                })
                continue
            }

            // 4. Native charts
            if (part.type === "tool-render_chart") {
                const invocation = part as {
                    toolCallId?: string
                    state?: string
                    input?: unknown
                    output?: unknown
                }
                if (
                    invocation.state === "input-streaming" ||
                    invocation.state === "input-available"
                ) {
                    continue
                }
                const parsedInput = nativeChartSchema.safeParse(invocation.input)
                const chart =
                    getNativeChartFromToolOutput(invocation.output) ??
                    (parsedInput.success ? parsedInput.data : null)
                if (!chart) continue

                const id = `chart:${invocation.toolCallId ?? `${message.id}:${items.length}`}`
                if (seenToolIds.has(id)) continue
                seenToolIds.add(id)

                items.push({
                    id,
                    kind: "chart",
                    title: chart.title.trim() || "Chart",
                    messageId: message.id,
                    chart
                })
                continue
            }

            // 5. Native networks
            if (part.type === "tool-render_network") {
                const invocation = part as {
                    toolCallId?: string
                    state?: string
                    input?: unknown
                    output?: unknown
                }
                if (
                    invocation.state === "input-streaming" ||
                    invocation.state === "input-available"
                ) {
                    continue
                }
                const parsedInput = nativeNetworkSchema.safeParse(invocation.input)
                const network =
                    getNativeNetworkFromToolOutput(invocation.output) ??
                    (parsedInput.success ? parsedInput.data : null)
                if (!network) continue

                const id = `network:${invocation.toolCallId ?? `${message.id}:${items.length}`}`
                if (seenToolIds.has(id)) continue
                seenToolIds.add(id)

                items.push({
                    id,
                    kind: "network",
                    title: network.title.trim() || "Network",
                    messageId: message.id,
                    network
                })
                continue
            }

            // 6. Explicit previewable generated blocks in assistant text (never incidental snippets)
            if (
                part.type === "text" &&
                typeof part.text === "string" &&
                (part.text.includes("```") || part.text.includes("~~~"))
            ) {
                const fences = parseClosedCodeFences(part.text)
                for (const fence of fences) {
                    const currentFenceIndex = fenceIndex
                    fenceIndex += 1

                    if (fence.language === SILK_APP_LANGUAGE) {
                        const fingerprint = `silk-app:${message.id}:${fence.code}`
                        if (seenCodeFingerprints.has(fingerprint)) continue
                        seenCodeFingerprints.add(fingerprint)
                        items.push({
                            id: `silk-app:${message.id}:${currentFenceIndex}`,
                            kind: "silk-app",
                            title: inferSilkAppTitle(fence.code),
                            messageId: message.id,
                            code: fence.code
                        })
                        continue
                    }

                    if (fence.language === "mermaid") {
                        const fingerprint = `mermaid:${message.id}:${fence.code}`
                        if (seenCodeFingerprints.has(fingerprint)) continue
                        seenCodeFingerprints.add(fingerprint)
                        items.push({
                            id: `code:${message.id}:${currentFenceIndex}`,
                            kind: "code-artifact",
                            title: inferMermaidTitle(fence.code),
                            messageId: message.id,
                            language: "mermaid",
                            code: fence.code
                        })
                        continue
                    }

                    if (fence.language === "html" && isStandaloneHtmlArtifact(fence.code)) {
                        const fingerprint = `html:${message.id}:${fence.code}`
                        if (seenCodeFingerprints.has(fingerprint)) continue
                        seenCodeFingerprints.add(fingerprint)
                        items.push({
                            id: `code:${message.id}:${currentFenceIndex}`,
                            kind: "code-artifact",
                            title: inferHtmlTitle(fence.code),
                            messageId: message.id,
                            language: "html",
                            code: fence.code
                        })
                        continue
                    }

                    if (
                        (fence.language === "react" ||
                            fence.language === "jsx" ||
                            fence.language === "tsx") &&
                        isRunnableReactArtifact(fence.code)
                    ) {
                        const fingerprint = `${fence.language}:${message.id}:${fence.code}`
                        if (seenCodeFingerprints.has(fingerprint)) continue
                        seenCodeFingerprints.add(fingerprint)
                        items.push({
                            id: `code:${message.id}:${currentFenceIndex}`,
                            kind: "code-artifact",
                            title: inferReactTitle(fence.code),
                            messageId: message.id,
                            language: fence.language,
                            code: fence.code
                        })
                    }
                }
            }
        }
    }

    return items
}
