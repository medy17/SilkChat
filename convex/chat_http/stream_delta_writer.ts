import type { UIMessageChunk } from "ai"
import { internal } from "../_generated/api"
import type { Id } from "../_generated/dataModel"
import type { ActionCtx } from "../_generated/server"
import { STREAM_DELTA_FLUSH_INTERVAL_MS } from "../lib/stream_delta_cadence"

const DEFAULT_QUIET_STOP_CHECK_MS = 750
// Small enough that a full live-query window (STREAM_DELTA_QUERY_WINDOW rows)
// or recovery page stays well under Convex's per-transaction read limit.
export const MAX_DELTA_BATCH_BYTES = 64 * 1024
const MAX_TEXT_SPLIT_CHARS = 8 * 1024

const IMMEDIATE_CHUNK_TYPES = new Set<string>([
    "start",
    "data-auto-selected-tools",
    "tool-input-available",
    "tool-output-available",
    "tool-output-error",
    "file",
    "error",
    "finish"
])

const textEncoder = new TextEncoder()

const utf8ByteLength = (value: string) => textEncoder.encode(value).byteLength

export const coalesceStreamChunks = (chunks: UIMessageChunk[]): UIMessageChunk[] => {
    const merged: UIMessageChunk[] = []

    for (const chunk of chunks) {
        const previous = merged[merged.length - 1]
        if (
            previous &&
            chunk.type === "text-delta" &&
            previous.type === "text-delta" &&
            chunk.id === previous.id
        ) {
            merged[merged.length - 1] = {
                ...previous,
                delta: previous.delta + chunk.delta
            }
            continue
        }

        if (
            previous &&
            chunk.type === "reasoning-delta" &&
            previous.type === "reasoning-delta" &&
            chunk.id === previous.id
        ) {
            merged[merged.length - 1] = {
                ...previous,
                delta: previous.delta + chunk.delta
            }
            continue
        }

        if (
            previous &&
            chunk.type === "tool-input-delta" &&
            previous.type === "tool-input-delta" &&
            chunk.toolCallId === previous.toolCallId
        ) {
            merged[merged.length - 1] = {
                ...previous,
                inputTextDelta: previous.inputTextDelta + chunk.inputTextDelta
            }
            continue
        }

        merged.push(chunk)
    }

    return merged
}

const normalizeSingleChunkForBudget = (
    chunk: UIMessageChunk,
    maxBytes: number
): UIMessageChunk[] => {
    const serialized = JSON.stringify(chunk)
    if (utf8ByteLength(serialized) <= maxBytes) {
        return [chunk]
    }

    // A JSON-escaped character can take up to 6 bytes, so pieces of maxBytes / 8
    // characters always fit with room for the chunk envelope.
    const splitStep = Math.max(256, Math.min(MAX_TEXT_SPLIT_CHARS, Math.floor(maxBytes / 8)))

    if (chunk.type === "text-delta" || chunk.type === "reasoning-delta") {
        const splitChunks: UIMessageChunk[] = []
        const text = chunk.delta
        for (let offset = 0; offset < text.length; offset += splitStep) {
            splitChunks.push({
                ...chunk,
                delta: text.slice(offset, offset + splitStep)
            })
        }
        return splitChunks
    }

    if (chunk.type === "tool-input-delta") {
        const splitChunks: UIMessageChunk[] = []
        const text = chunk.inputTextDelta
        for (let offset = 0; offset < text.length; offset += splitStep) {
            splitChunks.push({
                ...chunk,
                inputTextDelta: text.slice(offset, offset + splitStep)
            })
        }
        return splitChunks
    }

    // Oversized tool inputs/outputs, file data URLs and other huge single chunks
    // are left out of the transient delta stream so sibling chunks are never
    // lost. A tool whose output is skipped shows as running until finalizeStream
    // persists the full part; crash recovery closes it as a failed call.
    console.warn("[cvx][chat][stream] Skipping oversized live delta chunk", {
        type: chunk.type,
        bytes: utf8ByteLength(serialized)
    })
    return []
}

export const partitionDeltaBatches = (
    rawChunks: UIMessageChunk[],
    maxBytes = MAX_DELTA_BATCH_BYTES
): string[] => {
    const coalesced = coalesceStreamChunks(rawChunks)
    const safeChunks: UIMessageChunk[] = []
    for (const chunk of coalesced) {
        safeChunks.push(...normalizeSingleChunkForBudget(chunk, maxBytes))
    }

    const batches: string[] = []
    let currentBatch: UIMessageChunk[] = []
    let currentBytes = 2 // "[]"

    for (const chunk of safeChunks) {
        const chunkJson = JSON.stringify(chunk)
        const chunkBytes = utf8ByteLength(chunkJson)
        const separatorBytes = currentBatch.length > 0 ? 1 : 0

        if (currentBatch.length > 0 && currentBytes + separatorBytes + chunkBytes > maxBytes) {
            batches.push(JSON.stringify(currentBatch))
            currentBatch = [chunk]
            currentBytes = 2 + chunkBytes
        } else {
            currentBatch.push(chunk)
            currentBytes += separatorBytes + chunkBytes
        }
    }

    if (currentBatch.length > 0) {
        batches.push(JSON.stringify(currentBatch))
    }

    return batches
}

