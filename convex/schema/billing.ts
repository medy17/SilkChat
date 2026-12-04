import { v } from "convex/values"

export const BillingPlan = v.union(v.literal("free"), v.literal("pro"))

export const LemonSqueezySubscription = v.object({
    userId: v.string(),
    lemonSqueezySubscriptionId: v.string(),
    lemonSqueezyCustomerId: v.optional(v.string()),
    lemonSqueezyOrderId: v.optional(v.string()),
    lemonSqueezyProductId: v.optional(v.string()),
    lemonSqueezyVariantId: v.optional(v.string()),
    status: v.string(),
    plan: BillingPlan,
    renewsAt: v.optional(v.string()),
    endsAt: v.optional(v.string()),
    trialEndsAt: v.optional(v.string()),
    createdAt: v.optional(v.number()),
    updatedAt: v.number(),
    lastEventId: v.string()
})

export const LemonSqueezyWebhookEvent = v.object({
    eventId: v.string(),
    eventName: v.string(),
    userId: v.optional(v.string()),
    subscriptionId: v.optional(v.string()),
    processedAt: v.number()
})

// One row per Google Play purchase token. Rows are replaced wholesale from the Play Developer
// API, never from a notification's contents. `status` uses the Lemon Squeezy vocabulary so the
// billing page reads both sources the same way.
export const GooglePlaySubscription = v.object({
    userId: v.string(),
    purchaseToken: v.string(),
    productId: v.string(),
    basePlanId: v.optional(v.string()),
    orderId: v.optional(v.string()),
    playState: v.string(),
    status: v.string(),
    plan: BillingPlan,
    renewsAt: v.optional(v.string()),
    endsAt: v.optional(v.string()),
    // A newer token that replaced this one (resubscribe, plan change). Superseded rows never
    // grant Pro.
    supersededByPurchaseToken: v.optional(v.string()),
    testPurchase: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number()
})
