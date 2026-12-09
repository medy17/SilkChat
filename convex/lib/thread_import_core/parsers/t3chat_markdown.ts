import { z } from "zod"
import { maskMarkdownFences, replaceOutsideFences } from "@/lib/markdown-scan"
import { parseRoleplayPortraits } from "@/lib/roleplay-portraits"
import {
    ATTACHMENTS_MARKER,
    MESSAGE_HEADING_PATTERN,
    THREAD_EXPORT_FORMAT
} from "@/lib/thread-export-format"
import {
    extractLeadingFrontmatter,
    mapRoleHeaderToRole,
    normalizeSpacing,
    normalizeTitle,
    parseImportTimestamp,
    stripAttachmentMarkup
} from "../shared"
import type { ParsedThreadImportDocument } from "../types"

// T3 Chat puts reasoning in a <details> and a --- before and after every message. Other
// collapsible sections and dividers are part of the message.
const REASONING_BLOCK_REGEX = /<details>\s*<summary>\s*Reasoning\s*<\/summary>[\s\S]*?<\/details>/gi
const LEADING_REASONING_REGEX = new RegExp(`^\\s*(?:${REASONING_BLOCK_REGEX.source})`)
const TRAILING_SEPARATOR_REGEX = /(?:^|\n)---$/

const readT3Section = (section: string) =>
    stripAttachmentMarkup(
        replaceOutsideFences(section, REASONING_BLOCK_REGEX, () => "")
            .trim()
            .replace(TRAILING_SEPARATOR_REGEX, "")
    )

const followsSeparator = (markdown: string, index: number) =>
    /(?:^|\n)---\s*$/.test(markdown.slice(Math.max(0, index - 20), index))

// SilkChat's own exports put reasoning first and mark where the attachments start, so the text
// between them is kept exactly.
const readSilkChatSection = (rawSection: string) => {
    const section = rawSection.replace(LEADING_REASONING_REGEX, "")
    const markerIndex = maskMarkdownFences(section).lastIndexOf(ATTACHMENTS_MARKER)
    if (markerIndex === -1) return { text: normalizeSpacing(section), attachments: [] }

    const { text, attachments } = stripAttachmentMarkup(
        section.slice(markerIndex + ATTACHMENTS_MARKER.length),
        { allLinksAreFiles: true }
    )
    return {
        text: [normalizeSpacing(section.slice(0, markerIndex)), text].filter(Boolean).join("\n\n"),
        attachments
    }
}

const T3HeaderSchema = z.object({
    roleHeader: z.string().min(1),
    modelName: z.string().optional()
})

const PersonaSnapshotSchema = z.object({
    source: z.enum(["builtin", "user"]),
    sourceId: z.string().min(1),
    name: z.string().min(1),
    shortName: z.string().optional(),
    description: z.string(),
    instructions: z.string(),
    defaultModelId: z.string(),
    conversationStarters: z.array(z.string()),
    roleplayFormat: z.boolean().optional(),
    avatarKind: z.enum(["builtin", "r2"]).optional(),
    avatarValue: z.string().optional(),
    avatarMimeType: z.string().optional(),
    knowledgeDocs: z.array(
        z.object({
            fileName: z.string(),
            tokenCount: z.number()
        })
    ),
    compiledPrompt: z.string(),
    promptTokenEstimate: z.number()
})

const parsePersonaSnapshot = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return undefined

    try {
        const parsed = PersonaSnapshotSchema.safeParse(JSON.parse(value))
        return parsed.success ? parsed.data : undefined
    } catch {
        return undefined
    }
}

const extractTitle = (markdown: string) => {
    const headingMatch = markdown.match(/^#\s+(.+)$/m)
    if (headingMatch?.[1]) {
        const heading = normalizeTitle(headingMatch[1])
        if (heading) return heading
    }

    const firstNonEmptyLine = markdown
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0)

    return normalizeTitle(firstNonEmptyLine || "Imported Chat") || "Imported Chat"
}

