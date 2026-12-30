import { describe, expect, it } from "vitest"
import { z } from "zod"
import { collectCardUpdates } from "../../convex/lib/card_updates"
import { endsWithConfirmation, preparationForModel } from "../../convex/lib/confirmation_cards"
import { dbMessagesToCore } from "../../convex/lib/db_to_core_messages"
import {
    buildPreparedImageReferences,
    type StoredMessage
} from "../../convex/chat_http/turn_helpers"
import { getPrepareImageGenerationTool } from "../../convex/lib/tools/image_generation"

const toolName = "prepareImageGeneration"
const pending = {
    success: true,
    kind: "prepared_image_generation",
    status: "pending_confirmation",
    cardId: "card",
    prompt: "Panda",
    variants: 2,
    resolution: "2K",
    aspectRatio: "1:1",
    modelName: "Seedream 5 Lite",
    referenceSources: [{ key: "attachments/me/private.png" }]
}

function assistant(result: Record<string, unknown>, name = toolName): StoredMessage {
    return {
        role: "assistant",
        messageId: "card-message",
        createdAt: 1,
        metadata: {},
        parts: [
            {
                type: "tool-invocation",
                toolInvocation: {
                    toolName: name,
                    toolCallId: "call",
                    state: "result",
                    args: { prompt: "Panda" },
                    result
                }
            }
        ]
    } as StoredMessage
}

function user(n: number, history: StoredMessage[]): StoredMessage {
    return {
        role: "user",
        messageId: `u${n}`,
        createdAt: n,
        metadata: { cardUpdates: collectCardUpdates(history, n) },
        parts: [{ type: "text", text: `Follow up ${n}` }]
    } as StoredMessage
}

