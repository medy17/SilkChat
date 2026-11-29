import { ChatError } from "@/lib/errors"
import type { Infer } from "convex/values"
import { internal } from "../_generated/api"
import type { Id } from "../_generated/dataModel"
import { httpAction } from "../_generated/server"
import { getUserIdentity } from "../lib/identity"
import type { Thread } from "../schema"

export const chatDELETE = httpAction(async (ctx, req) => {
    const { searchParams } = new URL(req.url)
    const threadId = searchParams.get("chatId")
    if (!threadId) return new ChatError("bad_request:api").toResponse()

    const session = await getUserIdentity(ctx.auth, { allowAnons: false })

    if ("error" in session) return new ChatError("unauthorized:chat").toResponse()

    let chat: Infer<typeof Thread> | null

    try {
        chat = await ctx.runQuery(internal.threads.getThreadById, {
            threadId: threadId as Id<"threads">
        })
    } catch {
        return new ChatError("not_found:chat").toResponse()
    }

    if (!chat) return new ChatError("not_found:chat").toResponse()

    if (chat.authorId !== session.id) return new ChatError("forbidden:chat").toResponse()

    if (!chat.isLive || !chat.currentStreamId) {
        return new Response(null, { status: 204 })
    }

    await ctx.runMutation(internal.streams.requestStopInternal, {
        threadId: threadId as Id<"threads">,
        userId: session.id
    })

    return new Response(null, { status: 204 })
})
