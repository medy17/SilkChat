import { describe, expect, it } from "vitest"

import {
    cleanRemixPhrase,
    diffToEdits,
    finalizeRemixOutput,
    getChangedRanges,
    resolveRecomposeEdits,
    validateRemixSpans
} from "@/convex/lib/image_prompt_remix"
import { buildMarkedSpanPrompt, validatePromptSpans } from "@/convex/lib/image_prompt_spans"

const prompt = "A tall woman in a sheer red dress on a rooftop at dusk"
const dress = { from: prompt.indexOf("sheer"), to: prompt.indexOf(" on"), category: "clothing" }
const rooftop = {
    from: prompt.indexOf("rooftop"),
    to: prompt.indexOf(" at"),
    category: "place"
} as const

describe("validateRemixSpans", () => {
    it("orders soften spans by position and rejects overlaps", () => {
        const result = validateRemixSpans(prompt, "soften", [
            rooftop,
            { ...dress, category: "clothing" }
        ])
        expect(result).toEqual({ spans: [{ ...dress, category: "clothing" }, rooftop] })

        expect(
            validateRemixSpans(prompt, "soften", [
                { ...dress, category: "clothing" },
                { from: dress.to - 3, to: dress.to + 3, category: "place" }
            ])
        ).toEqual({ error: "overlapping_spans" })
    })

    it("requires exactly one in-range span for riff and detail", () => {
        expect(validateRemixSpans(prompt, "riff", [])).toEqual({ error: "invalid_span" })
        expect(
            validateRemixSpans(prompt, "detail", [{ ...dress, category: "clothing" }, rooftop])
        ).toEqual({ error: "invalid_span" })
        expect(
            validateRemixSpans(prompt, "riff", [
                { from: 40, to: prompt.length + 5, category: "place" }
            ])
        ).toEqual({ error: "invalid_span" })
    })
})

describe("validatePromptSpans", () => {
    it("allows many spans up to the given cap and rejects blank ones", () => {
        const words = Array.from({ length: 80 }, (_, index) => `word${index}`).join(" ")
        const spans = words.split(" ").map((word) => ({
            from: words.indexOf(word),
            to: words.indexOf(word) + word.length,
            category: "subject" as const
        }))
        expect(validatePromptSpans(words, spans, 400)).toMatchObject({ spans })
        expect(validatePromptSpans(words, spans, 64)).toEqual({ error: "too_many_spans" })
        expect(validatePromptSpans("a  b", [{ from: 1, to: 3, category: "subject" }], 400)).toEqual(
            { error: "invalid_span" }
        )
    })
})

describe("buildMarkedSpanPrompt", () => {
    it("marks spans in order and lists their categories", () => {
        const marked = buildMarkedSpanPrompt(prompt, [{ ...dress, category: "clothing" }, rooftop])
        expect(marked).toContain(
            "A tall woman in a [[1: sheer red dress]] on a [[2: rooftop]] at dusk"
        )
        expect(marked).toMatch(/^1: Clothing/m)
        expect(marked).toMatch(/^2: Place/m)
    })
})

describe("finalizeRemixOutput", () => {
    const context = { prompt, spanTexts: ["sheer red dress"] }

    it("cleans riff options and drops the original, duplicates, and blanks", () => {
        expect(
            finalizeRemixOutput(
                "riff",
                {
                    options: [
                        '"emerald silk slip dress"',
                        "Sheer red dress",
                        "[[1: tailored black suit]]",
                        "emerald silk slip dress",
                        "  "
                    ]
                },
                context
            )
        ).toEqual({ op: "riff", options: ["emerald silk slip dress", "tailored black suit"] })
    })

    it("maps soften replacements by id and refuses a partial set", () => {
        const twoSpans = { prompt, spanTexts: ["sheer red dress", "rooftop"] }
        expect(
            finalizeRemixOutput(
                "soften",
                {
                    replacements: [
                        { id: 2, text: "terrace" },
                        { id: 1, text: "red satin dress" }
                    ]
                },
                twoSpans
            )
        ).toEqual({ op: "soften", replacements: ["red satin dress", "terrace"] })

        expect(
            finalizeRemixOutput(
                "soften",
                { replacements: [{ id: 1, text: "red satin dress" }] },
                twoSpans
            )
        ).toBeNull()
    })

    it("rejects empty whole-prompt rewrites", () => {
        expect(finalizeRemixOutput("shorten", { prompt: "   " }, context)).toBeNull()
        expect(finalizeRemixOutput("lengthen", { text: "wrong shape" }, context)).toBeNull()
    })

    it("accepts a shortened prompt still over the limit, and hands back the original when nothing got shorter", () => {
        const long = "a misty forest at dawn, ".repeat(400)
        const shorter = long.slice(0, 6_000)
        expect(
            finalizeRemixOutput("shorten", { prompt: shorter }, { ...context, prompt: long })
        ).toEqual({ op: "shorten", prompt: shorter.trim() })
        // No shorter: the original comes back as "nothing to shorten".
        expect(
            finalizeRemixOutput("shorten", { prompt: `${long} more` }, { ...context, prompt: long })
        ).toEqual({ op: "shorten", prompt: long })
        expect(finalizeRemixOutput("lengthen", { prompt: shorter }, context)).toBeNull()
    })
})

