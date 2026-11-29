import { v } from "convex/values"
import { internal } from "./_generated/api"
import type { Doc, Id } from "./_generated/dataModel"
import {
    type MutationCtx,
    internalMutation,
    internalQuery,
    mutation,
    query
} from "./_generated/server"
import { assertAccountNotDeleting } from "./lib/account_deletion_status"
import { getUserIdentity } from "./lib/identity"
import {
    applyDeltaRowsToStoredParts,
    extractRecoveredMetadata,
    settleUnfinishedToolCalls
} from "./lib/reconstruct_stream_parts"

// Rows are capped at MAX_DELTA_BATCH_BYTES (64 KiB), so a full window or
// recovery page stays a few MiB under Convex's per-transaction read limit.
export const STREAM_DELTA_QUERY_WINDOW = 64
const DELETE_DELTA_BATCH_SIZE = 200
const RECOVERY_PAGE_SIZE = 48
const STALE_DELTA_MAX_AGE_MS = 60 * 60 * 1000
const STOP_FORCE_FINALIZE_INITIAL_DELAY_MS = 5_000
const STOP_FORCE_FINALIZE_RETRY_DELAY_MS = 3_000
const STOP_GRACE_WINDOW_MS = 20_000
const STREAM_HEALTH_CHECK_INTERVAL_MS = 30_000
// Slightly past Convex's 10-minute action execution limit.
const STREAM_HARD_TIMEOUT_MS = 11 * 60 * 1000

export const getStreamsByThreadId = internalQuery({
    args: { threadId: v.id("threads") },
    handler: async ({ db }, { threadId }) => {
        return await db
            .query("streams")
            .withIndex("byThreadId", (q) => q.eq("threadId", threadId))
            .collect()
    }
})

export const appendStreamId = internalMutation({
    args: {
        threadId: v.id("threads"),
        ownerClientId: v.optional(v.string()),
        userId: v.string(),
        assistantMessageConvexId: v.id("messages")
    },
    handler: async (ctx, { threadId, ownerClientId, userId, assistantMessageConvexId }) => {
        await assertAccountNotDeleting(ctx, userId)
        const thread = await ctx.db.get(threadId)
        const message = await ctx.db.get(assistantMessageConvexId)
        if (
            !thread ||
            thread.authorId !== userId ||
            !message ||
            message.threadId !== threadId ||
            message.role !== "assistant"
        ) {
            throw new Error("Turn is no longer available")
        }
        const streamId = await ctx.db.insert("streams", {
            threadId,
            assistantMessageId: message.messageId,
            assistantMessageConvexId,
            ownerClientId,
            createdAt: Date.now()
        })
        await ctx.db.patch(threadId, { lastStreamId: streamId })
        await ctx.db.patch(assistantMessageConvexId, { generationStreamId: streamId })
        return streamId
    }
})

// Schedules the generation action and records its job id in one transaction,
// so a turn can never run without the watchdog knowing about it.
export const scheduleTurn = internalMutation({
    args: {
        streamId: v.id("streams"),
        job: v.any()
    },
    handler: async (ctx, { streamId, job }) => {
        const stream = await ctx.db.get(streamId)
        if (!stream || stream.finalizedAt !== undefined) {
            throw new Error("Stream is no longer available")
        }
        const jobId = await ctx.scheduler.runAfter(0, internal.chat_stream.runTurn, { job })
        await ctx.db.patch(streamId, { scheduledJobId: jobId })
        await ctx.scheduler.runAfter(
            STREAM_HEALTH_CHECK_INTERVAL_MS,
            internal.streams.checkStreamHealth,
            { streamId }
        )
    }
})

