import { describe, expect, it } from "vitest"

import {
    alignPromptHighlightSpans,
    finalizePromptHighlightOutput,
    getNextSpanForCategory,
    getPromptHighlightCategorySummaries,
    parseLooseJson,
    readPromptHighlightSpans,
    remapSpansAcrossWhitespace,
    sameIgnoringWhitespace
} from "@/convex/lib/image_prompt_highlights"

describe("alignPromptHighlightSpans", () => {
    it("aligns natural-language phrases to exact non-overlapping offsets", () => {
        const prompt =
            "A tall woman in a red trench coat standing in a rainy Tokyo alley at midnight, 85mm film still"
        const spans = alignPromptHighlightSpans(prompt, [
            { text: "tall woman", category: "subject" },
            { text: "red trench coat", category: "clothing" },
            { text: "standing", category: "pose" },
            { text: "rainy Tokyo alley", category: "place" },
            { text: "at midnight", category: "time_lighting" },
            { text: "85mm", category: "camera" },
            { text: "film still", category: "style" }
        ])

        expect(
            spans.map((span) => ({
                category: span.category,
                slice: prompt.slice(span.from, span.to)
            }))
        ).toEqual([
            { category: "subject", slice: "tall woman" },
            { category: "clothing", slice: "red trench coat" },
            { category: "pose", slice: "standing" },
            { category: "place", slice: "rainy Tokyo alley" },
            { category: "time_lighting", slice: "at midnight" },
            { category: "camera", slice: "85mm" },
            { category: "style", slice: "film still" }
        ])
    })

    it("resolves duplicate phrases in document order without overlapping", () => {
        const prompt = "Warm amber lamp lighting a dark room with warm amber reflections"
        const spans = alignPromptHighlightSpans(prompt, [
            { text: "warm amber", category: "time_lighting" },
            { text: "dark room", category: "place" },
            { text: "warm amber", category: "time_lighting" }
        ])

        expect(spans).toHaveLength(3)
        expect(spans[0]).toMatchObject({ from: 0, to: 10, text: "Warm amber" })
        expect(spans[2]).toMatchObject({
            from: prompt.lastIndexOf("warm amber"),
            to: prompt.lastIndexOf("warm amber") + "warm amber".length,
            text: "warm amber"
        })
    })

    it("drops hallucinated and overlapping spans while keeping out-of-order valid spans", () => {
        const prompt = "A silver fox wearing a green scarf under twilight snow"
        const spans = alignPromptHighlightSpans(prompt, [
            { text: "twilight snow", category: "time_lighting" },
            { text: "silver fox", category: "subject" },
            { text: "fox wearing", category: "pose" },
            { text: "imaginary neon castle", category: "place" },
            { text: "green scarf", category: "clothing" }
        ])

        expect(spans.map((span) => [span.category, span.text])).toEqual([
            ["subject", "silver fox"],
            ["clothing", "green scarf"],
            ["time_lighting", "twilight snow"]
        ])
        for (let i = 1; i < spans.length; i++) {
            expect(spans[i - 1].to).toBeLessThanOrEqual(spans[i].from)
        }
    })
})

describe("readPromptHighlightSpans with parseLooseJson", () => {
    it("extracts valid spans from fenced JSON and ignores invalid entries", () => {
        const raw = `\`\`\`json
{
  "spans": [
    { "text": "red trench coat", "category": "clothing", "risky": "yes" },
    { "text": "unknown", "category": "not_a_category" },
    { "text": "   ", "category": "place" },
    { "text": "bare shoulders", "category": "subject", "risky": true },
    { "text": "at dusk", "category": "time_lighting" }
  ]
}
\`\`\``

        expect(readPromptHighlightSpans(parseLooseJson(raw))).toEqual([
            { text: "red trench coat", category: "clothing" },
            { text: "bare shoulders", category: "subject", risky: true },
            { text: "at dusk", category: "time_lighting" }
        ])
    })

    it("returns an empty array for malformed text", () => {
        expect(readPromptHighlightSpans(parseLooseJson("not json at all"))).toEqual([])
    })
})

