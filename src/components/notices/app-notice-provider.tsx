"use client"

import { UsageResetTicketsDialog } from "@/components/credits/usage-reset-tickets-dialog"
import {
    type ModerationNotice,
    ModerationNoticeContent
} from "@/components/moderation/moderation-notice"
import { api } from "@/convex/_generated/api"
import { useSession } from "@/hooks/auth-hooks"
import { optionalBrowserEnv } from "@/lib/browser-env"
import {
    clearPastDueRenewalDismissal,
    dismissPastDueRenewalNudge,
    shouldShowPastDueRenewalNudge
} from "@/lib/past-due-renewal"
import { dismissProWelcome, shouldShowProWelcome } from "@/lib/pro-welcome"
import { useUsageResetTicketsStore } from "@/lib/usage-reset-tickets-store"
import { useNavigate } from "@tanstack/react-router"
import { useMutation, useQuery } from "convex/react"
import { useEffect, useState } from "react"
import { PastDueRenewalDialog } from "../onboarding/past-due-renewal-dialog"
import { ProWelcomeDialog } from "../onboarding/pro-welcome-dialog"
import { NoticeDialog } from "./notice-dialog"
import { type ResetNotice, UsageResetNoticeContent } from "./usage-reset-notice"
import { useNoticePreview } from "./use-notice-preview"

export type RequiredNotice = { kind: "moderation"; notice: ModerationNotice } | ResetNotice

export function AppNoticeProvider({ paused }: { paused: boolean }) {
    const { data: session } = useSession()
    if (!session?.user.id) return null
    return <SessionNotices key={session.session.id} userId={session.user.id} paused={paused} />
}

