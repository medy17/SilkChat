import { z } from "zod"
import type { ImagePromptRange } from "./image_prompt_spans"

// The single list of categories. Descriptions go into the tagger prompt word for word (they
// were tuned against live output) and into the span legend the rewrite tools see.
export const PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS = [
    {
        id: "subject",
        label: "Subject / Body",
        shortLabel: "Subject",
        description:
            "people, creatures, faces, hair, age, build, skin, physical traits, focal objects"
    },
    {
        id: "clothing",
        label: "Clothing",
        shortLabel: "Clothing",
        description: "outfits, garments, fabrics, shoes, accessories, jewelry, items worn"
    },
    {
        id: "pose",
        label: "Pose & Action",
        shortLabel: "Pose",
        description: "actions, posture, gestures, gaze, facial expressions"
    },
    {
        id: "place",
        label: "Place",
        shortLabel: "Place",
        description:
            "locations, settings, environments, backgrounds, interiors, landscapes, architecture"
    },
    {
        id: "time_lighting",
        label: "Time & Lighting",
        shortLabel: "Lighting",
        description: "time of day, weather, light sources, shadows, atmosphere, color temperature"
    },
    {
        id: "camera",
        label: "Camera",
        shortLabel: "Camera",
        description:
            "how the shot is framed, shot size, camera angle, lens, depth of field, focus, composition"
    },
    {
        id: "style",
        label: "Style",
        shortLabel: "Style",
        description: "artistic medium, film stock, rendering aesthetic, mood, color palette"
    },
    {
        id: "format",
        label: "Format",
        shortLabel: "Format",
        description:
            "how the finished image is presented as an object rather than what it shows: picture frames, borders, mats, multi-panel spreads, diptychs, collages, contact sheets, instant-photo or print formats, mounting"
    }
] as const

export type PromptHighlightCategoryDefinition =
    (typeof PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS)[number]
export type PromptHighlightCategory = PromptHighlightCategoryDefinition["id"]

export const PROMPT_HIGHLIGHT_CATEGORIES = PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS.map(
    (definition) => definition.id
) as [PromptHighlightCategory, ...PromptHighlightCategory[]]

export const PROMPT_HIGHLIGHT_CATEGORY_MAP: Record<
    PromptHighlightCategory,
    PromptHighlightCategoryDefinition
> = Object.fromEntries(
    PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS.map((definition) => [definition.id, definition])
) as Record<PromptHighlightCategory, PromptHighlightCategoryDefinition>

const VALID_CATEGORY_SET = new Set<string>(PROMPT_HIGHLIGHT_CATEGORIES)

export const isPromptHighlightCategory = (value: unknown): value is PromptHighlightCategory =>
    typeof value === "string" && VALID_CATEGORY_SET.has(value)

export type RawPromptHighlightSpan = {
    text: string
    category: PromptHighlightCategory
    // Likely to trip an image provider's safety filter.
    risky?: boolean
}

export type PromptHighlightSpan = {
    from: number
    to: number
    text: string
    category: PromptHighlightCategory
    risky?: boolean
}

export type PromptHighlightCategorySummary = PromptHighlightCategoryDefinition & {
    count: number
    spans: PromptHighlightSpan[]
}

export const IMAGE_PROMPT_HIGHLIGHT_MIN_CHARS = 3
export const IMAGE_PROMPT_HIGHLIGHT_MAX_CHARS = 4_000

// Categories, span rules, and the safety review.
const IMAGE_PROMPT_TAGGING_RULES = `Categories:
${PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS.map(
    (category) => `- ${category.id}: ${category.description}`
).join("\n")}

Rules:
1. Return ONLY verbatim substrings copied directly from the prompt, in order of appearance.
2. Keep spans concise and granular — split mixed clauses so each category gets its own phrase (e.g. "tall woman" -> subject, "red trench coat" -> clothing, "rainy Tokyo alley" -> place, "at midnight" -> time_lighting).
3. Skip filler words, glue prepositions, or punctuation unless they belong naturally inside a phrase.
4. Do not overlap spans and do not invent or rewrite any text.
5. Tag stated absences and exclusions too (e.g. "no shoes" -> clothing), under the category of what they exclude.
6. Return an empty spans list if nothing meaningful matches.

Safety review. Before tagging, read the whole prompt the way a mainstream image provider's safety filter would, and decide whether it would likely refuse or blur the image. Filters judge the combination, not single words: an outfit that is fine alone can become a refusal next to a suggestive pose, a body-focused camera angle, or missing clothing. Weigh nudity and sexual content, sexualized framing of a body, graphic violence or injury, identifiable real people, and named fictional characters, including whether that person or character is, or is commonly depicted as, a minor. Give this judgement as safety: likely is true or false, and reason is one short sentence.

If safety.likely is true, set risky to true on the smallest set of spans whose rewrite would make the prompt pass. Those can be names, poses, camera angles, and stated absences as well as clothing. Spans that are neutral on their own and stay neutral in this prompt (hair, makeup, lighting, film look) are not risky. If safety.likely is false, every span has risky set to false. Ordinary clothing, bodies, poses, and romance in a prompt that would pass are not risky.`

