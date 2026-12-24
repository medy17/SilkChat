import { z } from "zod"
import type { ImagePromptRange, ImagePromptSpanInput } from "./image_prompt_spans"

// Groups of spans that repeat one choice or make choices that cannot both hold. Found only when
// the user asks; they are never re-checked automatically.
export const IMAGE_PROMPT_ISSUE_KINDS = ["duplicate", "conflict"] as const

// The check reads every tagged span; a prompt at the length cap stays well under this.
export const IMAGE_PROMPT_ISSUE_CHECK_MAX_SPANS = 400
export type ImagePromptIssueKind = (typeof IMAGE_PROMPT_ISSUE_KINDS)[number]

export type ImagePromptIssue = {
    kind: ImagePromptIssueKind
    reason: string
    ranges: ImagePromptRange[]
}

export const imagePromptIssuesOutputSchema = z.object({
    issues: z.array(
        z.object({
            kind: z.enum(IMAGE_PROMPT_ISSUE_KINDS),
            spans: z.array(z.number()),
            reason: z.string()
        })
    )
})

export const IMAGE_PROMPT_ISSUES_SYSTEM_PROMPT = `You review prompts written for image-generation models. The prompt marks spans as [[n: text]], and a list gives each span's category.

Find groups of marked spans that an image model would have to choose between or would render redundantly:
- duplicate: two or more spans state the same visual choice again, in the same or other words.
- conflict: two or more spans make choices that cannot all hold in one image, such as two different times of day, incompatible shot sizes, or one garment described in two incompatible ways.

Spans that sit together or refine each other are not issues: a garment and its fabric, a light source and its color, a style and a medium that suits it. Different subjects can have different attributes. A single phrase is never an issue on its own. Report each group once, with the span numbers involved and a reason: one short sentence naming what clashes or repeats. The user reads the reason beside their prompt and never sees the markers or numbers, so it talks about the picture in plain words ("the head tilt is described twice"), never about spans. Return an empty issues list when there are none.`

// Maps the model's span numbers back to ranges, dropping unknown numbers and groups with fewer
// than two distinct spans.
export const finalizeImagePromptIssues = (
    output: unknown,
    spans: readonly ImagePromptSpanInput[]
): ImagePromptIssue[] | null => {
    const parsed = imagePromptIssuesOutputSchema.safeParse(output)
    if (!parsed.success) return null
    const seen = new Set<string>()
    const issues: ImagePromptIssue[] = []
    for (const issue of parsed.data.issues) {
        const numbers = [...new Set(issue.spans)].filter(
            (number) => Number.isInteger(number) && number >= 1 && number <= spans.length
        )
        if (numbers.length < 2) continue
        numbers.sort((left, right) => left - right)
        const key = numbers.join(",")
        if (seen.has(key)) continue
        seen.add(key)
        issues.push({
            kind: issue.kind,
            reason: issue.reason.trim(),
            ranges: numbers.map((number) => ({
                from: spans[number - 1].from,
                to: spans[number - 1].to
            }))
        })
    }
    return issues
}

// These come from a button with no field open to answer in, so a question would go nowhere.
const NO_QUESTIONS = "Change nothing else. If anything is unclear, make your best guess."

// The instruction that resolves an issue around the span the user keeps. It goes through
// recompose, so the other spans are reworded rather than cut ("Redhead woman" keeps "woman").
export const buildKeepIssueInstruction = (
    kind: ImagePromptIssueKind,
    keep: string,
    others: readonly string[]
) => {
    const quoted = others.map((text) => `"${text}"`).join(", ")
    return kind === "duplicate"
        ? `Keep "${keep}" exactly as written. ${quoted} repeat${others.length === 1 ? "s" : ""} it: remove the repeated part, keeping anything else those words say. ${NO_QUESTIONS}`
        : `Keep "${keep}" exactly as written. ${quoted} contradict${others.length === 1 ? "s" : ""} it: remove or reword only the contradicting part so the prompt agrees with "${keep}". ${NO_QUESTIONS}`
}

// One instruction that resolves every issue from the last check in a single recompose call.
// Repeats keep one mention; conflicts keep the side the rest of the prompt supports.
export const buildResolveIssuesInstruction = (
    issues: readonly { kind: ImagePromptIssueKind; texts: readonly string[] }[]
) => {
    const lines = issues.map((issue, index) => {
        const quoted = issue.texts.map((text) => `"${text}"`).join(" / ")
        return issue.kind === "duplicate"
            ? `${index + 1}. Repeat: ${quoted}. Keep one mention, the most specific wording, and remove the repeated part from the others while keeping anything else they say.`
            : `${index + 1}. Conflict: ${quoted}. Keep the side that agrees with more of the rest of the prompt, and remove or reword only the contradicting part of the others.`
    })
    return `Resolve every one of these issues. Each needs its own edit, and afterwards none of them may still be in the prompt:\n${lines.join("\n")}\n${NO_QUESTIONS}`
}
