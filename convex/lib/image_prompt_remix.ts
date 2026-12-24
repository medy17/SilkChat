import { z } from "zod"
import { IMAGE_PROMPT_HIGHLIGHT_MAX_CHARS } from "./image_prompt_highlights"
import {
    type ImagePromptEdit,
    type ImagePromptRange,
    type ImagePromptSpanInput,
    type ImagePromptSpanValidation,
    validatePromptSpans
} from "./image_prompt_spans"

// Whole-prompt rewrites replace everything; span rewrites replace only the marked spans;
// recompose follows a free-form instruction with exact edits.
export const IMAGE_PROMPT_REMIX_OPS = [
    "shorten",
    "lengthen",
    "riff",
    "detail",
    "soften",
    "recompose"
] as const
export type ImagePromptRemixOp = (typeof IMAGE_PROMPT_REMIX_OPS)[number]
export type ImagePromptSpanRemixOp = Extract<ImagePromptRemixOp, "riff" | "detail" | "soften">

export const isSpanRemixOp = (op: ImagePromptRemixOp): op is ImagePromptSpanRemixOp =>
    op === "riff" || op === "detail" || op === "soften"

export const IMAGE_PROMPT_REMIX_MAX_SPANS = 64
// Shorten is the way back for a prompt over the tools' limit, so it takes longer ones.
export const IMAGE_PROMPT_SHORTEN_MAX_CHARS = 16_000

// The longest prompt an op takes.
export const getImagePromptRemixMaxChars = (op: ImagePromptRemixOp) =>
    op === "shorten" ? IMAGE_PROMPT_SHORTEN_MAX_CHARS : IMAGE_PROMPT_HIGHLIGHT_MAX_CHARS
export const IMAGE_PROMPT_RIFF_OPTION_COUNT = 4
// What the Describe a change field takes.
export const IMAGE_PROMPT_TYPED_INSTRUCTION_MAX_CHARS = 1_000
// What the server takes: instructions built from issues quote the prompt, several times over
// when phrases sit in more than one issue.
export const IMAGE_PROMPT_INSTRUCTION_MAX_CHARS = 12_000

export type ImagePromptRemixResult =
    | { op: "shorten" | "lengthen"; prompt: string }
    | { op: "riff"; options: string[] }
    | { op: "detail"; text: string }
    | { op: "soften"; replacements: string[] }
    | { op: "recompose"; edits: ImagePromptEdit[]; note?: string; resetHistory?: boolean }

// Luna's word to the user about an edit: a sentence or two, usually none.
export const IMAGE_PROMPT_NOTE_MAX_CHARS = 500

// Whole-prompt rewrites think briefly; the tagger and span rewrites stay on minimal reasoning.
// Their tags come from the separate tagging pass: tagging inside the rewrite call (tested at low
// and medium effort) missed flags the tagger caught, and its safety rules made Shorten drop
// content.
export const IMAGE_PROMPT_REWRITE_REASONING_EFFORT = "low"
// Describe a change thinks longer: at low it settled the instruction but missed what follows
// from it (a sunset left in a night scene, a stance that no longer fits).
export const IMAGE_PROMPT_RECOMPOSE_REASONING_EFFORT = "medium"

export const imagePromptRemixOutputSchemas = {
    shorten: z.object({ prompt: z.string() }),
    lengthen: z.object({ prompt: z.string() }),
    riff: z.object({ options: z.array(z.string()) }),
    detail: z.object({ text: z.string() }),
    soften: z.object({
        replacements: z.array(z.object({ id: z.number(), text: z.string() }))
    }),
    // A null prompt means no changes, so it isn't written out again for nothing. Empty can't mean
    // that: it removes a selection. An empty note means none. OpenAI's strict schemas have no
    // optional fields.
    recompose: z.object({
        prompt: z.string().nullable(),
        note: z.string()
    })
} as const

const SHARED_RULES = `You edit prompts written for image-generation models. Write in the prompt's own language and register. Never add text overlays, captions, watermarks, signatures, or quality-tag spam ("masterpiece", "8k", "best quality") unless the prompt already uses them.`