function SessionNotices({ userId, paused }: { userId: string; paused: boolean }) {
    const navigate = useNavigate()
    const moderation = useQuery(api.moderation.getMyModerationNotices)
    const instant = useQuery(api.usage_resets.getMyUsageResetNotice)
    const banked = useQuery(api.usage_resets.getMyBankedResetNotices)
    const billing = useQuery(api.billing.getMyBillingSummary)
    const acknowledgeCase = useMutation(api.moderation.acknowledgeModerationCase)
    const acknowledgeInstant = useMutation(api.usage_resets.dismissMyUsageResetNotice)
    const acknowledgeBanked = useMutation(api.usage_resets.acknowledgeBankedResets)
    const ticketsOpen = useUsageResetTicketsStore((state) => state.open)
    // Impersonation deliberately leaves the real user's receipts untouched.
    const [seen, setSeen] = useState(() => new Set<string>())
    const { preview, clearPreview } = useNoticePreview()
    const [saving, setSaving] = useState(false)
    const [failed, setFailed] = useState<string | null>(null)
    const [billingNotice, setBillingNotice] = useState<"renewal" | "welcome" | null>(null)
    const [, setLastCheck] = useState(Date.now)
    const now = Date.now()
    const tickets =
        banked?.filter(
            (ticket) =>
                !seen.has(ticket.id) && (ticket.expiresAt === null || ticket.expiresAt > now)
        ) ?? []
    const expiry = tickets[0]?.expiresAt
    useEffect(() => {
        if (!expiry) return
        // Convex subscriptions don't invalidate just because a deadline passes.

        let timer: ReturnType<typeof setTimeout>
        const checkExpiry = () => {
            const remaining = expiry - Date.now()
            if (remaining <= 0) setLastCheck(Date.now())
            else timer = setTimeout(checkExpiry, Math.min(2_000_000_000, remaining))
        }
        checkExpiry()
        return () => clearTimeout(timer)
    }, [expiry])

    const pendingCase = moderation?.cases.find((item) => !seen.has(item.id))
    // Wait for higher-priority queries before showing a lower-priority notice.
    const ready = moderation !== undefined && instant !== undefined && banked !== undefined
    let required: {
        notice: RequiredNotice
        ids: string[]
        persist: () => Promise<unknown>
    } | null = null
    if (moderation && pendingCase) {
        required = {
            ids: [pendingCase.id],
            persist: () => acknowledgeCase({ caseId: pendingCase.id }),
            notice: {
                kind: "moderation",
                notice: {
                    moderationCase: pendingCase,
                    activeStrikes: moderation.standing.activeStrikes,
                    strikeLimit: moderation.standing.strikeLimit
                }
            }
        }
    } else if (moderation !== undefined && instant && !seen.has(instant.id)) {
        required = {
            ids: [instant.id],
            persist: () => acknowledgeInstant({ seenAt: instant.createdAt }),
            notice: { kind: "instant", reset: instant }
        }
    } else if (ready && tickets.length && !ticketsOpen) {
        // Acknowledging a batch should never skip a different message or illustration.
        const [first] = tickets
        const group = tickets.filter(
            (ticket) =>
                ticket.artwork === first.artwork &&
                ticket.heading === first.heading &&
                ticket.message === first.message
        )
        const grantIds = group.map((ticket) => ticket.id)
        required = {
            ids: grantIds,
            persist: () => acknowledgeBanked({ grantIds }),
            notice: { kind: "banked", tickets: group }
        }
    }
    const blocked = paused || !ready || !!required || !!preview || ticketsOpen || saving
    const subscription = billing?.subscription
    const subscriptionId = subscription?.lemonSqueezySubscriptionId
    useEffect(() => {
        setBillingNotice(null)
        if (blocked || !billing) return
        const status = subscription?.status
        if (status !== "past_due") clearPastDueRenewalDismissal({ userId })
        const next =
            status === "past_due" &&
            shouldShowPastDueRenewalNudge({ userId, status, subscriptionId })
                ? "renewal"
                : shouldShowProWelcome({
                        userId,
                        plan: billing.plan,
                        status,
                        subscriptionId,
                        createdAt: subscription?.createdAt
                    })
                  ? "welcome"
                  : null
        if (!next) return
        const timer = setTimeout(() => setBillingNotice(next), 1000)
        return () => clearTimeout(timer)
    }, [blocked, billing, subscription, subscriptionId, userId])

    const dismissBilling = () => {
        if (preview) {
            clearPreview()
            return
        }
        if (subscriptionId) {
            const dismiss =
                billingNotice === "renewal" ? dismissPastDueRenewalNudge : dismissProWelcome
            dismiss({ userId, subscriptionId })
        }
        setBillingNotice(null)
    }
    if (paused) return null
    const notice = preview ?? required?.notice
    if (notice && notice.kind !== "renewal" && notice.kind !== "welcome") {
        const key = preview ? "preview" : (required?.ids.join(",") ?? "")
        const acknowledge = async (secondary: boolean) => {
            if (saving) return
            setSaving(true)
            setFailed(null)
            try {
                if (preview) clearPreview()
                else if (required) {
                    await required.persist()
                    setSeen((previous) => new Set([...previous, ...required.ids]))
                }
            } catch {
                setFailed(key)
                return
            } finally {
                setSaving(false)
            }
            if (secondary && notice.kind === "moderation") void navigate({ to: "/settings/safety" })
            if (secondary && notice.kind === "banked" && !preview)
                useUsageResetTicketsStore.getState().show()
        }
        return (
            <NoticeDialog
                key={key}
                pending={saving}
                error={failed === key}
                onAcknowledge={acknowledge}
                primary={notice.kind === "moderation" ? "I Understand" : "Got It"}
                secondary={
                    notice.kind === "moderation"
                        ? notice.notice.moderationCase.canAppeal
                            ? "Appeal"
                            : "View in Safety"
                        : notice.kind === "banked"
                          ? "View Resets"
                          : undefined
                }
            >
                {notice.kind === "moderation" ? (
                    <ModerationNoticeContent notice={notice.notice} />
                ) : (
                    <UsageResetNoticeContent notice={notice} />
                )}
            </NoticeDialog>
        )
    }
    const optional = preview?.kind ?? (blocked ? null : billingNotice)
    return (
        <>
            <PastDueRenewalDialog
                isOpen={optional === "renewal"}
                renewalUrl={optionalBrowserEnv("VITE_LEMONSQUEEZY_CUSTOMER_PORTAL_URL")}
                onDismiss={dismissBilling}
            />
            <ProWelcomeDialog isOpen={optional === "welcome"} onDismiss={dismissBilling} />
            <UsageResetTicketsDialog />
        </>
    )
}
