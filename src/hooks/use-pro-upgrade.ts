import { api } from "@/convex/_generated/api"
import { useSession } from "@/hooks/auth-hooks"
import { buildLemonSqueezyCheckoutUrl } from "@/lib/billing"
import { optionalBrowserEnv } from "@/lib/browser-env"
import { IS_NATIVE_APP } from "@/lib/native/platform"
import { useConvexQuery } from "@convex-dev/react-query"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useAction } from "convex/react"
import { useMemo } from "react"
import { toast } from "sonner"

const PLAY_SUBSCRIPTIONS_URL = "https://play.google.com/store/account/subscriptions"

export type SubscriptionSource = "lemon_squeezy" | "google_play"

/**
 * How this surface sells Pro. The web links to the hosted checkout; the Android app must use
 * Google Play Billing and may not link to any other way to pay.
 */
export function useProUpgrade({ enabled = true }: { enabled?: boolean } = {}) {
    const session = useSession()
    const user = session.user
    const billingSummary = useConvexQuery(
        api.billing.getMyBillingSummary,
        enabled && user?.id ? {} : "skip"
    )
    const billingUserId =
        billingSummary && !("error" in billingSummary) ? billingSummary.userId : null

    const checkoutUrl = optionalBrowserEnv("VITE_LEMONSQUEEZY_PRO_CHECKOUT_URL")
    const href = useMemo(() => {
        if (IS_NATIVE_APP || !checkoutUrl || !billingUserId) return null
        return buildLemonSqueezyCheckoutUrl({
            checkoutUrl,
            userId: billingUserId,
            email: user?.email,
            name: user?.name
        })
    }, [billingUserId, checkoutUrl, user?.email, user?.name])

    const verifyPurchase = useAction(api.google_play.verifyPurchase)
    const purchase = useMutation({
        mutationFn: async () => {
            if (!billingUserId) throw new Error("Billing isn't ready yet")
            const { purchaseProOnPlay } = await import("@/lib/native/play-billing")
            await purchaseProOnPlay({ accountId: billingUserId, verify: verifyPurchase })
        },
        onSuccess: () => toast.success("You're on Pro"),
        onError: async (error) => {
            const { PlayPurchaseCancelled } = await import("@/lib/native/play-billing")
            if (error instanceof PlayPurchaseCancelled) return
            toast.error(error.message || "The purchase didn't go through")
        }
    })

    // Play shows its own localized price in the purchase sheet; the card should match it.
    const playPrice = useQuery({
        queryKey: ["play-pro-price"],
        queryFn: async () => (await import("@/lib/native/play-billing")).getPlayProPrice(),
        enabled: IS_NATIVE_APP && enabled,
        staleTime: Number.POSITIVE_INFINITY,
        retry: false
    })

    return IS_NATIVE_APP
        ? {
              href: null,
              onUpgrade: billingUserId ? () => purchase.mutate() : undefined,
              isPending: purchase.isPending,
              priceLabel: playPrice.data ?? null
          }
        : { href, onUpgrade: undefined, isPending: false, priceLabel: null }
}

/** Where an existing subscription is managed, given the store it was bought in. */
export function getManageSubscriptionAction(source: SubscriptionSource | undefined) {
    if (source === "google_play") {
        return IS_NATIVE_APP
            ? {
                  onManage: async () =>
                      (await import("@/lib/native/play-billing")).openPlaySubscriptions()
              }
            : { href: PLAY_SUBSCRIPTIONS_URL }
    }
    // Lemon Squeezy subscriptions are managed on the web; the app doesn't link out to them.
    if (IS_NATIVE_APP) return null
    const portalUrl = optionalBrowserEnv("VITE_LEMONSQUEEZY_CUSTOMER_PORTAL_URL")
    return portalUrl ? { href: portalUrl } : null
}
