import { describe, expect, it } from "vitest"
import {
    type PlaySubscriptionPurchase,
    parsePlayDeveloperNotification,
    summarizePlaySubscription
} from "../../convex/lib/google_play"

const PRO = new Set(["silkchat_pro"])
const NOW = Date.parse("2026-12-03T12:00:00Z")

const purchase = (
    overrides: Partial<PlaySubscriptionPurchase> = {},
    lineItem: NonNullable<PlaySubscriptionPurchase["lineItems"]>[number] = {}
): PlaySubscriptionPurchase => ({
    subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    externalAccountIdentifiers: { obfuscatedExternalAccountId: "user_1" },
    lineItems: [
        {
            productId: "silkchat_pro",
            expiryTime: "2027-01-03T12:00:00Z",
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: "monthly" },
            ...lineItem
        }
    ],
    ...overrides
})

describe("summarizePlaySubscription", () => {
    it("grants Pro to an active renewing subscription and reports its renewal", () => {
        expect(summarizePlaySubscription(purchase(), PRO, NOW)).toMatchObject({
            plan: "pro",
            status: "active",
            renewsAt: "2027-01-03T12:00:00.000Z",
            endsAt: undefined,
            accountId: "user_1",
            needsAcknowledgement: false
        })
    })

    it("keeps a cancelled subscription on Pro until it expires, then drops it", () => {
        const cancelled = purchase(
            { subscriptionState: "SUBSCRIPTION_STATE_CANCELED" },
            { autoRenewingPlan: { autoRenewEnabled: false } }
        )
        expect(summarizePlaySubscription(cancelled, PRO, NOW)).toMatchObject({
            plan: "pro",
            status: "cancelled",
            renewsAt: undefined,
            endsAt: "2027-01-03T12:00:00.000Z"
        })
        expect(
            summarizePlaySubscription(cancelled, PRO, Date.parse("2027-01-04T00:00:00Z"))?.plan
        ).toBe("free")
    })

    it("honours the grace period and drops Pro once payment is on hold", () => {
        const grace = purchase(
            { subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" },
            { expiryTime: "2026-12-01T00:00:00Z" }
        )
        expect(summarizePlaySubscription(grace, PRO, NOW)).toMatchObject({
            plan: "pro",
            status: "past_due"
        })
        expect(
            summarizePlaySubscription(
                { ...grace, subscriptionState: "SUBSCRIPTION_STATE_ON_HOLD" },
                PRO,
                NOW
            )
        ).toMatchObject({ plan: "free", status: "unpaid" })
    })

    it("grants nothing while a purchase is pending", () => {
        expect(
            summarizePlaySubscription(
                purchase({ subscriptionState: "SUBSCRIPTION_STATE_PENDING" }),
                PRO,
                NOW
            )?.plan
        ).toBe("free")
    })

    it("asks for acknowledgement only for an active, unacknowledged purchase", () => {
        const pending = { acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" }
        expect(summarizePlaySubscription(purchase(pending), PRO, NOW)?.needsAcknowledgement).toBe(
            true
        )
        expect(
            summarizePlaySubscription(
                purchase({ ...pending, subscriptionState: "SUBSCRIPTION_STATE_PENDING" }),
                PRO,
                NOW
            )?.needsAcknowledgement
        ).toBe(false)
    })

    it("ignores products that aren't a configured Pro subscription", () => {
        expect(summarizePlaySubscription(purchase({}, { productId: "other" }), PRO, NOW)).toBeNull()
    })
})

describe("parsePlayDeveloperNotification", () => {
    const push = (payload: unknown) => ({
        message: { data: btoa(JSON.stringify(payload)), messageId: "1" },
        subscription: "projects/p/subscriptions/s"
    })

    it("decodes the notification inside a Pub/Sub push", () => {
        expect(
            parsePlayDeveloperNotification(
                push({
                    packageName: "dev.silkchat.app",
                    subscriptionNotification: { purchaseToken: "token", notificationType: 4 }
                })
            )
        ).toEqual({
            packageName: "dev.silkchat.app",
            subscriptionNotification: { purchaseToken: "token", notificationType: 4 }
        })
    })

    it("rejects bodies that aren't a Pub/Sub push", () => {
        expect(parsePlayDeveloperNotification({})).toBeNull()
        expect(parsePlayDeveloperNotification({ message: { data: "not base64 json" } })).toBeNull()
    })
})
