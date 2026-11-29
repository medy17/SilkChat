import {
    accumulatorToChatMessage,
    applySmoothPartReveal,
    applyStreamChunks,
    computeSmoothRevealLength,
    createStreamAccumulator,
    findActiveSmoothPartIndex
} from "@/lib/stream-delta-reducer"
import { describe, expect, it } from "vitest"

describe("stream-delta-reducer", () => {
    it("reduces reasoning, tool invocations, text, and finish metadata in order", () => {
        const state = applyStreamChunks(createStreamAccumulator(), [
            {
                type: "start",
                messageId: "assistant-1",
                messageMetadata: {
                    threadId: "thread-1",
                    streamId: "stream-1",
                    modelId: "gpt-5.4"
                }
            },
            { type: "reasoning-start", id: "r1" },
            { type: "reasoning-delta", id: "r1", delta: "Thinking " },
            { type: "reasoning-delta", id: "r1", delta: "deeply" },
            { type: "reasoning-end", id: "r1" },
            { type: "tool-input-start", toolCallId: "tc-1", toolName: "web_search" },
            { type: "tool-input-delta", toolCallId: "tc-1", inputTextDelta: '{"query":"silk"}' },
            {
                type: "tool-input-available",
                toolCallId: "tc-1",
                toolName: "web_search",
                input: { query: "silk" }
            },
            {
                type: "tool-output-available",
                toolCallId: "tc-1",
                output: { results: ["ok"] }
            },
            { type: "text-start", id: "t1" },
            { type: "text-delta", id: "t1", delta: "Hello " },
            { type: "text-delta", id: "t1", delta: "world!" },
            { type: "text-end", id: "t1" },
            {
                type: "finish",
                finishReason: "stop",
                messageMetadata: {
                    totalTokens: 42,
                    visualStatus: "pending"
                }
            }
        ])

        const message = accumulatorToChatMessage(state)
        expect(message.id).toBe("assistant-1")
        expect(message.metadata).toMatchObject({
            threadId: "thread-1",
            streamId: "stream-1",
            modelId: "gpt-5.4",
            totalTokens: 42,
            visualStatus: "pending"
        })
        expect(message.parts).toEqual([
            { type: "reasoning", text: "Thinking deeply", state: "done" },
            {
                type: "tool-web_search",
                toolCallId: "tc-1",
                state: "output-available",
                input: { query: "silk" },
                output: { results: ["ok"] }
            },
            { type: "text", text: "Hello world!", state: "done" }
        ])
        expect(state.finished).toBe(true)
        expect(state.finishReason).toBe("stop")
    })

    it("parses structured provider error chunks into data-context-error parts", () => {
        const payload = {
            code: "provider_error",
            message: "Rate limited",
            detail: { kind: "provider_error", category: "rate_limited", keySource: "hosted" }
        }
        const state = applyStreamChunks(createStreamAccumulator("assistant-1"), [
            { type: "error", errorText: JSON.stringify(payload) }
        ])

        expect(state.parts).toEqual([
            {
                type: "data-context-error",
                data: payload
            }
        ])
    })

    it("captures auto-selected tools events while filtering invalid abilities", () => {
        const state = applyStreamChunks(createStreamAccumulator("assistant-1"), [
            {
                type: "data-auto-selected-tools",
                data: {
                    threadId: "thread-1",
                    requestId: "req-1",
                    enabledTools: ["web_search", "web_search", "not_a_real_tool"]
                }
            }
        ])

        expect(state.autoSelectedTools).toEqual({
            threadId: "thread-1",
            requestId: "req-1",
            enabledTools: ["web_search"]
        })
    })

    it("smooths only the trailing actively streaming text or reasoning part", () => {
        const state = applyStreamChunks(createStreamAccumulator("assistant-1"), [
            { type: "reasoning-start", id: "r1" },
            { type: "reasoning-delta", id: "r1", delta: "Done thought" },
            { type: "reasoning-end", id: "r1" },
            { type: "text-start", id: "t1" },
            { type: "text-delta", id: "t1", delta: "Streaming answer" }
        ])

        const activeIdx = findActiveSmoothPartIndex(state.parts)
        expect(activeIdx).toBe(1)

        const nextLen = computeSmoothRevealLength({ displayed: 0, target: 16, dtMs: 16 })
        expect(nextLen).toBeGreaterThan(0)
        expect(nextLen).toBeLessThan(16)

        const revealed = applySmoothPartReveal(state.parts, activeIdx, 9)
        expect(revealed[0]).toEqual({ type: "reasoning", text: "Done thought", state: "done" })
        expect(revealed[1]).toEqual({ type: "text", text: "Streaming", state: "streaming" })
    })

    it("reveals at the same pace on 60Hz and 120Hz displays", () => {
        const oneFrame = computeSmoothRevealLength({ displayed: 0, target: 1_000, dtMs: 16 })
        const half = computeSmoothRevealLength({ displayed: 0, target: 1_000, dtMs: 8 })
        const twoFrames = computeSmoothRevealLength({ displayed: half, target: 1_000, dtMs: 8 })
        expect(Math.abs(twoFrames - oneFrame)).toBeLessThanOrEqual(1)
    })
})
