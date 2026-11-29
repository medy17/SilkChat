import { v } from "convex/values"

export const ResumableStream = v.object({
    finalizedAt: v.optional(v.number()),
    stopRequestedAt: v.optional(v.number()),
    threadId: v.id("threads"),
    assistantMessageId: v.optional(v.string()),
    assistantMessageConvexId: v.optional(v.id("messages")),
    scheduledJobId: v.optional(v.id("_scheduled_functions")),
    ownerClientId: v.optional(v.string()),
    createdAt: v.number()
})

export const StreamDelta = v.object({
    streamId: v.id("streams"),
    threadId: v.id("threads"),
    seq: v.number(),
    // JSON-encoded UIMessageChunk[] batch for this sequence step.
    chunks: v.string(),
    createdAt: v.number()
})
