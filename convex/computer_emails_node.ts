"use node"

import type { BetterAuthOptions } from "better-auth"
import { v } from "convex/values"
import { internalAction } from "./_generated/server"
import { authComponent } from "./auth"

/** Email templates need Node, which is why this isn't with the rest of the computer's actions. */
export const sendDeletionNotice = internalAction({
    args: {
        authUserId: v.string(),
        daysLeft: v.number(),
        reason: v.union(v.literal("dormant"), v.literal("storage")),
        idempotencyKey: v.string()
    },
    handler: async (ctx, { authUserId, daysLeft, reason, idempotencyKey }) => {
        const adapter = authComponent.adapter(ctx)({} as BetterAuthOptions)
        const user = (await adapter.findOne({
            model: "user",
            where: [{ field: "id", value: authUserId }]
        })) as { email?: unknown; emailVerified?: unknown; name?: unknown } | null
        if (typeof user?.email !== "string" || user.emailVerified !== true) return

        const { sendComputerDeletionNoticeEmail } = await import("../src/lib/email")
        await sendComputerDeletionNoticeEmail({
            email: user.email,
            name: typeof user.name === "string" ? user.name : undefined,
            daysLeft,
            reason,
            idempotencyKey
        })
    }
})