describe("finalizePromptHighlightOutput", () => {
    it("treats output without a spans list as unusable, not as an untagged prompt", () => {
        expect(finalizePromptHighlightOutput("a red coat", {})).toBeNull()
        expect(finalizePromptHighlightOutput("a red coat", { spans: [] })).toEqual([])
    })
})

describe("getNextSpanForCategory and summaries", () => {
    const prompt = "linen shirt and leather boots at golden hour with harsh rim light"
    const spans = alignPromptHighlightSpans(prompt, [
        { text: "linen shirt", category: "clothing" },
        { text: "leather boots", category: "clothing" },
        { text: "golden hour", category: "time_lighting" },
        { text: "harsh rim light", category: "time_lighting" }
    ])

    it("cycles across multiple matches in the same category and wraps around", () => {
        const first = getNextSpanForCategory(spans, "clothing", { from: 0, to: 0 })
        expect(first?.span.text).toBe("linen shirt")
        expect(first?.index).toBe(0)

        const second = getNextSpanForCategory(spans, "clothing", {
            from: first!.span.from,
            to: first!.span.to
        })
        expect(second?.span.text).toBe("leather boots")
        expect(second?.index).toBe(1)

        const wrapped = getNextSpanForCategory(spans, "clothing", {
            from: second!.span.from,
            to: second!.span.to
        })
        expect(wrapped?.span.text).toBe("linen shirt")
        expect(wrapped?.index).toBe(0)
    })

    it("cycles flagged spans across categories for the risky target", () => {
        const flaggedPrompt = "bare shoulders, sheer slip, quiet hotel room"
        const flagged = alignPromptHighlightSpans(flaggedPrompt, [
            { text: "bare shoulders", category: "subject", risky: true },
            { text: "sheer slip", category: "clothing", risky: true },
            { text: "quiet hotel room", category: "place" }
        ])
        const first = getNextSpanForCategory(flagged, "risky", { from: 0, to: 0 })
        expect(first?.span.text).toBe("bare shoulders")
        const second = getNextSpanForCategory(flagged, "risky", first!.span)
        expect(second?.span.text).toBe("sheer slip")
        expect(getNextSpanForCategory(flagged, "risky", second!.span)?.span.text).toBe(
            "bare shoulders"
        )
    })

    it("selects the enclosing span when the caret is inside it", () => {
        const inside = getNextSpanForCategory(spans, "clothing", { from: 20, to: 20 })
        expect(inside?.span.text).toBe("leather boots")
    })

    it("groups summaries in canonical category order", () => {
        const summaries = getPromptHighlightCategorySummaries(spans)
        expect(summaries.map((summary) => [summary.id, summary.count])).toEqual([
            ["clothing", 2],
            ["time_lighting", 2]
        ])
    })
})

describe("whitespace-only changes", () => {
    const before = "A woman in a red dress, at dusk"
    const spans = [
        { from: 2, to: 7, text: "woman", category: "subject" as const },
        { from: 13, to: 22, text: "red dress", category: "clothing" as const, risky: true }
    ]

    it("treats extra spaces and line breaks as the same prompt, but not joined words", () => {
        expect(sameIgnoringWhitespace(before, `${before} `)).toBe(true)
        expect(sameIgnoringWhitespace(before, before.replace(", ", ",\n\t"))).toBe(true)
        expect(sameIgnoringWhitespace(before, before.replace("red dress", "reddress"))).toBe(false)
        expect(sameIgnoringWhitespace(before, before.replace("dusk", "dawn"))).toBe(false)
    })

    it("moves spans onto the respaced text, keeping their tags", () => {
        const after = "  A woman  in a red   dress,\nat dusk "
        expect(remapSpansAcrossWhitespace(spans, before, after)).toEqual([
            { from: 4, to: 9, text: "woman", category: "subject" },
            { from: 16, to: 27, text: "red   dress", category: "clothing", risky: true }
        ])
    })

    it("refuses text that changed in anything but whitespace", () => {
        expect(remapSpansAcrossWhitespace(spans, before, `${before}!`)).toBeNull()
    })
})
