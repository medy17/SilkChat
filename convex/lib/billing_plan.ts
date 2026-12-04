import type { Doc } from "../_generated/dataModel"
import type { MutationCtx, QueryCtx } from "../_generated/server"
import { getEffectiveBillingPlan, selectEffectiveSubscription } from "./lemon_squeezy"

export type BillingSubscriptionSource =
    | ({ source: "lemon_squeezy" } & Doc<"lemonSqueezySubscriptions">)
    | ({ source: "google_play" } & Doc<"googlePlaySubscriptions">)

/** Every subscription a user holds, from each store, tagged with where it was bought. */
export const listUserSubscriptions = async (
    ctx: QueryCtx | MutationCtx,
    userId: string
): Promise<BillingSubscriptionSource[]> => {
    const [lemonSqueezy, googlePlay] = await Promise.all([
        ctx.db
            .query("lemonSqueezySubscriptions")
            .withIndex("byUser", (q) => q.eq("userId", userId))
            .collect(),
        ctx.db
            .query("googlePlaySubscriptions")
            .withIndex("byUser", (q) => q.eq("userId", userId))
            .collect()
    ])
    return [
        ...lemonSqueezy.map((row) => ({ source: "lemon_squeezy" as const, ...row })),
        ...googlePlay.map((row) => ({ source: "google_play" as const, ...row }))
    ]
}

export const getEffectiveUserSubscription = async (ctx: QueryCtx | MutationCtx, userId: string) =>
    selectEffectiveSubscription(await listUserSubscriptions(ctx, userId))

/** Recomputes the account plan from every store's subscriptions and writes it. */
export const syncBillingPlan = async (ctx: MutationCtx, userId: string) => {
    const [subscriptions, existingAccount] = await Promise.all([
        listUserSubscriptions(ctx, userId),
        ctx.db
            .query("prototypeCreditAccounts")
            .withIndex("byUser", (q) => q.eq("userId", userId))
            .first()
    ])
    const plan = getEffectiveBillingPlan(subscriptions)
    const now = Date.now()
    const nextAccount = {
        userId,
        enabled: existingAccount?.enabled ?? true,
        plan,
        monthlyBasicCredits: existingAccount?.monthlyBasicCredits,
        monthlyProCredits: existingAccount?.monthlyProCredits,
        creditPeriodAnchorAt: existingAccount?.creditPeriodAnchorAt ?? now,
        updatedAt: now
    }

    if (existingAccount?._id) {
        await ctx.db.patch(existingAccount._id, nextAccount)
    } else {
        await ctx.db.insert("prototypeCreditAccounts", nextAccount)
    }
    return plan
}