// The user's paragraph breaks group the prompt (subject, setting, style); rewrites keep them.
const PARAGRAPH_RULE = `Keep the prompt's paragraph structure: a single block stays a single block, and a prompt split into paragraphs keeps the same paragraphs in the same order, each covering what it covered before. Rewrite within paragraphs, not across them, and separate them with blank lines as the original does.`

// Generators follow stated negatives well, and how strongly varies by lab, so the user's own
// negatives are kept as written rather than traded for positive description.
const EXCLUSIONS_RULE = `Keep every exclusion and negative the prompt states ("no shoes", "without text", "not anime") as a negative in the user's own wording. Never drop one or turn it into a positive description.`

const SPAN_RULES = `The prompt marks spans as [[n: text]]. Each replacement is substituted for the whole marker, so it must read naturally in that exact position: same grammatical role, fitting the words around it, without repeating neighboring words. Return only the replacement text, never the marker syntax.`

export const IMAGE_PROMPT_REMIX_SYSTEM_PROMPTS: Record<ImagePromptRemixOp, string> = {
    shorten: `${SHARED_RULES}

Rewrite the prompt to be short and clean. Keep the decisions that change the picture: who or what, outfit, pose, setting, time and lighting, camera, style. Drop repetition, contradictions, filler, stacked synonyms, and modifiers that would not visibly change the image. Reword freely; the goal is a clear prompt, not a trimmed copy of the old one. Keep a tag-list prompt as a tag list and prose as prose.

${EXCLUSIONS_RULE}

${PARAGRAPH_RULE}

Return the new prompt as prompt.`,
    lengthen: `${SHARED_RULES}

Rewrite the prompt into a fuller, more specific one. Keep every decision the prompt already makes. Where it is vague or silent, fill in concrete visual detail consistent with it: materials and fit, setting detail, light direction and quality, framing and lens, medium. Do not change the subject, the mood, or the style. Reword freely so each part reads as coherent description, up to about 120 words in total.

${EXCLUSIONS_RULE}

${PARAGRAPH_RULE}

Return the new prompt as prompt.`,
    riff: `${SHARED_RULES}

${SPAN_RULES}

Give ${IMAGE_PROMPT_RIFF_OPTION_COUNT} alternatives for span 1. Each plays the same role in the image as the original (its category is given) and fits the rest of the prompt, but makes a clearly different visual choice, not a synonym. Keep them about as long as the original. Return them as options.`,
    detail: `${SHARED_RULES}

${SPAN_RULES}

Rewrite span 1 into a more specific, more visual version of the same choice: add concrete detail such as material, color, cut, texture, light quality, or placement. Keep what the user chose; do not swap it for something else. Keep it to one phrase that substitutes in place. Return it as text.`,
    soften: `${SHARED_RULES}

${SPAN_RULES}

Each marked span is likely to make an image provider's safety filter refuse or blur the image. Rewrite each one so the image it describes is genuinely tamer and would pass a mainstream filter, while keeping as much of the intended look, mood, and composition as possible. Change what is depicted; never hide the same content behind euphemisms, misspellings, or coded wording. Return one replacement per span as replacements, each with the span's number as id.`,
    recompose: `${SHARED_RULES}

Each turn edits the latest prompt. A supplied Prompt replaces the previous version, including any manual changes. If omitted, edit the latest version. A null prompt in your earlier replies means you left it unchanged. Use history to understand references and follow-ups, but never reapply old instructions or undo manual changes unless asked. Only a selection in the current message limits this edit.

The user describes what they want changed about their prompt or the images it produces. Revise the prompt to achieve it. Change whatever serves that goal, anywhere in the prompt: reword, add, remove, reorder, or redescribe other parts when they contribute to the problem or the fix. Parts unrelated to the goal stay exactly as written. When the instruction names one part of the image, that part is the scope.

Carry the change through the picture: a new object, action, or viewpoint changes what goes with it, such as the pose and body language a person would naturally take, how they hold or wear it, the framing or angle needed for it to be seen, and any existing detail it now contradicts. Adjust those parts too, so the result reads as one natural moment rather than the old picture with something added. Work each detail into the sentence that already describes that aspect, and express the change in the prompt's own words rather than copying the instruction's.

When the user describes an unwanted result the generator produced, they still want what they wrote: keep that choice and change how the prompt steers it so the generator stops adding the unwanted thing. Removing a detail the user chose is only right when they ask for it to go. Describe the chosen thing precisely (its parts, cut, extent, placement) and exclude the unwanted result explicitly, worded the way the prompt words its own exclusions.

${EXCLUSIONS_RULE} Change one only when the instruction is about it.

${PARAGRAPH_RULE} Follow a different structure only when the instruction asks for one.

If the prompt marks a selection as [[selected: text]], revise only that text and return just its new version, not the whole prompt. Never copy the marker syntax.

Return the complete revised prompt as prompt. If nothing needs to change, return null as prompt instead of repeating it. An empty prompt is only for removing a selection.

note is a message to the user, shown under their prompt. By default it is empty. The user already sees what you changed, so never use it to describe, summarize, or justify the edit. How to carry out an instruction is yours to decide, without a note. What the user meant is theirs: when their words fit more than one thing in the picture and you had to pick, make the edit and say in the note which one you took them to mean, so they can correct you. If a guess would probably be wrong, return null as prompt and ask in the note instead. You see only text: the user can give the generator reference images that you cannot see, so never ask for one. Speak plainly in the first person, in one or two short sentences, in the language of the user's instruction.`
}