export const appendStreamDeltas = internalMutation({
    args: {
        streamId: v.id("streams"),
        threadId: v.id("threads"),
        seq: v.number(),
        chunks: v.string()
    },
    handler: async (ctx, { streamId, threadId, seq, chunks }) => {
        const stream = await ctx.db.get(streamId)
        if (!stream || stream.threadId !== threadId || stream.finalizedAt !== undefined) {
            return { ok: false as const, stopped: true as const }
        }
        if (stream.stopRequestedAt !== undefined) {
            return { ok: false as const, stopped: true as const }
        }

        await ctx.db.insert("streamDeltas", {
            streamId,
            threadId,
            seq,
            chunks,
            createdAt: Date.now()
        })

        return { ok: true as const, stopped: false as const }
    }
})

export const isStreamStopped = internalQuery({
    args: { streamId: v.id("streams") },
    handler: async ({ db }, { streamId }) => {
        const stream = await db.get(streamId)
        if (!stream || stream.finalizedAt !== undefined || stream.stopRequestedAt !== undefined) {
            return true
        }
        return false
    }
})

export const getStreamDeltas = query({
    args: {
        threadId: v.id("threads"),
        streamId: v.id("streams"),
        afterSeq: v.number()
    },
    handler: async ({ db, auth }, { threadId, streamId, afterSeq }) => {
        const user = await getUserIdentity(auth, { allowAnons: true })
        if ("error" in user) return null

        const thread = await db.get(threadId)
        if (!thread || thread.authorId !== user.id) return null

        const stream = await db.get(streamId)
        if (!stream || stream.threadId !== threadId) return null

        const deltas = await db
            .query("streamDeltas")
            .withIndex("byStreamIdSeq", (q) => q.eq("streamId", streamId).gt("seq", afterSeq))
            .order("asc")
            .take(STREAM_DELTA_QUERY_WINDOW)

        return {
            streamId,
            assistantMessageId: stream.assistantMessageId,
            finalizedAt: stream.finalizedAt,
            stopRequestedAt: stream.stopRequestedAt,
            deltas: deltas.map((delta) => ({
                seq: delta.seq,
                chunks: delta.chunks
            }))
        }
    }
})

const recoverAndFinalizeStream = async (
    ctx: MutationCtx,
    stream: Doc<"streams">,
    { wasStopped }: { wasStopped: boolean }
) => {
    // Unlock first, in a transaction that only touches a few documents, so the
    // thread can never stay live because rebuilding the answer failed. The
    // rebuild then runs in bounded pages.
    await ctx.db.patch(stream._id, { finalizedAt: Date.now() })
    const thread = await ctx.db.get(stream.threadId)
    if (thread && (thread.lastStreamId === stream._id || thread.currentStreamId === stream._id)) {
        await ctx.db.patch(stream.threadId, {
            isLive: false,
            currentStreamId: undefined,
            currentStreamOwnerClientId: undefined,
            streamStartedAt: undefined,
            updatedAt: Date.now()
        })
    }

    const message = stream.assistantMessageConvexId
        ? await ctx.db.get(stream.assistantMessageConvexId)
        : stream.assistantMessageId
          ? (
                await ctx.db
                    .query("messages")
                    .withIndex("byMessageId", (q) =>
                        q.eq("messageId", stream.assistantMessageId as string)
                    )
                    .collect()
            ).find(
                (candidate) =>
                    candidate.threadId === stream.threadId &&
                    candidate.generationStreamId === stream._id
            )
          : null

    if (
        message &&
        message.threadId === stream.threadId &&
        message.generationStreamId === stream._id &&
        message.parts.length === 0
    ) {
        await ctx.scheduler.runAfter(0, internal.streams.rebuildRecoveredMessage, {
            streamId: stream._id,
            messageDocId: message._id,
            afterSeq: -1,
            wasStopped
        })
        return
    }

    await scheduleDeltaCleanup(ctx, stream._id)
}

const scheduleDeltaCleanup = async (ctx: MutationCtx, streamId: Id<"streams">) => {
    const hasDeltas = await ctx.db
        .query("streamDeltas")
        .withIndex("byStreamIdSeq", (q) => q.eq("streamId", streamId))
        .first()
    if (hasDeltas) {
        await ctx.scheduler.runAfter(60_000, internal.streams.deleteStreamDeltas, { streamId })
    }
}