export const tryParseT3ChatMarkdown = (markdown: string): ParsedThreadImportDocument | null => {
    const { body, frontmatter } = extractLeadingFrontmatter(markdown)
    const normalizedMarkdown = body.replace(/\r\n/g, "\n")
    const isSilkChatExport = frontmatter.format === THREAD_EXPORT_FORMAT
    // Our exports close every fence, so a heading inside one is an example. Elsewhere a reply that
    // stopped mid-code leaves its fence open, and masking would swallow the messages after it.
    const headingMatches = Array.from(
        (isSilkChatExport ? maskMarkdownFences(normalizedMarkdown) : normalizedMarkdown).matchAll(
            MESSAGE_HEADING_PATTERN
        )
    )

    if (headingMatches.length === 0) {
        return null
    }

    // When the first message follows a separator they all do, so any other heading is content.
    const sectionMatches =
        !isSilkChatExport && followsSeparator(normalizedMarkdown, headingMatches[0].index)
            ? headingMatches.filter((match) => followsSeparator(normalizedMarkdown, match.index))
            : headingMatches

    const parseWarnings: string[] = []
    const title = extractTitle(normalizedMarkdown)
    const messages: ParsedThreadImportDocument["messages"] = []

    for (let index = 0; index < sectionMatches.length; index += 1) {
        const match = sectionMatches[index]
        const nextMatch = sectionMatches[index + 1]
        const parsedHeader = T3HeaderSchema.safeParse({
            roleHeader: match[1],
            modelName: match[2]?.trim() || undefined
        })

        if (!parsedHeader.success) {
            parseWarnings.push("Skipped a malformed message heading in markdown export")
            continue
        }

        const start = (match.index || 0) + match[0].length
        const end = nextMatch?.index ?? normalizedMarkdown.length

        const section = normalizedMarkdown.slice(start, end)
        const extracted = isSilkChatExport ? readSilkChatSection(section) : readT3Section(section)
        if (!extracted.text && extracted.attachments.length === 0) {
            continue
        }

        messages.push({
            role: mapRoleHeaderToRole(parsedHeader.data.roleHeader),
            text: extracted.text,
            attachments: extracted.attachments,
            metadata: parsedHeader.data.modelName
                ? { modelName: parsedHeader.data.modelName }
                : undefined
        })
    }

    if (messages.length === 0) {
        return null
    }

    const titleFromFrontmatter =
        typeof frontmatter.title === "string" ? normalizeTitle(frontmatter.title) : ""
    const sourceCreatedAt = parseImportTimestamp(frontmatter.created_at ?? frontmatter.createdAt)
    const sourceUpdatedAt = parseImportTimestamp(frontmatter.updated_at ?? frontmatter.updatedAt)
    const conversationId =
        typeof frontmatter.thread_id === "string"
            ? frontmatter.thread_id
            : typeof frontmatter.id === "string"
              ? frontmatter.id
              : undefined
    const personaSnapshot = parsePersonaSnapshot(frontmatter.persona_snapshot)

    if (frontmatter.persona_snapshot && !personaSnapshot) {
        parseWarnings.push("Skipped malformed Persona metadata from markdown export")
    }

    return {
        title: titleFromFrontmatter || normalizeTitle(title) || "Imported Chat",
        messages,
        parseWarnings,
        ...(personaSnapshot ? { personaSnapshot } : {}),
        ...(frontmatter.roleplay_portraits
            ? { roleplayPortraits: parseRoleplayPortraits(frontmatter.roleplay_portraits) }
            : {}),
        source: {
            service: "t3chat",
            format: "markdown",
            conversationId,
            createdAt: sourceCreatedAt,
            updatedAt: sourceUpdatedAt ?? sourceCreatedAt
        }
    }
}

export const parseT3ChatMarkdown = (markdown: string): ParsedThreadImportDocument => {
    const parsed = tryParseT3ChatMarkdown(markdown)
    if (parsed) return parsed

    const fallbackText = normalizeSpacing(markdown)
    return {
        title: extractTitle(markdown),
        messages: fallbackText
            ? [
                  {
                      role: "user",
                      text: fallbackText,
                      attachments: []
                  }
              ]
            : [],
        parseWarnings: fallbackText
            ? [
                  "Markdown does not match strict T3 format; imported as a single user message fallback"
              ]
            : ["No conversation content found"],
        source: {
            service: "t3chat",
            format: "markdown"
        }
    }
}