describe("confirmation cards", () => {
    it("requires explicit intent and one matching successful card in the final step", () => {
        const stop = (
            endTurnOnSuccess?: boolean,
            output: unknown = pending,
            count = 1,
            name = toolName
        ) =>
            endsWithConfirmation({
                steps: [
                    {
                        finishReason: "tool-calls",
                        toolCalls: Array.from({ length: count }, (_, i) => ({
                            toolName: name,
                            toolCallId: String(i),
                            input: { endTurnOnSuccess }
                        })),
                        toolResults: Array.from({ length: count }, (_, i) => ({
                            toolName: name,
                            toolCallId: String(i),
                            output
                        }))
                    }
                ]
            } as never)
        expect(stop()).toBe(false)
        expect(stop(false)).toBe(false)
        expect(stop(true)).toBe(true)
        expect(stop(true, { success: false })).toBe(false)
        expect(stop(true, pending, 2)).toBe(false)
        expect(stop(true, pending, 1, "web_search")).toBe(false)
        expect(stop(true, { ...pending, kind: "computer_request" }, 1, "request_computer")).toBe(
            true
        )
        expect(stop(true, { ...pending, kind: "prepared_memory_change" }, 1, "forget_memory")).toBe(
            true
        )
    })

    it("keeps the image schema fixed and rejects stale IDs instead of silently dropping edits", async () => {
        const empty = getPrepareImageGenerationTool({ enabled: true, references: [] })[toolName]!
        const loaded = getPrepareImageGenerationTool({
            enabled: true,
            references: [{ id: "img1", key: "attachments/me/1", source: "attachment", label: "1" }]
        })[toolName]!
        const schema = (t: typeof empty) => z.toJSONSchema(t.inputSchema as z.ZodType)
        expect(schema(empty)).toEqual(schema(loaded))
        const args = {
            title: "Panda",
            prompt: "Panda",
            modelId: "seedream-5-lite",
            aspectRatio: "1:1",
            referenceIds: ["img1", "unknown"]
        }
        const result = await loaded.execute!(args, {
            toolCallId: "call",
            messages: [],
            context: {}
        })
        expect(result).toMatchObject({ success: false, code: "invalid_selection" })
    })

    it("freezes preparation and appends out-of-order images once with permanent IDs", async () => {
        const map = (history: StoredMessage[]) =>
            dbMessagesToCore(history, ["vision"], { publicAssetBaseUrl: "https://media.test" })
        const asset = (variantIndex: number) => ({
            variantIndex,
            generatedImageId: `g${variantIndex}`,
            storageKey: `generations/me/${variantIndex}.png`
        })
        const before = user(2, [assistant(pending)])
        before.parts.push({ type: "file", mimeType: "image/png", data: "attachments/me/other.png" })
        const first = await map([before, assistant(pending)])
        const partial = assistant({
            ...pending,
            status: "completed",
            jobIds: ["a", "b"],
            generatedImageIds: ["g2"],
            assets: [asset(2)],
            variantOutcomes: [{ variantIndex: 2, status: "completed" }]
        })
        const second = user(3, [before, partial])
        expect(second.metadata.cardUpdates).toMatchObject([
            { status: "processing", assets: [{ variantIndex: 2 }] }
        ])
        const completed = assistant({
            ...pending,
            status: "completed",
            jobIds: ["a", "b"],
            generatedImageIds: ["g2", "g1"],
            assets: [asset(1), asset(2)],
            variantOutcomes: [
                { variantIndex: 1, status: "completed" },
                { variantIndex: 2, status: "completed" }
            ]
        })
        const third = user(4, [second, before, completed])
        const reply = (n: number): StoredMessage => ({
            ...assistant({}),
            messageId: `a${n}`,
            createdAt: n + 0.5,
            parts: [{ type: "text", text: "OK" }]
        })
        const history = [third, reply(3), second, reply(2), before, completed]
        expect(collectCardUpdates(history, 5)).toEqual([])
        expect(third.metadata.cardUpdates).toMatchObject([
            {
                status: "completed",
                assets: [{ variantIndex: 1 }],
                generatedImageIds: ["g1"],
                variants: [{ variantIndex: 1, status: "completed" }]
            }
        ])
        const replay = await map(history)
        expect(replay.slice(0, first.length)).toEqual(first)
        expect(JSON.stringify(replay)).not.toContain("private.png")
        expect(replay[1].content).toMatchObject([
            { output: { value: { status: "pending_confirmation", resolution: "2K", variants: 2 } } }
        ])
        expect(replay.at(-1)?.content).toMatchObject([
            { type: "text", text: expect.stringContaining("completed") },
            { type: "text" },
            { type: "file" },
            { type: "text", text: "Follow up 4" }
        ])
        const refs = (messages: StoredMessage[]) =>
            Object.fromEntries(
                buildPreparedImageReferences(messages, "me").map((r) => [r.key, r.id])
            )
        expect(refs(history)).toMatchObject(refs([second, before, partial]))
        expect(refs(history)[asset(2).storageKey]).toBe(
            second.metadata.cardUpdates?.[0].assets?.[0].referenceId
        )
        expect(new Set(Object.values(refs(history))).size).toBe(3)
    })

    it("retains a failed variant and only adds its recovery to the next turn", () => {
        const failed = { variantIndex: 2, status: "storing_failed", error: "retry" }
        const ready = { variantIndex: 1, status: "completed" }
        const card = {
            ...pending,
            jobIds: ["a", "b"],
            status: "completed",
            variantOutcomes: [ready, failed]
        }
        const first = user(2, [assistant(card)])
        expect(first.metadata.cardUpdates).toMatchObject([
            { status: "partial", variants: [ready, failed] }
        ])
        const recovered = assistant({
            ...card,
            variantOutcomes: [ready, { variantIndex: 2, status: "completed" }]
        })
        expect(collectCardUpdates([first, recovered], 3)).toEqual([
            {
                cardId: "card",
                kind: "silkscreen",
                status: "completed",
                variants: [{ variantIndex: 2, status: "completed" }]
            }
        ])
    })

    it("reports approval outcomes without changing historical request fields", () => {
        const computer = {
            success: true,
            kind: "computer_request",
            cardId: "c",
            status: "pending_confirmation",
            confirmationExpiresAt: 10
        }
        expect(collectCardUpdates([assistant(computer, "request_computer")], 11)).toMatchObject([
            { status: "expired" }
        ])
        const denied = { ...computer, status: "denied" }
        expect(preparationForModel("request_computer", {}, denied)).toEqual(computer)
        const memory = {
            success: true,
            kind: "prepared_memory_change",
            cardId: "m",
            operation: "add",
            content: "Bun",
            status: "completed",
            completedAt: "now",
            memoryId: "new"
        }
        expect(
            collectCardUpdates(
                [assistant(memory, "add_memory"), assistant(denied, "request_computer")],
                5
            )
        ).toMatchObject([
            { status: "completed", memoryId: "new", completedAt: "now" },
            { status: "denied" }
        ])
        expect(preparationForModel("add_memory", {}, memory)).toEqual({
            success: true,
            kind: memory.kind,
            cardId: "m",
            operation: "add",
            content: "Bun",
            status: "pending_confirmation"
        })
    })
})