// One bounded page of crash recovery: applies the next RECOVERY_PAGE_SIZE delta
// rows on top of the parts already rebuilt, then chains the next page. Deltas
// are cleaned up only after the last page, so a page can never lose its input.
export const rebuildRecoveredMessage = internalMutation({
    args: {
        streamId: v.id("streams"),
        messageDocId: v.id("messages"),
        afterSeq: v.number(),
        wasStopped: v.boolean()
    },
    handler: async (ctx, { streamId, messageDocId, afterSeq, wasStopped }) => {
        const message = await ctx.db.get(messageDocId)
        // A retry or edit took the message over; leave its new turn alone.
        if (!message || message.generationStreamId !== streamId) {
            await scheduleDeltaCleanup(ctx, streamId)
            return
        }

        const rows = await ctx.db
            .query("streamDeltas")
            .withIndex("byStreamIdSeq", (q) => q.eq("streamId", streamId).gt("seq", afterSeq))
            .order("asc")
            .take(RECOVERY_PAGE_SIZE)
        const isLastPage = rows.length < RECOVERY_PAGE_SIZE

        let parts =
            rows.length > 0 ? applyDeltaRowsToStoredParts(message.parts, rows) : message.parts
        if (isLastPage) {
            parts = settleUnfinishedToolCalls(parts)
            if (parts.length === 0 && !wasStopped) {
                parts = [
                    {
                        type: "error",
                        error: {
                            code: "stream_error",
                            message: "Generation was interrupted. Please try again."
                        }
                    }
                ]
            }
        }
        const recoveredMetadata = afterSeq < 0 ? extractRecoveredMetadata(rows) : undefined

        if (parts !== message.parts || recoveredMetadata) {
            await ctx.db.patch(message._id, {
                parts,
                ...(recoveredMetadata
                    ? { metadata: { ...message.metadata, ...recoveredMetadata } }
                    : {}),
                updatedAt: Date.now()
            })
        }

        if (isLastPage) {
            await scheduleDeltaCleanup(ctx, streamId)
            return
        }

        await ctx.scheduler.runAfter(0, internal.streams.rebuildRecoveredMessage, {
            streamId,
            messageDocId,
            afterSeq: rows[rows.length - 1].seq,
            wasStopped
        })
    }
})

const requestStopForUserThread = async (
    ctx: MutationCtx,
    { threadId, userId }: { threadId: Id<"threads">; userId: string }
) => {
    const thread = await ctx.db.get(threadId)
    if (!thread || thread.authorId !== userId) {
        return { stopped: false as const }
    }

    if (!thread.isLive || !thread.currentStreamId) {
        return { stopped: false as const }
    }

    const streamId = thread.currentStreamId as Id<"streams">
    const stream = await ctx.db.get(streamId)
    if (!stream || stream.threadId !== threadId || stream.finalizedAt !== undefined) {
        await ctx.db.patch(threadId, {
            isLive: false,
            currentStreamId: undefined,
            currentStreamOwnerClientId: undefined,
            streamStartedAt: undefined
        })
        return { stopped: true as const }
    }

    if (stream.stopRequestedAt === undefined) {
        await ctx.db.patch(streamId, { stopRequestedAt: Date.now() })
        await ctx.scheduler.runAfter(
            STOP_FORCE_FINALIZE_INITIAL_DELAY_MS,
            internal.streams.forceFinalizeStoppedStream,
            { streamId, threadId }
        )
    }

    return { stopped: true as const, streamId }
}

export const requestStop = mutation({
    args: { threadId: v.id("threads") },
    handler: async (ctx, { threadId }) => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: true })
        if ("error" in user) return { stopped: false as const }
        return await requestStopForUserThread(ctx, { threadId, userId: user.id })
    }
})

export const requestStopInternal = internalMutation({
    args: {
        threadId: v.id("threads"),
        userId: v.string()
    },
    handler: async (ctx, args) => requestStopForUserThread(ctx, args)
})

