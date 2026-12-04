import { getGoogleAccessToken } from "./google_auth"
import type { BillingPlan } from "./lemon_squeezy"

const ANDROID_PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher"
const ANDROID_PUBLISHER_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3"

export type GooglePlayConfig = {
    packageName: string
    proProductIds: Set<string>
    clientEmail: string
    privateKey: string
}

const readEnv = (name: string) => process.env[name]?.trim() || undefined

export const getGooglePlayConfig = (): GooglePlayConfig | null => {
    const packageName = readEnv("GOOGLE_PLAY_PACKAGE_NAME")
    const productIds = readEnv("GOOGLE_PLAY_PRO_PRODUCT_IDS")
    const clientEmail = readEnv("GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL")
    const privateKey = readEnv("GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY")?.replace(/\\n/g, "\n")
    if (!packageName || !productIds || !clientEmail || !privateKey) return null
    return {
        packageName,
        proProductIds: new Set(
            productIds
                .split(",")
                .map((id) => id.trim())
                .filter(Boolean)
        ),
        clientEmail,
        privateKey
    }
}

// The fields of a SubscriptionPurchaseV2 this app reads.
// https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2
export type PlaySubscriptionPurchase = {
    subscriptionState?: string
    acknowledgementState?: string
    latestOrderId?: string
    linkedPurchaseToken?: string
    testPurchase?: object
    externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string }
    lineItems?: Array<{
        productId?: string
        expiryTime?: string
        latestSuccessfulOrderId?: string
        autoRenewingPlan?: { autoRenewEnabled?: boolean }
        offerDetails?: { basePlanId?: string }
    }>
}

export type PlaySubscriptionSummary = {
    productId: string
    basePlanId?: string
    orderId?: string
    playState: string
    status: string
    plan: BillingPlan
    renewsAt?: string
    endsAt?: string
    linkedPurchaseToken?: string
    testPurchase: boolean
    accountId?: string
    needsAcknowledgement: boolean
}

// Play states mapped onto the Lemon Squeezy statuses the billing page already explains.
const PLAY_STATUS: Record<string, string> = {
    SUBSCRIPTION_STATE_ACTIVE: "active",
    SUBSCRIPTION_STATE_CANCELED: "cancelled",
    SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "past_due",
    SUBSCRIPTION_STATE_ON_HOLD: "unpaid",
    SUBSCRIPTION_STATE_PAUSED: "paused",
    SUBSCRIPTION_STATE_EXPIRED: "expired",
    SUBSCRIPTION_STATE_PENDING: "pending",
    SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: "expired"
}

/**
 * Reduces a Play subscription to what billing stores. Pro needs a configured product and an
 * entitled state: active or cancelled until expiry, and the grace period Google asks apps to
 * honour while it retries payment. On hold, paused and pending grant nothing.
 */
export const summarizePlaySubscription = (
    purchase: PlaySubscriptionPurchase,
    proProductIds: ReadonlySet<string>,
    now = Date.now()
): PlaySubscriptionSummary | null => {
    const lineItem = purchase.lineItems?.find(
        (item) => item.productId && proProductIds.has(item.productId)
    )
    if (!lineItem?.productId) return null

    const playState = purchase.subscriptionState ?? "SUBSCRIPTION_STATE_UNSPECIFIED"
    const expiresAt = lineItem.expiryTime ? Date.parse(lineItem.expiryTime) : Number.NaN
    const hasExpiry = Number.isFinite(expiresAt)
    const isEntitled =
        playState === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ||
        ((playState === "SUBSCRIPTION_STATE_ACTIVE" ||
            playState === "SUBSCRIPTION_STATE_CANCELED") &&
            hasExpiry &&
            expiresAt > now)
    const autoRenews = lineItem.autoRenewingPlan?.autoRenewEnabled === true
    const expiry = hasExpiry ? new Date(expiresAt).toISOString() : undefined

    return {
        productId: lineItem.productId,
        basePlanId: lineItem.offerDetails?.basePlanId,
        orderId: lineItem.latestSuccessfulOrderId ?? purchase.latestOrderId,
        playState,
        status: PLAY_STATUS[playState] ?? "unknown",
        plan: isEntitled ? "pro" : "free",
        renewsAt: autoRenews ? expiry : undefined,
        endsAt: autoRenews ? undefined : expiry,
        linkedPurchaseToken: purchase.linkedPurchaseToken,
        testPurchase: Boolean(purchase.testPurchase),
        accountId: purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId,
        needsAcknowledgement:
            playState === "SUBSCRIPTION_STATE_ACTIVE" &&
            purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING"
    }
}

const playRequest = async (
    config: GooglePlayConfig,
    path: string,
    init: { method: "GET" | "POST" } = { method: "GET" }
) => {
    const accessToken = await getGoogleAccessToken(config.clientEmail, config.privateKey, [
        ANDROID_PUBLISHER_SCOPE
    ])
    const response = await fetch(
        `${ANDROID_PUBLISHER_BASE}/applications/${encodeURIComponent(config.packageName)}${path}`,
        {
            method: init.method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                ...(init.method === "POST" ? { "Content-Type": "application/json" } : {})
            },
            ...(init.method === "POST" ? { body: "{}" } : {})
        }
    )
    if (!response.ok) {
        throw new Error(
            `Google Play ${init.method} ${path.split("/tokens/")[0]} failed: ${response.status} ${await response.text()}`
        )
    }
    return response
}

export const fetchPlaySubscription = async (config: GooglePlayConfig, purchaseToken: string) => {
    const response = await playRequest(
        config,
        `/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`
    )
    return (await response.json()) as PlaySubscriptionPurchase
}

const subscriptionTokenPath = (productId: string, purchaseToken: string, action: string) =>
    `/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:${action}`

// Play refunds a purchase that isn't acknowledged within three days.
export const acknowledgePlaySubscription = async (
    config: GooglePlayConfig,
    productId: string,
    purchaseToken: string
) => {
    await playRequest(config, subscriptionTokenPath(productId, purchaseToken, "acknowledge"), {
        method: "POST"
    })
}

// Stops renewal; access continues until the paid period ends, like a Lemon Squeezy cancel.
export const cancelPlaySubscription = async (productId: string, purchaseToken: string) => {
    const config = getGooglePlayConfig()
    if (!config) return { skipped: true as const }
    await playRequest(config, subscriptionTokenPath(productId, purchaseToken, "cancel"), {
        method: "POST"
    })
    return { cancelled: true as const }
}

type PubSubPushBody = { message?: { data?: unknown } }

export type PlayDeveloperNotification = {
    packageName?: string
    subscriptionNotification?: { purchaseToken?: string; notificationType?: number }
    testNotification?: object
}

/** Decodes a Pub/Sub push body into the Real-time Developer Notification it carries. */
export const parsePlayDeveloperNotification = (body: unknown): PlayDeveloperNotification | null => {
    const data = (body as PubSubPushBody | null)?.message?.data
    if (typeof data !== "string" || !data) return null
    try {
        const parsed = JSON.parse(atob(data)) as unknown
        return parsed && typeof parsed === "object" ? (parsed as PlayDeveloperNotification) : null
    } catch {
        return null
    }
}