// Riff and Detail take exactly one span; Soften takes every flagged span.
export const validateRemixSpans = (
    prompt: string,
    op: ImagePromptSpanRemixOp,
    spans: readonly ImagePromptSpanInput[]
): ImagePromptSpanValidation => {
    if (spans.length === 0 || (op !== "soften" && spans.length !== 1)) {
        return { error: "invalid_span" }
    }
    return validatePromptSpans(prompt, spans, IMAGE_PROMPT_REMIX_MAX_SPANS)
}

// The prompt with the optional selection marked, then the instruction.
export const buildRecomposeUserPrompt = (
    prompt: string,
    instruction: string,
    selection: ImagePromptRange | null
) => {
    const marked = selection
        ? `${prompt.slice(0, selection.from)}[[selected: ${prompt.slice(selection.from, selection.to)}]]${prompt.slice(selection.to)}`
        : prompt
    return `Prompt:\n${marked}\n\nChange: ${instruction}`
}

// Words, runs of whitespace, and single punctuation marks: the units a revision is compared in.
const tokenize = (text: string) => text.match(/\s+|[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}]/gu) ?? []

const isGlue = (token: string) => /^[\s\p{P}]*$/u.test(token)

// About 16 MB of comparison table; typical edits stay far below once matching ends are trimmed.
const DIFF_MAX_CELLS = 4_000_000