export const IMAGE_PROMPT_HIGHLIGHT_SYSTEM_PROMPT = `You segment image-generation prompts into semantic highlight spans so a user can quickly jump to and edit specific parts of their prompt.

${IMAGE_PROMPT_TAGGING_RULES}`

// The safety judgement comes before the spans so the model weighs the whole prompt first.
export const promptHighlightOutputFields = {
    safety: z.object({ reason: z.string(), likely: z.boolean() }),
    spans: z.array(
        z.object({
            text: z.string(),
            category: z.enum(PROMPT_HIGHLIGHT_CATEGORIES),
            risky: z.boolean()
        })
    )
}

// Aligns tagger output onto `prompt`. Flags only count when the whole prompt was judged likely
// to be refused.
export const finalizePromptHighlightOutput = (
    prompt: string,
    output: unknown
): PromptHighlightSpan[] | null => {
    // An object without a spans list is unusable output, not an untagged prompt.
    if (!output || typeof output !== "object") return null
    if (!Array.isArray((output as { spans?: unknown }).spans)) return null
    const likely = (output as { safety?: { likely?: unknown } }).safety?.likely === true
    const raw = readPromptHighlightSpans(output).map((span) =>
        likely ? span : { text: span.text, category: span.category }
    )
    return alignPromptHighlightSpans(prompt, raw)
}

const overlapsExisting = (occupied: readonly ImagePromptRange[], from: number, to: number) =>
    occupied.some((range) => from < range.to && to > range.from)

const findNonOverlappingIndex = (
    haystack: string,
    needle: string,
    startIndex: number,
    occupied: readonly ImagePromptRange[]
): number => {
    let searchFrom = Math.max(0, startIndex)
    while (searchFrom <= haystack.length - needle.length) {
        const index = haystack.indexOf(needle, searchFrom)
        if (index === -1) return -1
        const end = index + needle.length
        if (!overlapsExisting(occupied, index, end)) {
            return index
        }
        searchFrom = index + 1
    }
    return -1
}

/**
 * Aligns verbatim substring spans returned by an LLM onto exact, sorted, non-overlapping
 * character offsets `[from, to)` in `prompt`. Unmatched or overlapping hallucinations are
 * dropped so decorations never drift or corrupt the document.
 */
export const alignPromptHighlightSpans = (
    prompt: string,
    rawSpans: readonly RawPromptHighlightSpan[]
): PromptHighlightSpan[] => {
    if (!prompt || rawSpans.length === 0) return []

    const lowerPrompt = prompt.toLowerCase()
    const resolved: PromptHighlightSpan[] = []
    let cursor = 0

    for (const rawSpan of rawSpans) {
        if (!isPromptHighlightCategory(rawSpan.category)) continue
        const trimmed = rawSpan.text.trim()
        if (!trimmed) continue

        const lowerTrimmed = trimmed.toLowerCase()

        let matchStart = findNonOverlappingIndex(prompt, trimmed, cursor, resolved)
        if (matchStart === -1) {
            matchStart = findNonOverlappingIndex(lowerPrompt, lowerTrimmed, cursor, resolved)
        }
        if (matchStart === -1 && cursor > 0) {
            matchStart = findNonOverlappingIndex(prompt, trimmed, 0, resolved)
        }
        if (matchStart === -1 && cursor > 0) {
            matchStart = findNonOverlappingIndex(lowerPrompt, lowerTrimmed, 0, resolved)
        }
        if (matchStart === -1) continue

        const matchEnd = matchStart + trimmed.length
        resolved.push({
            from: matchStart,
            to: matchEnd,
            text: prompt.slice(matchStart, matchEnd),
            category: rawSpan.category,
            ...(rawSpan.risky ? { risky: true } : {})
        })
        if (matchEnd > cursor) {
            cursor = matchEnd
        }
    }

    return resolved.sort((left, right) => left.from - right.from)
}

// Parses model text that should be a JSON object but may be fenced or wrapped in prose.
export const parseLooseJson = (rawText: string): unknown => {
    const unwrapped = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim()
    if (!unwrapped) return null

    try {
        return JSON.parse(unwrapped)
    } catch {
        const firstBrace = unwrapped.indexOf("{")
        const lastBrace = unwrapped.lastIndexOf("}")
        if (firstBrace === -1 || lastBrace <= firstBrace) return null
        try {
            return JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1))
        } catch {
            return null
        }
    }
}

