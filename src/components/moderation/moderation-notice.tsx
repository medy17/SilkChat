"use client"

import {
    type CaseDetailsData,
    StrikeMeter,
    formatModerationDate
} from "@/components/moderation/case-details"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Card } from "@/components/ui/card"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { getRemainingStrikesCopy } from "@/convex/lib/moderation"
import { useSession } from "@/hooks/auth-hooks"
import { cn } from "@/lib/utils"
import { ShieldAlert, UserIcon } from "lucide-react"

export type ModerationNotice = {
    moderationCase: CaseDetailsData & { canAppeal: boolean }
    activeStrikes: number
    strikeLimit: number
}

const getInitials = (name: string) =>
    name
        .trim()
        .split(/s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase()

export function ModerationNoticeContent({ notice }: { notice: ModerationNotice }) {
    const { data: session } = useSession()
    const user = session?.user
    const initials = user?.name ? getInitials(user.name) : ""
    const { moderationCase } = notice
    const isStrike = moderationCase.action === "strike"
    return (
        <>
            <div className="relative mb-5 h-24 w-24">
                <Avatar className="size-24 rounded-full border-2 border-primary/20 bg-secondary">
                    <AvatarImage
                        src={user?.image || undefined}
                        alt=""
                        className="rounded-full object-cover"
                    />
                    <AvatarFallback className="rounded-full border-0 bg-secondary text-2xl shadow-none">
                        {initials || <UserIcon className="size-8" />}
                    </AvatarFallback>
                </Avatar>
                <div
                    className={cn(
                        "absolute -right-2 -bottom-2 grid size-9 place-items-center rounded-lg border-2 border-card shadow-sm",
                        isStrike
                            ? "bg-warning text-warning-foreground"
                            : "bg-secondary text-secondary-foreground"
                    )}
                >
                    <ShieldAlert className="size-4" />
                </div>
            </div>

            <DialogTitle className="max-w-md font-bold text-2xl text-foreground tracking-tight">
                Your account received a {isStrike ? "strike" : "warning"}
            </DialogTitle>

            <Card className="mt-6 w-full max-w-md gap-2 p-4 text-left shadow-none">
                <DialogDescription className="text-foreground text-sm leading-relaxed">
                    {moderationCase.violation}
                </DialogDescription>
                <p className="text-muted-foreground text-xs">
                    {[
                        moderationCase.policyReference,
                        moderationCase.expiresAt !== null &&
                            `Expires ${formatModerationDate(moderationCase.expiresAt)}`
                    ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
            </Card>

            {isStrike && (
                <div className="mt-5 flex flex-col items-center gap-2">
                    <StrikeMeter active={notice.activeStrikes} limit={notice.strikeLimit} />
                    <p className="text-muted-foreground text-xs">
                        {getRemainingStrikesCopy(notice.activeStrikes, notice.strikeLimit)}
                    </p>
                </div>
            )}
        </>
    )
}