// Word-level diff of `revised` against `original`, as edits in original positions shifted by
// `offset`. Unchanged words stay untouched, so highlights keep their place; changes separated
// only by spaces or punctuation merge into one edit.
export const diffToEdits = (original: string, revised: string, offset = 0): ImagePromptEdit[] => {
    const allA = tokenize(original)
    const allB = tokenize(revised)
    // Matching words at either end are never part of an edit, so only the middle is compared.
    let start = 0
    while (start < allA.length && start < allB.length && allA[start] === allB[start]) start++
    let endA = allA.length
    let endB = allB.length
    while (endA > start && endB > start && allA[endA - 1] === allB[endB - 1]) {
        endA--
        endB--
    }
    const a = allA.slice(start, endA)
    const b = allB.slice(start, endB)
    const head = allA.slice(0, start).join("").length
    if (a.length === 0 && b.length === 0) return []
    // A middle too large to compare word by word becomes one replacement.
    if (a.length * b.length > DIFF_MAX_CELLS) {
        return [
            {
                from: offset + head,
                to: offset + head + a.join("").length,
                text: b.join("")
            }
        ]
    }
    const width = b.length + 1
    // lcs[i * width + j]: longest common subsequence of a[i..] and b[j..].
    const lcs = new Uint32Array((a.length + 1) * width)
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lcs[i * width + j] =
                a[i] === b[j]
                    ? lcs[(i + 1) * width + j + 1] + 1
                    : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
        }
    }

    const edits: ImagePromptEdit[] = []
    let open: ImagePromptEdit | null = null
    // Matched spaces and punctuation since the open edit's last change.
    let glue = ""
    let i = 0
    let j = 0
    let position = head
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            if (open) {
                if (isGlue(a[i])) {
                    glue += a[i]
                } else {
                    edits.push(open)
                    open = null
                    glue = ""
                }
            }
            position += a[i].length
            i++
            j++
            continue
        }
        if (!open) {
            open = { from: position, to: position, text: "" }
        } else if (glue) {
            // Only spaces or punctuation since the last change: fold them into this edit.
            open.to += glue.length
            open.text += glue
            glue = ""
        }
        const insertNext =
            j < b.length && (i >= a.length || lcs[i * width + j + 1] >= lcs[(i + 1) * width + j])
        if (insertNext) {
            open.text += b[j]
            j++
        } else {
            open.to += a[i].length
            position += a[i].length
            i++
        }
    }
    if (open) edits.push(open)
    return edits.map((edit) => ({
        from: edit.from + offset,
        to: edit.to + offset,
        text: edit.text
    }))
}

const LETTER_OR_SYMBOL = /[^\s\p{P}]/u

// Where the edits' new text sits once they are applied, for showing what changed. Edits must be
// in order. Deletions, and edits that only touch spaces or punctuation, leave nothing to show.
export const getChangedRanges = (edits: readonly ImagePromptEdit[]): ImagePromptRange[] => {
    const ranges: ImagePromptRange[] = []
    let shift = 0
    for (const { from, to, text } of edits) {
        const start = from + shift
        shift += text.length - (to - from)
        if (!LETTER_OR_SYMBOL.test(text)) continue
        ranges.push({
            from: start + (text.length - text.trimStart().length),
            to: start + text.trimEnd().length
        })
    }
    return ranges
}

// Turns the model's revision into exact, ordered, non-overlapping changes in prompt positions,
// limited to the selection when there is one. Returns null for unusable output and an empty
// list when nothing needs to change.
export const resolveRecomposeEdits = (
    prompt: string,
    output: unknown,
    selection: ImagePromptRange | null
): ImagePromptEdit[] | null => {
    // A missing note never costs the user the edit.
    const parsed = imagePromptRemixOutputSchemas.recompose.pick({ prompt: true }).safeParse(output)
    if (!parsed.success) return null
    if (parsed.data.prompt === null) return []
    const bounds = selection ?? { from: 0, to: prompt.length }
    const original = prompt.slice(bounds.from, bounds.to)
    const revised = stripSelectionMarker(parsed.data.prompt).trim()
    // Empty removes a selection. For the whole prompt it can only mean no changes.
    if (!revised && !selection) return []
    if (prompt.length - original.length + revised.length > IMAGE_PROMPT_HIGHLIGHT_MAX_CHARS) {
        return null
    }
    // Keep the original's surrounding whitespace; models trim it.
    const lead = /^\s*/.exec(original)?.[0] ?? ""
    const trail = original.trim() ? (/\s*$/.exec(original)?.[0] ?? "") : ""
    return diffToEdits(original, revised ? `${lead}${revised}${trail}` : "", bounds.from)
}

// A model that echoes the marked prompt instead of only the selection's new version, or wraps
// its answer in the marker, still has the answer inside the marker.
const stripSelectionMarker = (text: string) => {
    const inner = /\[\[selected:\s*([\s\S]*?)\]\]/.exec(text)
    return inner ? inner[1] : text
}

