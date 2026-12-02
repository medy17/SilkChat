import { describe, expect, it } from "vitest"

import { finalizeImagePromptIssues } from "@/convex/lib/image_prompt_issues"

const spans = [
    { from: 0, to: 7, category: "subject" },
    { from: 9, to: 17, category: "subject" },
    { from: 19, to: 26, category: "time_lighting" },
    { from: 28, to: 38, category: "time_lighting" }
] as const

describe("finalizeImagePromptIssues", () => {
    it("maps span numbers to ranges and drops repeats, unknown numbers, and lone spans", () => {
        const issues = finalizeImagePromptIssues(
            {
                issues: [
                    { kind: "duplicate", spans: [2, 1, 1], reason: " Same hair twice. " },
                    { kind: "duplicate", spans: [1, 2], reason: "Listed again." },
                    { kind: "conflict", spans: [3, 9], reason: "Only one real span." },
                    { kind: "conflict", spans: [4, 3, 0], reason: "Dusk vs noon." }
                ]
            },
            spans
        )
        expect(issues).toEqual([
            {
                kind: "duplicate",
                reason: "Same hair twice.",
                ranges: [
                    { from: 0, to: 7 },
                    { from: 9, to: 17 }
                ]
            },
            {
                kind: "conflict",
                reason: "Dusk vs noon.",
                ranges: [
                    { from: 19, to: 26 },
                    { from: 28, to: 38 }
                ]
            }
        ])
    })

    it("returns null for output of the wrong shape", () => {
        expect(finalizeImagePromptIssues({ issues: [{ kind: "clash" }] }, spans)).toBeNull()
    })
})
