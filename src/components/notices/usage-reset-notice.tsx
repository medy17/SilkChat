"use client"

import { EmptyStateArtwork } from "@/components/empty-state-artwork"
import { Logo } from "@/components/logo"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { ResetArtwork, UsageResetEffect } from "@/convex/lib/usage_resets"
import { RotateCcw, Ticket } from "lucide-react"

type NoticeDetails = UsageResetEffect & {
    artwork?: ResetArtwork
    heading?: string
    message?: string
}
export type UsageResetNotice = NoticeDetails & { createdAt: number }

const describeNotice = (notice: UsageResetEffect) => {
    if (notice.window === "five_hour") return "Your 5-hour limit is full again."
    if (notice.window === "weekly") {
        return notice.includesFiveHour
            ? "Up to a quarter of your monthly limit is back, and your 5-hour limit is full again."
            : "Up to a quarter of your monthly limit is back."
    }
    return notice.includesFiveHour
        ? "Your monthly and 5-hour limits are full again."
        : "Your monthly limit is full again."
}

type BankedReset = NoticeDetails & { id: string; expiresAt: number | null }

function describeBankedResets(tickets: BankedReset[]) {
    // Tickets arrive in expiry order, with non-expiring resets last.
    const [ticket] = tickets
    const date =
        ticket.expiresAt === null
            ? null
            : new Date(ticket.expiresAt).toLocaleDateString(undefined, { dateStyle: "long" })
    if (tickets.length > 1) {
        return date
            ? `You can use these resets one at a time. The first expires on ${date}.`
            : "You can use these resets one at a time. They never expire."
    }
    const expiry = date === null ? "It never expires." : `It expires on ${date}.`
    if (ticket.window === "five_hour")
        return `Use it later to restore your 5-hour allowance. ${expiry}`
    if (ticket.window === "weekly") {
        return ticket.includesFiveHour
            ? `Use it later to restore up to 25% of your monthly allowance and your full 5-hour allowance. ${expiry}`
            : `Use it later to restore up to 25% of your monthly allowance. ${expiry}`
    }
    return ticket.includesFiveHour
        ? `Use it later to restore both your monthly and 5-hour allowances. ${expiry}`
        : `Use it later to restore your monthly allowance. ${expiry}`
}

export type ResetNotice =
    | { kind: "instant"; reset: UsageResetNotice }
    | { kind: "banked"; tickets: BankedReset[] }

export const NOTICE_HEADING_CLASS =
    "font-bold text-2xl leading-tight text-foreground tracking-tight whitespace-pre-wrap [overflow-wrap:anywhere]"
export const NOTICE_MESSAGE_CLASS =
    "whitespace-pre-wrap text-pretty text-sm leading-relaxed [overflow-wrap:anywhere]"

export function defaultResetHeading(notice: ResetNotice) {
    if (notice.kind === "instant") return "Your usage has been reset"
    return notice.tickets.length === 1
        ? "You’ve received a Banked Reset"
        : `You’ve received ${notice.tickets.length} Banked Resets`
}

export function resetDescription(notice: ResetNotice) {
    return notice.kind === "instant"
        ? describeNotice(notice.reset)
        : describeBankedResets(notice.tickets)
}

export function ResetNoticeArtwork({
    artwork,
    kind
}: {
    artwork?: ResetArtwork
    kind: ResetNotice["kind"]
}) {
    const Icon = kind === "instant" ? RotateCcw : Ticket
    return artwork ? (
        <EmptyStateArtwork scene={artwork} className="mb-3 w-40 shrink-0" />
    ) : (
        <span className="relative mb-5 grid size-24 shrink-0 place-items-center rounded-full border-2 border-primary/20">
            <Logo />
            <span className="absolute -right-2 -bottom-2 grid size-9 place-items-center rounded-[var(--radius-lg)] border-2 border-card bg-primary text-primary-foreground shadow-sm">
                <Icon className="size-4" />
            </span>
        </span>
    )
}

export function UsageResetNoticeContent({ notice }: { notice: ResetNotice }) {
    const { artwork, heading, message } =
        notice.kind === "instant" ? notice.reset : notice.tickets[0]
    return (
        <>
            <ResetNoticeArtwork kind={notice.kind} artwork={artwork} />
            <div className="w-full max-w-md space-y-2">
                <DialogTitle dir="auto" className={NOTICE_HEADING_CLASS}>
                    {heading || defaultResetHeading(notice)}
                </DialogTitle>
                {message && (
                    <p dir="auto" className={NOTICE_MESSAGE_CLASS}>
                        {message}
                    </p>
                )}
                <DialogDescription className="text-pretty text-sm leading-relaxed">
                    {resetDescription(notice)}
                </DialogDescription>
            </div>
        </>
    )
}