export type StreamDeltaWriter = {
    write: (chunk: UIMessageChunk) => void
    flush: () => Promise<void>
    close: () => Promise<void>
    isStopped: () => boolean
}

export const createStreamDeltaWriter = ({
    ctx,
    streamId,
    threadId,
    onStop,
    flushIntervalMs = STREAM_DELTA_FLUSH_INTERVAL_MS,
    quietStopCheckMs = DEFAULT_QUIET_STOP_CHECK_MS,
    maxBatchBytes = MAX_DELTA_BATCH_BYTES
}: {
    ctx: Pick<ActionCtx, "runMutation" | "runQuery">
    streamId: Id<"streams">
    threadId: Id<"threads">
    onStop?: () => void
    flushIntervalMs?: number
    quietStopCheckMs?: number
    maxBatchBytes?: number
}): StreamDeltaWriter => {
    let pendingChunks: UIMessageChunk[] = []
    let nextSeq = 0
    let flushTimer: ReturnType<typeof setTimeout> | null = null
    let quietStopTimer: ReturnType<typeof setTimeout> | null = null
    let flushChain: Promise<void> = Promise.resolve()
    let stopped = false
    let closed = false
    let lastStopCheckAt = Date.now()

    const clearQuietStopTimer = () => {
        if (quietStopTimer) {
            clearTimeout(quietStopTimer)
            quietStopTimer = null
        }
    }

    const triggerStop = () => {
        if (stopped) return
        stopped = true
        pendingChunks = []
        if (flushTimer) {
            clearTimeout(flushTimer)
            flushTimer = null
        }
        clearQuietStopTimer()
        onStop?.()
    }

    const scheduleQuietStopCheck = () => {
        if (!onStop || quietStopCheckMs <= 0 || closed || stopped) return
        clearQuietStopTimer()
        quietStopTimer = setTimeout(() => {
            quietStopTimer = null
            if (closed || stopped) return
            if (Date.now() - lastStopCheckAt < quietStopCheckMs) {
                scheduleQuietStopCheck()
                return
            }
            void ctx
                .runQuery(internal.streams.isStreamStopped, { streamId })
                .then((isStoppedNow) => {
                    lastStopCheckAt = Date.now()
                    if (isStoppedNow) {
                        triggerStop()
                        return
                    }
                    scheduleQuietStopCheck()
                })
                .catch((error) => {
                    console.warn("[cvx][chat][stream] Failed to check stream stop state", {
                        threadId,
                        streamId,
                        error
                    })
                    scheduleQuietStopCheck()
                })
        }, quietStopCheckMs)
    }

    const drainPending = async () => {
        while (pendingChunks.length > 0 && !stopped) {
            const rawBatch = pendingChunks
            pendingChunks = []
            const encodedBatches = partitionDeltaBatches(rawBatch, maxBatchBytes)

            for (const encoded of encodedBatches) {
                if (stopped) return
                const seq = nextSeq++
                try {
                    const result = await ctx.runMutation(internal.streams.appendStreamDeltas, {
                        streamId,
                        threadId,
                        seq,
                        chunks: encoded
                    })
                    lastStopCheckAt = Date.now()
                    if (result?.stopped) {
                        triggerStop()
                        return
                    }
                } catch (error) {
                    console.error("[cvx][chat][stream] Failed to persist stream delta batch", {
                        threadId,
                        streamId,
                        seq,
                        error
                    })
                }
            }
        }
    }

    const scheduleImmediateFlush = () => {
        if (flushTimer) {
            clearTimeout(flushTimer)
            flushTimer = null
        }
        flushChain = flushChain.then(drainPending)
        return flushChain
    }

    const scheduleBatchedFlush = () => {
        if (flushTimer || stopped) return
        flushTimer = setTimeout(() => {
            flushTimer = null
            void scheduleImmediateFlush()
        }, flushIntervalMs)
    }

    scheduleQuietStopCheck()

    return {
        write: (chunk) => {
            if (stopped || closed) return
            pendingChunks.push(chunk)
            if (IMMEDIATE_CHUNK_TYPES.has(chunk.type)) {
                void scheduleImmediateFlush()
            } else {
                scheduleBatchedFlush()
            }
        },
        flush: async () => {
            await scheduleImmediateFlush()
        },
        close: async () => {
            closed = true
            clearQuietStopTimer()
            await scheduleImmediateFlush()
        },
        isStopped: () => stopped
    }
}
