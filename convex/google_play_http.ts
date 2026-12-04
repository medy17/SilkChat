import { internal } from "./_generated/api"
import { httpAction } from "./_generated/server"
import { parsePlayDeveloperNotification } from "./lib/google_play"
import { timingSafeEqual } from "./lib/lemon_squeezy"

const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" }
    })

/**
 * Pub/Sub push endpoint for Google Play Real-time Developer Notifications. The subscription's
 * push URL carries `?token=GOOGLE_PLAY_RTDN_TOKEN`. A notification only names a purchase
 * token; the sync refetches its state from Google. A non-2xx response makes Pub/Sub retry.
 */
export const googlePlayWebhook = httpAction(async (ctx, request) => {
    const secret = process.env.GOOGLE_PLAY_RTDN_TOKEN?.trim()
    if (!secret) return jsonResponse({ error: "Google Play notifications are not configured" }, 400)

    const token = new URL(request.url).searchParams.get("token") ?? ""
    if (!timingSafeEqual(token, secret)) return jsonResponse({ error: "Unauthorized" }, 401)

    let body: unknown
    try {
        body = await request.json()
    } catch {
        return jsonResponse({ error: "Invalid JSON payload" }, 400)
    }

    const notification = parsePlayDeveloperNotification(body)
    if (!notification) return jsonResponse({ error: "Invalid notification" }, 400)

    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim()
    const purchaseToken = notification.subscriptionNotification?.purchaseToken
    if (notification.packageName !== packageName || !purchaseToken) {
        // Test notifications and other apps' messages: acknowledge so Pub/Sub stops sending.
        return jsonResponse({ ok: true, ignored: true })
    }

    await ctx.runAction(internal.google_play.syncPurchaseTokenInternal, { purchaseToken })
    return jsonResponse({ ok: true })
})
