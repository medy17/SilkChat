import {
    PROMPT_HIGHLIGHT_CATEGORY_MAP,
    type PromptHighlightCategory,
    isPromptHighlightCategory
} from "./image_prompt_highlights"

// Shared by the prompt tools: ranges and edits in prompt positions, client-sent spans, and the
// [[n: text]] marking the span tools and the issue check send to the model.

export type ImagePromptRange = { from: number; to: number }

// A text change in original-prompt positions.
export type ImagePromptEdit = ImagePromptRange & { text: string }

export type ImagePromptSpanInput = ImagePromptRange & { category: PromptHighlightCategory }

export type ImagePromptSpanError = "invalid_span" | "overlapping_spans" | "too_many_spans"

export type ImagePromptSpanValidation =
    | { spans: ImagePromptSpanInput[] }
    | { error: ImagePromptSpanError }

export const isValidPromptRange = (prompt: string, range: ImagePromptRange) =>
    Number.isInteger(range.from) &&
    Number.isInteger(range.to) &&
    range.from >= 0 &&
    range.to <= prompt.length &&
    range.to > range.from

// Checks client-sent spans against the prompt and orders them by position.
export const validatePromptSpans = (
    prompt: string,
    spans: readonly ImagePromptSpanInput[],
    maxSpans: number
): ImagePromptSpanValidation => {
    if (spans.length > maxSpans) return { error: "too_many_spans" }
    const sorted = [...spans].sort((left, right) => left.from - right.from)
    for (const [index, span] of sorted.entries()) {
        if (
            !isValidPromptRange(prompt, span) ||
            !prompt.slice(span.from, span.to).trim() ||
            !isPromptHighlightCategory(span.category)
        ) {
            return { error: "invalid_span" }
        }
        if (index > 0 && sorted[index - 1].to > span.from) return { error: "overlapping_spans" }
    }
    return { spans: sorted }
}

// Wraps each span as [[n: text]] (n from 1, in position order) and lists its category.
export const buildMarkedSpanPrompt = (prompt: string, spans: readonly ImagePromptSpanInput[]) => {
    if (spans.length === 0) return prompt
    let marked = ""
    let cursor = 0
    for (const [index, span] of spans.entries()) {
        marked += `${prompt.slice(cursor, span.from)}[[${index + 1}: ${prompt.slice(span.from, span.to)}]]`
        cursor = span.to
    }
    marked += prompt.slice(cursor)
    const legend = spans
        .map((span, index) => {
            const category = PROMPT_HIGHLIGHT_CATEGORY_MAP[span.category]
            return `${index + 1}: ${category.label} (${category.description})`
        })
        .join("\n")
    return `Prompt:\n${marked}\n\nSpans:\n${legend}`
}