// Watchdog for scheduled generation actions: detects OOMs, 10-minute action kills,
// or deploy interruptions via `_scheduled_functions` and reconstructs any streamed
// partial answer from `streamDeltas` before unlocking the thread.
export const checkStreamHealth = internalMutation({
    args: { streamId: v.id("streams") },
    handler: async (ctx, { streamId }) => {
        const stream = await ctx.db.get(streamId)
        if (!stream || stream.finalizedAt !== undefined) return

        const scheduled = stream.scheduledJobId
            ? await ctx.db.system.get(stream.scheduledJobId)
            : null
        const stateKind = scheduled?.state.kind
        const isTerminalJob =
            stateKind === "failed" || stateKind === "canceled" || stateKind === "success"
        const isTimedOut = Date.now() - stream.createdAt >= STREAM_HARD_TIMEOUT_MS

        if (isTerminalJob || isTimedOut) {
            await recoverAndFinalizeStream(ctx, stream, {
                wasStopped: stream.stopRequestedAt !== undefined
            })
            return
        }

        await ctx.scheduler.runAfter(
            STREAM_HEALTH_CHECK_INTERVAL_MS,
            internal.streams.checkStreamHealth,
            { streamId }
        )
    }
})

// Safety net after Stop: waits while the action is still winding down (up to the
// grace window) so its own finalizeStream can commit full metadata + uploads; if
// the action died or hangs, reconstructs the partial answer from streamDeltas.
export const forceFinalizeStoppedStream = internalMutation({
    args: {
        streamId: v.id("streams"),
        threadId: v.id("threads")
    },
    handler: async (ctx, { streamId, threadId }) => {
        const stream = await ctx.db.get(streamId)
        if (!stream || stream.threadId !== threadId || stream.finalizedAt !== undefined) {
            return
        }

        const scheduled = stream.scheduledJobId
            ? await ctx.db.system.get(stream.scheduledJobId)
            : null
        // No job id yet means scheduleTurn hasn't committed; treat it as running
        // until the grace window ends.
        const isStillRunning = stream.scheduledJobId
            ? scheduled?.state.kind === "pending" || scheduled?.state.kind === "inProgress"
            : true
        const withinGraceWindow =
            stream.stopRequestedAt !== undefined &&
            Date.now() - stream.stopRequestedAt < STOP_GRACE_WINDOW_MS

        if (isStillRunning && withinGraceWindow) {
            await ctx.scheduler.runAfter(
                STOP_FORCE_FINALIZE_RETRY_DELAY_MS,
                internal.streams.forceFinalizeStoppedStream,
                { streamId, threadId }
            )
            return
        }

        await recoverAndFinalizeStream(ctx, stream, { wasStopped: true })
    }
})

export const deleteStreamDeltas = internalMutation({
    args: { streamId: v.id("streams") },
    handler: async (ctx, { streamId }) => {
        const batch = await ctx.db
            .query("streamDeltas")
            .withIndex("byStreamIdSeq", (q) => q.eq("streamId", streamId))
            .take(DELETE_DELTA_BATCH_SIZE)

        for (const row of batch) {
            await ctx.db.delete(row._id)
        }

        if (batch.length === DELETE_DELTA_BATCH_SIZE) {
            await ctx.scheduler.runAfter(0, internal.streams.deleteStreamDeltas, { streamId })
        }
    }
})

export const sweepStaleStreamDeltas = internalMutation({
    args: {},
    handler: async (ctx) => {
        const cutoff = Date.now() - STALE_DELTA_MAX_AGE_MS
        const batch = await ctx.db
            .query("streamDeltas")
            .withIndex("byCreatedAt", (q) => q.lt("createdAt", cutoff))
            .take(DELETE_DELTA_BATCH_SIZE)

        for (const row of batch) {
            await ctx.db.delete(row._id)
        }

        if (batch.length === DELETE_DELTA_BATCH_SIZE) {
            await ctx.scheduler.runAfter(0, internal.streams.sweepStaleStreamDeltas, {})
        }
    }
})
