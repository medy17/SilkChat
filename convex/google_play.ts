import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import { type ActionCtx, action, internalAction, internalMutation } from "./_generated/server"
import { BillingPlan } from "./schema/billing"
import { syncBillingPlan } from "./lib/billing_plan"
import {
    acknowledgePlaySubscription,
    fetchPlaySubscription,
    getGooglePlayConfig,
    summarizePlaySubscription
} from "./lib/google_play"
import { getUserIdentity } from "./lib/identity"

type SyncResult =
    | { status: "stored"; plan: "free" | "pro" }
    | { status: "unbound" | "ignored"; plan: null }

/**
 * Refetches one purchase token from the Play Developer API and replaces the stored row. The
 * caller's claims and the notification's contents are never trusted: the token is only a key.
 * `expectedUserId` is the signed-in app user confirming their own purchase.
 */
const syncPurchaseToken = async (
    ctx: ActionCtx,
    purchaseToken: string,
    expectedUserId?: string
): Promise<SyncResult> => {
    const config = getGooglePlayConfig()
    if (!config) throw new ConvexError("Google Play billing is not configured")

    const purchase = await fetchPlaySubscription(config, purchaseToken)
    const summary = summarizePlaySubscription(purchase, config.proProductIds)
    if (!summary) return { status: "ignored" as const, plan: null }

    // The app sets this to the user's ID when it starts the purchase.
    if (expectedUserId && summary.accountId && summary.accountId !== expectedUserId) {
        throw new ConvexError("This purchase belongs to a different SilkChat account")
    }

    const result: SyncResult = await ctx.runMutation(internal.google_play.storePlaySubscription, {
        purchaseToken,
        claimedUserId: summary.accountId ?? expectedUserId,
        productId: summary.productId,
        basePlanId: summary.basePlanId,
        orderId: summary.orderId,
        playState: summary.playState,
        status: summary.status,
        plan: summary.plan,
        renewsAt: summary.renewsAt,
        endsAt: summary.endsAt,
        linkedPurchaseToken: summary.linkedPurchaseToken,
        testPurchase: summary.testPurchase
    })

    // Acknowledge only once the entitlement is stored, so a refund-on-timeout can't follow a
    // purchase the app failed to record.
    if (result.status === "stored" && summary.needsAcknowledgement) {
        await acknowledgePlaySubscription(config, summary.productId, purchaseToken)
    }
    return result
}

export const verifyPurchase = action({
    args: { purchaseToken: v.string() },
    handler: async (ctx, { purchaseToken }): Promise<{ plan: "free" | "pro" }> => {
        const user = await getUserIdentity(ctx.auth, { allowAnons: false })
        if ("error" in user) throw new ConvexError("Sign in to subscribe")
        const result = await syncPurchaseToken(ctx, purchaseToken, user.id)
        if (result.status !== "stored") {
            throw new ConvexError("This purchase isn't a SilkChat Pro subscription")
        }
        return { plan: result.plan }
    }
})

export const syncPurchaseTokenInternal = internalAction({
    args: { purchaseToken: v.string() },
    handler: async (ctx, { purchaseToken }) => {
        await syncPurchaseToken(ctx, purchaseToken)
    }
})

export const storePlaySubscription = internalMutation({
    args: {
        purchaseToken: v.string(),
        claimedUserId: v.optional(v.string()),
        productId: v.string(),
        basePlanId: v.optional(v.string()),
        orderId: v.optional(v.string()),
        playState: v.string(),
        status: v.string(),
        plan: BillingPlan,
        renewsAt: v.optional(v.string()),
        endsAt: v.optional(v.string()),
        linkedPurchaseToken: v.optional(v.string()),
        testPurchase: v.boolean()
    },
    handler: async (
        ctx,
        { purchaseToken, claimedUserId, linkedPurchaseToken, ...fields }
    ): Promise<SyncResult> => {
        const byToken = (token: string) =>
            ctx.db
                .query("googlePlaySubscriptions")
                .withIndex("byPurchaseToken", (q) => q.eq("purchaseToken", token))
                .first()
        const [existing, replaced] = await Promise.all([
            byToken(purchaseToken),
            linkedPurchaseToken ? byToken(linkedPurchaseToken) : null
        ])

        // A token stays with the user it was first stored for.
        const userId = existing?.userId ?? replaced?.userId ?? claimedUserId
        if (!userId) return { status: "unbound" as const, plan: null }

        const now = Date.now()
        const isSuperseded = Boolean(existing?.supersededByPurchaseToken)
        const next = {
            userId,
            purchaseToken,
            ...fields,
            plan: isSuperseded ? ("free" as const) : fields.plan,
            supersededByPurchaseToken: existing?.supersededByPurchaseToken,
            updatedAt: now
        }
        if (existing) {
            await ctx.db.patch(existing._id, next)
        } else {
            await ctx.db.insert("googlePlaySubscriptions", { ...next, createdAt: now })
        }

        // Resubscribes and plan changes issue a new token; the old one stops granting Pro.
        if (replaced && !replaced.supersededByPurchaseToken) {
            await ctx.db.patch(replaced._id, {
                supersededByPurchaseToken: purchaseToken,
                plan: "free",
                updatedAt: now
            })
            if (replaced.userId !== userId) await syncBillingPlan(ctx, replaced.userId)
        }

        return { status: "stored" as const, plan: await syncBillingPlan(ctx, userId) }
    }
})
