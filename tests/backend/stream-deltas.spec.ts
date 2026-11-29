import { convexTest } from "convex-test"
import { describe, expect, it, vi } from "vitest"
import { api, internal } from "../../convex/_generated/api"
import type { Id } from "../../convex/_generated/dataModel"
import {
    coalesceStreamChunks,
    createStreamDeltaWriter,
    partitionDeltaBatches
} from "../../convex/chat_http/stream_delta_writer"
import { reconstructStoredPartsFromDeltas } from "../../convex/lib/reconstruct_stream_parts"
import schema from "../../convex/schema"

const modules = import.meta.glob("../../convex/**/*.ts")

const createActiveStream = async () => {
    const t = convexTest(schema, modules)
    const ids = await t.run(async (ctx) => {
        const threadId = await ctx.db.insert("threads", {
            authorId: "user-1",
            title: "Chat",
            createdAt: 1,
            updatedAt: 1
        })
        const messageDocId = await ctx.db.insert("messages", {
            threadId,
            messageId: "assistant-1",
            role: "assistant",
            parts: [],
            metadata: {},
            createdAt: 2,
            updatedAt: 2
        })
        return { threadId, messageDocId }
    })

    const streamId = await t.mutation(internal.streams.appendStreamId, {
        threadId: ids.threadId,
        userId: "user-1",
        assistantMessageConvexId: ids.messageDocId
    })

    await t.mutation(internal.threads.updateThreadStreamingState, {
        threadId: ids.threadId,
        expectedStreamId: streamId,
        isLive: true,
        streamStartedAt: Date.now(),
        currentStreamId: streamId
    })

    return { t, ...ids, streamId }
}