// Reads `{ spans: [...] }` or a bare array, skipping invalid entries.
export const readPromptHighlightSpans = (parsed: unknown): RawPromptHighlightSpan[] => {
    const candidates = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { spans?: unknown }).spans)
          ? (parsed as { spans: unknown[] }).spans
          : []

    const spans: RawPromptHighlightSpan[] = []
    for (const item of candidates) {
        if (!item || typeof item !== "object") continue
        const { text, category, risky } = item as {
            text?: unknown
            category?: unknown
            risky?: unknown
        }
        if (typeof text !== "string" || !isPromptHighlightCategory(category)) continue
        const normalized = text.trim()
        if (!normalized) continue
        spans.push({ text: normalized, category, ...(risky === true ? { risky: true } : {}) })
    }
    return spans
}

/**
 * Groups resolved spans by category in canonical display order, omitting empty categories.
 */
export const getPromptHighlightCategorySummaries = (
    spans: readonly PromptHighlightSpan[]
): PromptHighlightCategorySummary[] => {
    const byCategory = new Map<PromptHighlightCategory, PromptHighlightSpan[]>()
    for (const span of spans) {
        const list = byCategory.get(span.category)
        if (list) {
            list.push(span)
        } else {
            byCategory.set(span.category, [span])
        }
    }

    const summaries: PromptHighlightCategorySummary[] = []
    for (const definition of PROMPT_HIGHLIGHT_CATEGORY_DEFINITIONS) {
        const categorySpans = byCategory.get(definition.id)
        if (!categorySpans?.length) continue
        summaries.push({
            ...definition,
            count: categorySpans.length,
            spans: categorySpans
        })
    }
    return summaries
}

// A jump chip targets one category, every span flagged as risky, or every conflict/duplicate.
export type PromptHighlightJumpTarget = PromptHighlightCategory | "risky" | "issues"

/**
 * Picks the next range to jump to when the user clicks a jump chip. `ranges` are sorted.
 * - If the current selection already equals a range, advances to the next one.
 * - If the caret or partial selection sits inside a range, selects that full range.
 * - Otherwise picks the first range after the current selection, wrapping around to the first.
 */
export const getNextRange = <T extends ImagePromptRange>(
    ranges: readonly T[],
    selection: ImagePromptRange
): { range: T; index: number; total: number } | null => {
    if (ranges.length === 0) return null
    const total = ranges.length

    const exactIndex = ranges.findIndex(
        (range) => range.from === selection.from && range.to === selection.to
    )
    if (exactIndex !== -1) {
        const index = (exactIndex + 1) % total
        return { range: ranges[index], index, total }
    }

    const containingIndex = ranges.findIndex(
        (range) => selection.from >= range.from && selection.to <= range.to
    )
    if (containingIndex !== -1) {
        return { range: ranges[containingIndex], index: containingIndex, total }
    }

    const afterIndex = ranges.findIndex((range) => range.from >= selection.to)
    const index = afterIndex !== -1 ? afterIndex : 0
    return { range: ranges[index], index, total }
}

export const getNextSpanForCategory = (
    spans: readonly PromptHighlightSpan[],
    target: Exclude<PromptHighlightJumpTarget, "issues">,
    selection: ImagePromptRange
): { span: PromptHighlightSpan; index: number; total: number } | null => {
    const next = getNextRange(
        spans.filter((span) =>
            target === "risky" ? span.risky === true : span.category === target
        ),
        selection
    )
    return next ? { span: next.range, index: next.index, total: next.total } : null
}

const collapseWhitespace = (text: string) => text.trim().replace(/\s+/g, " ")

// True when two prompts differ only in how much whitespace sits where (a trailing space, a
// double space, a line break for a space). Joining or splitting words still counts as a change.
export const sameIgnoringWhitespace = (left: string, right: string) =>
    left === right || collapseWhitespace(left) === collapseWhitespace(right)

// Moves spans tagged on one text onto another that differs only in whitespace, so that text
// needs no new tagging. Null when the texts differ in anything else.
export const remapSpansAcrossWhitespace = (
    spans: readonly PromptHighlightSpan[],
    fromText: string,
    toText: string
): PromptHighlightSpan[] | null => {
    if (!sameIgnoringWhitespace(fromText, toText)) return null
    if (fromText === toText) return [...spans]
    // before[i]: how many non-space characters come before offset i of the old text.
    const before = new Array<number>(fromText.length + 1)
    let count = 0
    for (let index = 0; index <= fromText.length; index++) {
        before[index] = count
        if (index < fromText.length && /\S/.test(fromText[index])) count++
    }
    // The offset of each non-space character in the new text, in order.
    const offsets: number[] = []
    for (let index = 0; index < toText.length; index++) {
        if (/\S/.test(toText[index])) offsets.push(index)
    }
    const remapped: PromptHighlightSpan[] = []
    for (const span of spans) {
        const first = before[Math.max(0, Math.min(span.from, fromText.length))]
        const last = before[Math.max(0, Math.min(span.to, fromText.length))] - 1
        if (last < first || offsets[last] === undefined) continue
        const from = offsets[first]
        const to = offsets[last] + 1
        remapped.push({ ...span, from, to, text: toText.slice(from, to) })
    }
    return remapped
}
