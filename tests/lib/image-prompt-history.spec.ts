import { describe, expect, it } from "vitest"
import {
    appendPromptTurn,
    isPromptHistoryTooLong,
    needsContinuityCheck,
    recomposeMessages,
    shouldResetHistory
} from "@/convex/lib/image_prompt_history"

const first = { prompt: "Boat at dawn", instruction: "Make it later", result: "Boat at dusk" }
const next = { prompt: first.result, instruction: "Add fog" }

describe("prompt editing history", () => {
    it("keeps every turn of a long run of ordinary edits", () => {
        const history = Array.from({ length: 100 }, () => first)
        expect(appendPromptTurn(history, first)).toHaveLength(101)
    })

    it("trims at the token limit to a self-contained start and a reusable prefix", () => {
        const long = "A boat in heavy fog. ".repeat(150)
        const revised = long.replaceAll("heavy", "light")
        const turn = { prompt: long, instruction: "Thin the fog", result: revised }
        const history = appendPromptTurn(
            Array.from({ length: 400 }, () => turn),
            { ...turn, instruction: "Latest" }
        )
        expect(history.length).toBeLessThan(400)
        expect(isPromptHistoryTooLong(history)).toBe(false)
        expect(history.at(-1)?.instruction).toBe("Latest")
        const current = { prompt: long, instruction: "Add gulls" }
        const messages = recomposeMessages(history, current)
        expect(messages[0].content).toContain(long)
        const extended = appendPromptTurn(history, { ...current, result: revised })
        expect(recomposeMessages(extended, current).slice(0, messages.length)).toEqual(messages)
    })

    it("replays an identical prefix and continues from the last complete answer", () => {
        const messages = recomposeMessages([first], next)
        expect(messages.slice(0, 1)).toEqual(recomposeMessages([], first))
        expect(messages[1]).toEqual({
            role: "assistant",
            content: JSON.stringify({ prompt: first.result, note: "" })
        })
        expect(messages[2].content).toBe("Change: Add fog")
        expect(needsContinuityCheck([], first.prompt)).toBe(false)
        expect(needsContinuityCheck([first], next.prompt)).toBe(false)
    })

    it("passes the manually revised version through even when keeping history", () => {
        const current = { ...next, prompt: "Sailboat at dusk, with gulls" }
        expect(needsContinuityCheck([first], current.prompt)).toBe(true)
        const messages = recomposeMessages([first], current)
        expect(messages.at(-1)?.content).toContain(current.prompt)
        expect(messages.at(-1)?.content).toContain(next.instruction)
    })

    it("restores the whole prompt after a scoped replacement of a different length", () => {
        const scoped = { ...first, selection: { from: 0, to: 4 }, result: "Yacht at dawn" }
        const messages = recomposeMessages([scoped], { ...next, prompt: scoped.result })
        expect(messages[0].content).toContain("[[selected: Boat]]")
        expect(messages[1].content).toBe(JSON.stringify({ prompt: "Yacht", note: "" }))
        expect(messages[2].content).toContain(scoped.result)
        expect(messages[2].content).not.toContain("[[selected:")
    })

    it("keeps the selection when a scoped edit follows a whole-prompt edit", () => {
        const scoped = { ...next, selection: { from: 5, to: 7 }, result: "Boat near dusk" }
        const messages = recomposeMessages([first, scoped], { ...next, prompt: scoped.result })
        expect(messages[2].content).toContain("Boat [[selected: at]] dusk")
        expect(messages[3].content).toBe(JSON.stringify({ prompt: "near", note: "" }))
    })

    it("replays a question so the answer to it makes sense", () => {
        const asked = { ...first, result: first.prompt, note: "How late, dusk or midnight?" }
        const answer = { prompt: first.prompt, instruction: "Midnight" }
        expect(needsContinuityCheck([asked], answer.prompt)).toBe(false)
        const messages = recomposeMessages([asked], answer)
        expect(messages[1].content).toBe(JSON.stringify({ prompt: null, note: asked.note }))
        expect(messages[2].content).toBe("Change: Midnight")
    })

    it("resets on a low continuity answer but preserves history on missing decisions", () => {
        expect(shouldResetHistory(0)).toBe(true)
        expect(shouldResetHistory(0.54)).toBe(true)
        expect(shouldResetHistory(0.55)).toBe(false)
        expect(shouldResetHistory(undefined)).toBe(false)
    })
})