describe("Convex streamDeltas lifecycle", () => {
    it("streams ordered delta batches with sliding cursor reads and owner isolation", async () => {
        const { t, threadId, streamId } = await createActiveStream()

        for (let seq = 0; seq < 3; seq++) {
            const res = await t.mutation(internal.streams.appendStreamDeltas, {
                streamId,
                threadId,
                seq,
                chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: `chunk-${seq}` }])
            })
            expect(res).toEqual({ ok: true, stopped: false })
        }

        const asOwner = t.withIdentity({ subject: "auth-1", userId: "user-1" })
        const firstRead = await asOwner.query(api.streams.getStreamDeltas, {
            threadId,
            streamId,
            afterSeq: -1
        })
        expect(firstRead).toMatchObject({
            streamId,
            assistantMessageId: "assistant-1",
            deltas: [
                { seq: 0, chunks: expect.stringContaining("chunk-0") },
                { seq: 1, chunks: expect.stringContaining("chunk-1") },
                { seq: 2, chunks: expect.stringContaining("chunk-2") }
            ]
        })

        // Sliding cursor only returns deltas strictly greater than afterSeq.
        const incrementalRead = await asOwner.query(api.streams.getStreamDeltas, {
            threadId,
            streamId,
            afterSeq: 1
        })
        expect(incrementalRead?.deltas).toHaveLength(1)
        expect(incrementalRead?.deltas[0]?.seq).toBe(2)

        // Another user cannot read someone else's stream deltas.
        const asOther = t.withIdentity({ subject: "auth-2", userId: "user-2" })
        const denied = await asOther.query(api.streams.getStreamDeltas, {
            threadId,
            streamId,
            afterSeq: -1
        })
        expect(denied).toBeNull()
    })

    it("stops an active stream, rejects subsequent deltas, and unlocks via safety finalize", async () => {
        const { t, threadId, streamId } = await createActiveStream()
        const asOwner = t.withIdentity({ subject: "auth-1", userId: "user-1" })

        const stopResult = await asOwner.mutation(api.streams.requestStop, { threadId })
        expect(stopResult).toEqual({ stopped: true, streamId })

        const stoppedFlag = await t.query(internal.streams.isStreamStopped, { streamId })
        expect(stoppedFlag).toBe(true)

        const appendAfterStop = await t.mutation(internal.streams.appendStreamDeltas, {
            streamId,
            threadId,
            seq: 0,
            chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: "late" }])
        })
        expect(appendAfterStop).toEqual({ ok: false, stopped: true })

        // Past the grace window, a turn that never finalized is unlocked.
        await t.run(async (ctx) => {
            await ctx.db.patch(streamId, { stopRequestedAt: Date.now() - 30_000 })
        })
        await t.mutation(internal.streams.forceFinalizeStoppedStream, { streamId, threadId })
        const thread = await t.run((ctx) => ctx.db.get(threadId))
        expect(thread?.isLive).toBe(false)
        expect(thread?.currentStreamId).toBeUndefined()
    })

    it("cleans up streamDeltas rows via deleteStreamDeltas and stale sweep", async () => {
        const { t, threadId, streamId } = await createActiveStream()

        await t.mutation(internal.streams.appendStreamDeltas, {
            streamId,
            threadId,
            seq: 0,
            chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: "a" }])
        })

        await t.mutation(internal.streams.deleteStreamDeltas, { streamId })
        const remaining = await t.run((ctx) =>
            ctx.db
                .query("streamDeltas")
                .withIndex("byStreamIdSeq", (q) => q.eq("streamId", streamId))
                .collect()
        )
        expect(remaining).toHaveLength(0)

        await t.run(async (ctx) => {
            await ctx.db.insert("streamDeltas", {
                streamId,
                threadId,
                seq: 99,
                chunks: "[]",
                createdAt: Date.now() - 2 * 60 * 60 * 1000
            })
        })
        await t.mutation(internal.streams.sweepStaleStreamDeltas, {})
        const afterSweep = await t.run((ctx) => ctx.db.query("streamDeltas").collect())
        expect(afterSweep).toHaveLength(0)
    })

    it("batches token deltas in StreamDeltaWriter and triggers onStop on stopped ack", async () => {
        const runMutation = vi
            .fn()
            .mockResolvedValueOnce({ ok: true, stopped: false })
            .mockResolvedValueOnce({ ok: false, stopped: true })
        const runQuery = vi.fn().mockResolvedValue(false)
        const onStop = vi.fn()

        const writer = createStreamDeltaWriter({
            ctx: { runMutation, runQuery },
            streamId: "stream-1" as Id<"streams">,
            threadId: "thread-1" as Id<"threads">,
            onStop,
            flushIntervalMs: 500,
            quietStopCheckMs: 0
        })

        writer.write({ type: "text-delta", id: "t1", delta: "hel" })
        writer.write({ type: "text-delta", id: "t1", delta: "lo" })
        await writer.flush()

        expect(runMutation).toHaveBeenCalledTimes(1)
        expect(runMutation).toHaveBeenCalledWith(internal.streams.appendStreamDeltas, {
            streamId: "stream-1",
            threadId: "thread-1",
            seq: 0,
            chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: "hello" }])
        })
        expect(onStop).not.toHaveBeenCalled()

        writer.write({ type: "text-delta", id: "t1", delta: " world" })
        await writer.close()

        expect(onStop).toHaveBeenCalledTimes(1)
        expect(writer.isStopped()).toBe(true)
    })

    it("coalesces adjacent deltas and splits/caps oversized batches without dropping sibling text", () => {
        const merged = coalesceStreamChunks([
            { type: "text-delta", id: "t1", delta: "a" },
            { type: "text-delta", id: "t1", delta: "b" },
            { type: "reasoning-delta", id: "r1", delta: "x" },
            { type: "reasoning-delta", id: "r1", delta: "y" }
        ])
        expect(merged).toEqual([
            { type: "text-delta", id: "t1", delta: "ab" },
            { type: "reasoning-delta", id: "r1", delta: "xy" }
        ])

        const batches = partitionDeltaBatches(
            [
                { type: "text-delta", id: "t1", delta: "before " },
                {
                    type: "file",
                    mediaType: "application/pdf",
                    url: `data:application/pdf;base64,${"A".repeat(10_000)}`
                },
                {
                    type: "tool-output-available",
                    toolCallId: "tc-1",
                    output: { huge: "B".repeat(10_000) }
                },
                {
                    type: "tool-input-delta",
                    toolCallId: "tc-2",
                    inputTextDelta: "\n".repeat(5_000)
                },
                { type: "text-delta", id: "t1", delta: "after" }
            ],
            2_048
        )

        expect(batches.every((batch) => new TextEncoder().encode(batch).byteLength <= 2_048)).toBe(
            true
        )
        const allChunks = batches.flatMap(
            (batch) =>
                JSON.parse(batch) as Array<{
                    type: string
                    delta?: string
                    inputTextDelta?: string
                }>
        )
        expect(allChunks.some((c) => c.type === "text-delta" && c.delta === "before ")).toBe(true)
        expect(allChunks.some((c) => c.type === "text-delta" && c.delta === "after")).toBe(true)
        // Huge file and tool output are left out of the live stream entirely.
        expect(allChunks.some((c) => c.type === "file")).toBe(false)
        expect(allChunks.some((c) => c.type === "tool-output-available")).toBe(false)
        // Escape-heavy tool input is split, not dropped, so the raw input stays intact.
        expect(
            allChunks
                .filter((c) => c.type === "tool-input-delta")
                .map((c) => c.inputTextDelta)
                .join("")
        ).toBe("\n".repeat(5_000))
    })

    it("unlocks a timed-out stream first, then rebuilds its answer across pages", async () => {
        vi.useFakeTimers()
        try {
            const { t, threadId, messageDocId, streamId } = await createActiveStream()

            await t.mutation(internal.streams.appendStreamDeltas, {
                streamId,
                threadId,
                seq: 0,
                chunks: JSON.stringify([
                    {
                        type: "start",
                        messageMetadata: { modelId: "model-a", modelName: "Model A" }
                    },
                    { type: "reasoning-delta", id: "r1", delta: "Step 1" },
                    {
                        type: "tool-input-available",
                        toolCallId: "tc-1",
                        toolName: "code_execution",
                        input: { code: "1+1" }
                    }
                ])
            })
            // Well past one recovery page, so the rebuild has to chain.
            for (let seq = 1; seq <= 120; seq++) {
                await t.mutation(internal.streams.appendStreamDeltas, {
                    streamId,
                    threadId,
                    seq,
                    chunks: JSON.stringify([{ type: "text-delta", id: "t1", delta: `${seq} ` }])
                })
            }

            // A crashed action past the hard timeout.
            await t.run(async (ctx) => {
                await ctx.db.patch(streamId, { createdAt: Date.now() - 12 * 60 * 1000 })
            })
            await t.mutation(internal.streams.checkStreamHealth, { streamId })

            // The thread is unlocked before any rebuild page runs.
            const thread = await t.run((ctx) => ctx.db.get(threadId))
            expect(thread?.isLive).toBe(false)

            await t.finishAllScheduledFunctions(vi.runAllTimers)

            const message = await t.run((ctx) => ctx.db.get(messageDocId))
            const expectedText = Array.from({ length: 120 }, (_, i) => `${i + 1} `).join("")
            expect(message?.parts).toEqual([
                { type: "reasoning", reasoning: "Step 1" },
                {
                    type: "tool-invocation",
                    toolInvocation: {
                        state: "result",
                        toolCallId: "tc-1",
                        toolName: "code_execution",
                        args: { code: "1+1" },
                        result: {
                            kind: "silkchat_tool_error",
                            code: "tool_execution_failed",
                            success: false
                        }
                    }
                },
                { type: "text", text: expectedText }
            ])
            expect(message?.metadata).toMatchObject({ modelId: "model-a", modelName: "Model A" })

            const remainingDeltas = await t.run((ctx) => ctx.db.query("streamDeltas").collect())
            expect(remainingDeltas).toHaveLength(0)
        } finally {
            vi.useRealTimers()
        }

        // Pure helper reconstructs tool invocations and local /r2 file keys accurately.
        const rebuilt = reconstructStoredPartsFromDeltas([
            {
                chunks: JSON.stringify([
                    {
                        type: "tool-input-available",
                        toolCallId: "tc-1",
                        toolName: "web_search",
                        input: { q: "convex" }
                    },
                    { type: "tool-output-available", toolCallId: "tc-1", output: { hits: 3 } },
                    { type: "file", mediaType: "image/png", url: "/r2?key=generations/u1/img.png" }
                ])
            }
        ])
        expect(rebuilt).toEqual([
            {
                type: "tool-invocation",
                toolInvocation: {
                    state: "result",
                    toolCallId: "tc-1",
                    toolName: "web_search",
                    args: { q: "convex" },
                    result: { hits: 3 }
                }
            },
            {
                type: "file",
                data: "generations/u1/img.png",
                mimeType: "image/png"
            }
        ])
    })
})