describe("cleanRemixPhrase", () => {
    it("strips an echoed marker only when both ends are there", () => {
        expect(cleanRemixPhrase("[[2: velvet gown]]")).toBe("velvet gown")
        expect(cleanRemixPhrase("emphasis [[weighted]]")).toBe("emphasis [[weighted]]")
    })

    it("strips quotes around the whole phrase but not quotes inside it", () => {
        expect(cleanRemixPhrase("“velvet gown”")).toBe("velvet gown")
        expect(cleanRemixPhrase('"OPEN" neon sign and "BAR"')).toBe('"OPEN" neon sign and "BAR"')
    })

    it("keeps the quotes when the original phrase was quoted", () => {
        expect(cleanRemixPhrase('"CLOSED"', '"OPEN"')).toBe('"CLOSED"')
    })
})

describe("resolveRecomposeEdits", () => {
    const scene = "A baker at a wooden counter, soft window light, shot on 35mm film."
    const apply = (text: string, edits: { from: number; to: number; text: string }[]) =>
        [...edits]
            .sort((left, right) => right.from - left.from)
            .reduce((out, edit) => out.slice(0, edit.from) + edit.text + out.slice(edit.to), text)

    it("turns a full revision into separate edits that leave unchanged words alone", () => {
        const revised =
            "A baker at a scarred oak counter, soft window light, shot on 35mm film, dusk."
        const edits = resolveRecomposeEdits(scene, { prompt: revised }, null) ?? []
        expect(apply(scene, edits)).toBe(revised)
        expect(edits).toHaveLength(2)
        expect(scene.slice(edits[0].from, edits[0].to)).toBe("wooden")
    })

    it("limits a revision to the selection and keeps its surrounding spaces", () => {
        const selection = { from: scene.indexOf(" soft"), to: scene.indexOf(", shot") }
        const edits = resolveRecomposeEdits(scene, { prompt: "warm lamplight" }, selection) ?? []
        expect(apply(scene, edits)).toBe(
            "A baker at a wooden counter, warm lamplight, shot on 35mm film."
        )
    })

    it("removes a selection on an empty answer and leaves it on null", () => {
        const selection = { from: scene.indexOf(", soft"), to: scene.indexOf(", shot") }
        const edits = resolveRecomposeEdits(scene, { prompt: "" }, selection) ?? []
        expect(apply(scene, edits)).toBe("A baker at a wooden counter, shot on 35mm film.")
        expect(resolveRecomposeEdits(scene, { prompt: null }, selection)).toEqual([])
    })

    it("takes the answer from inside an echoed selection marker", () => {
        const selection = { from: scene.indexOf("soft"), to: scene.indexOf(", shot") }
        const echoed = `A baker at a wooden counter, [[selected: warm lamplight]], shot on 35mm film.`
        const edits = resolveRecomposeEdits(scene, { prompt: echoed }, selection) ?? []
        expect(apply(scene, edits)).toBe(
            "A baker at a wooden counter, warm lamplight, shot on 35mm film."
        )
    })

    it("rejects a revision past the prompt length cap", () => {
        expect(resolveRecomposeEdits(scene, { prompt: "x ".repeat(2_100) }, null)).toBeNull()
    })

    it("replaces a middle too large to compare as one edit", () => {
        const original = Array(1_100).fill("old").join(" ")
        const revised = Array(1_100).fill("new").join(" ")
        const edits = diffToEdits(original, revised)
        expect(edits).toHaveLength(1)
        expect(apply(original, edits)).toBe(revised)
    })

    it("returns no edits for an unchanged, null, or empty prompt, and null for unusable output", () => {
        expect(resolveRecomposeEdits(scene, { prompt: ` ${scene}\n` }, null)).toEqual([])
        expect(resolveRecomposeEdits(scene, { prompt: null }, null)).toEqual([])
        expect(resolveRecomposeEdits(scene, { prompt: "  " }, null)).toEqual([])
        expect(resolveRecomposeEdits(scene, { edits: [] }, null)).toBeNull()
    })

    it("keeps an edit with a missing or blank note, and a note without an edit", () => {
        const finalize = (output: unknown) =>
            finalizeRemixOutput("recompose", output, { prompt: scene, spanTexts: [] })
        const revised = scene.replace("wooden", "oak")
        expect(finalize({ prompt: revised })).toEqual(finalize({ prompt: revised, note: " " }))
        expect(finalize({ prompt: revised })).not.toHaveProperty("note")
        expect(finalize({ prompt: null, note: "Which counter?" })).toEqual({
            op: "recompose",
            edits: [],
            note: "Which counter?"
        })
    })
})

describe("getChangedRanges", () => {
    const changed = (original: string, revised: string) =>
        getChangedRanges(diffToEdits(original, revised)).map(({ from, to }) =>
            revised.slice(from, to)
        )

    it("finds the new text after earlier edits have moved it", () => {
        expect(
            changed("A red boat in the bay at noon", "A boat in the old harbor at dusk")
        ).toEqual(["old harbor", "dusk"])
    })

    it("shows nothing for deletions or punctuation", () => {
        expect(changed("A man in a brown hat, waiting", "A man, waiting")).toEqual([])
        expect(changed("A man, waiting", "A man. waiting")).toEqual([])
    })
})
