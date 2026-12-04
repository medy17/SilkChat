// The Play Console subscription and base plan that unlock Pro. The server keeps its own list
// (GOOGLE_PLAY_PRO_PRODUCT_IDS) and never trusts what the app says it bought.
const PRO_PRODUCT_ID = import.meta.env.VITE_GOOGLE_PLAY_PRO_PRODUCT_ID || "silkchat_pro"
const PRO_BASE_PLAN_ID = import.meta.env.VITE_GOOGLE_PLAY_PRO_BASE_PLAN_ID || "monthly"

const loadPurchases = () => import("@capgo/native-purchases")

export class PlayPurchaseCancelled extends Error {}

/** Play's localized price for Pro, e.g. "RM 39.90", or null if the store can't say. */
export const getPlayProPrice = async () => {
    const { NativePurchases, PURCHASE_TYPE } = await loadPurchases()
    const { products } = await NativePurchases.getProducts({
        productIdentifiers: [PRO_PRODUCT_ID],
        productType: PURCHASE_TYPE.SUBS
    })
    return products.find((product) => product.identifier === PRO_BASE_PLAN_ID)?.priceString ?? null
}

/**
 * Runs the Play purchase sheet, then has the server confirm and acknowledge the purchase.
 * `accountId` becomes the purchase's obfuscated account ID, which binds it to this user.
 */
export const purchaseProOnPlay = async ({
    accountId,
    verify
}: {
    accountId: string
    verify: (args: { purchaseToken: string }) => Promise<unknown>
}) => {
    const { NativePurchases, PURCHASE_TYPE } = await loadPurchases()
    let purchaseToken: string | undefined
    try {
        const transaction = await NativePurchases.purchaseProduct({
            productIdentifier: PRO_PRODUCT_ID,
            planIdentifier: PRO_BASE_PLAN_ID,
            productType: PURCHASE_TYPE.SUBS,
            appAccountToken: accountId,
            // The server acknowledges once it has stored the entitlement.
            autoAcknowledgePurchases: false
        })
        purchaseToken = transaction.purchaseToken
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (/cancel/i.test(message)) throw new PlayPurchaseCancelled()
        throw error
    }
    if (!purchaseToken) throw new Error("Google Play didn't return a purchase")
    await verify({ purchaseToken })
}

/**
 * Re-sends any subscription Play holds for this device's account. Recovers a purchase whose
 * confirmation never reached the server (app killed mid-purchase, network loss).
 */
export const resyncPlayPurchases = async (
    verify: (args: { purchaseToken: string }) => Promise<unknown>
) => {
    const { NativePurchases, PURCHASE_TYPE } = await loadPurchases()
    const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS })
    for (const purchase of purchases) {
        if (!purchase.purchaseToken) continue
        // A purchase made under another SilkChat account is refused; that's expected here.
        await verify({ purchaseToken: purchase.purchaseToken }).catch(() => undefined)
    }
}

export const openPlaySubscriptions = async () => {
    const { NativePurchases } = await loadPurchases()
    await NativePurchases.manageSubscriptions()
}