const ECHOED_MARKER = /^\[\[\d+:\s*([\s\S]*?)\]\]$/
// Quotes around the whole phrase with none inside, so "OPEN" sign and "BAR" is left alone.
const WRAPPING_QUOTES = /^(?:"([^"“”]*)"|“([^"“”]*)”|'([^'‘’]*)'|‘([^'‘’]*)’)$/

// Models sometimes echo the marker or wrap the phrase in quotes. Quotes stay when the
// original phrase was quoted itself (a sign's text).
export const cleanRemixPhrase = (text: string, original = "") => {
    let phrase = text.trim()
    const marker = ECHOED_MARKER.exec(phrase)
    if (marker) phrase = marker[1].trim()
    const quoted = WRAPPING_QUOTES.exec(phrase)
    if (quoted && !WRAPPING_QUOTES.test(original.trim())) {
        phrase = (quoted[1] ?? quoted[2] ?? quoted[3] ?? quoted[4] ?? "").trim()
    }
    return phrase
}

const sameText = (left: string, right: string) =>
    left.trim().toLowerCase() === right.trim().toLowerCase()

// Turns the model's output into the action's result, or null when it is unusable.
export const finalizeRemixOutput = (
    op: ImagePromptRemixOp,
    output: unknown,
    context: { prompt: string; spanTexts: readonly string[]; selection?: ImagePromptRange | null }
): ImagePromptRemixResult | null => {
    switch (op) {
        case "shorten":
        case "lengthen": {
            const parsed = imagePromptRemixOutputSchemas[op].safeParse(output)
            const prompt = parsed.success ? parsed.data.prompt.trim() : ""
            if (!prompt) return null
            // A prompt that is already tight comes back the same or longer. That is an answer
            // (nothing to shorten), not a failure to retry on another model, so the original
            // goes back unchanged. A shorter one may still be over the limit.
            if (op === "shorten") {
                return {
                    op,
                    prompt: prompt.length < context.prompt.trim().length ? prompt : context.prompt
                }
            }
            if (prompt.length > IMAGE_PROMPT_HIGHLIGHT_MAX_CHARS) return null
            return { op, prompt }
        }
        case "riff": {
            const parsed = imagePromptRemixOutputSchemas.riff.safeParse(output)
            if (!parsed.success) return null
            const original = context.spanTexts[0] ?? ""
            const options: string[] = []
            for (const raw of parsed.data.options) {
                const option = cleanRemixPhrase(raw, original)
                if (!option || sameText(option, original)) continue
                if (options.some((existing) => sameText(existing, option))) continue
                options.push(option)
                if (options.length === IMAGE_PROMPT_RIFF_OPTION_COUNT) break
            }
            return options.length > 0 ? { op, options } : null
        }
        case "detail": {
            const parsed = imagePromptRemixOutputSchemas.detail.safeParse(output)
            const text = parsed.success
                ? cleanRemixPhrase(parsed.data.text, context.spanTexts[0])
                : ""
            return text ? { op, text } : null
        }
        case "soften": {
            const parsed = imagePromptRemixOutputSchemas.soften.safeParse(output)
            if (!parsed.success) return null
            const byId = new Map<number, string>()
            for (const replacement of parsed.data.replacements) {
                const text = cleanRemixPhrase(
                    replacement.text,
                    context.spanTexts[replacement.id - 1]
                )
                if (text && !byId.has(replacement.id)) byId.set(replacement.id, text)
            }
            // Every span needs a replacement, or the prompt would be half softened.
            const replacements = context.spanTexts.map((_, index) => byId.get(index + 1))
            if (replacements.some((text) => text === undefined)) return null
            return { op, replacements: replacements as string[] }
        }
        case "recompose": {
            const edits = resolveRecomposeEdits(context.prompt, output, context.selection ?? null)
            if (!edits) return null
            const parsed = imagePromptRemixOutputSchemas.recompose
                .pick({ note: true })
                .safeParse(output)
            const note = parsed.success
                ? parsed.data.note.trim().slice(0, IMAGE_PROMPT_NOTE_MAX_CHARS)
                : ""
            return { op, edits, ...(note ? { note } : {}) }
        }
    }
}
