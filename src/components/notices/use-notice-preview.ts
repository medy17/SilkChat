import { useEffect, useState } from "react"
import type { ModerationNotice } from "@/components/moderation/moderation-notice"
import type { RequiredNotice } from "./app-notice-provider"
import {
    DEFAULT_STRIKE_EXPIRY_DAYS,
    MODERATION_STRIKE_LIMIT,
    addDays
} from "@/convex/lib/moderation"
import {
    DEV_OPEN_MODERATION_NOTICE_EVENT,
    DEV_OPEN_PRO_WELCOME_EVENT,
    DEV_OPEN_RENEWAL_NUDGE_EVENT,
    DEV_OPEN_USAGE_RESET_NOTICE_EVENT,
    type DevModerationNoticeAction
} from "../onboarding/dev-onboarding"
type Preview = RequiredNotice | { kind: "renewal" } | { kind: "welcome" }

const buildDevModerationNotice = (action: DevModerationNoticeAction): ModerationNotice => {
    const now = Date.now()
    const isStrike = action === "strike"
    return {
        moderationCase: {
            caseId: "SC-DEV2K7QX",
            action,
            violation: isStrike
                ? "Automated bulk extraction of model responses."
                : "Repeated attempts to generate content that harasses a named person.",
            policyReference: isStrike
                ? "Terms of Service §5.1 Restrictions"
                : "Terms of Service §5.2 Prohibited conduct",
            policyAnchor: isStrike ? "section-5-1" : "section-5-2",
            contentAction: isStrike ? null : "The affected messages were removed.",
            strikeNumber: isStrike ? 2 : null,
            strikeLimit: isStrike ? MODERATION_STRIKE_LIMIT : null,
            expiresAt: isStrike ? addDays(now, DEFAULT_STRIKE_EXPIRY_DAYS) : null,
            endsAt: null,
            state: "active",
            createdAt: now,
            canAppeal: true,
            appeal: null,
            updates: []
        },
        activeStrikes: isStrike ? 2 : 0,
        strikeLimit: MODERATION_STRIKE_LIMIT
    }
}

export function useNoticePreview() {
    const [preview, setPreview] = useState<Preview | null>(null)
    useEffect(() => {
        if (!import.meta.env.DEV) return
        const showCase = (event: Event) =>
            setPreview({
                kind: "moderation",
                notice: buildDevModerationNotice(
                    (event as CustomEvent<DevModerationNoticeAction>).detail
                )
            })
        const showReset = (event: Event) =>
            setPreview(
                (event as CustomEvent).detail === "banked"
                    ? {
                          kind: "banked",
                          tickets: [
                              {
                                  id: "preview",
                                  artwork: "usage-reset",
                                  window: "monthly",
                                  includesFiveHour: true,
                                  expiresAt: addDays(Date.now(), 30)
                              }
                          ]
                      }
                    : {
                          kind: "instant",
                          reset: {
                              window: "monthly",
                              includesFiveHour: true,
                              createdAt: Date.now()
                          }
                      }
            )
        const renewal = () => setPreview({ kind: "renewal" })
        const welcome = () => setPreview({ kind: "welcome" })
        document.addEventListener(DEV_OPEN_MODERATION_NOTICE_EVENT, showCase)
        document.addEventListener(DEV_OPEN_USAGE_RESET_NOTICE_EVENT, showReset)
        document.addEventListener(DEV_OPEN_RENEWAL_NUDGE_EVENT, renewal)
        document.addEventListener(DEV_OPEN_PRO_WELCOME_EVENT, welcome)
        return () => {
            document.removeEventListener(DEV_OPEN_MODERATION_NOTICE_EVENT, showCase)
            document.removeEventListener(DEV_OPEN_USAGE_RESET_NOTICE_EVENT, showReset)
            document.removeEventListener(DEV_OPEN_RENEWAL_NUDGE_EVENT, renewal)
            document.removeEventListener(DEV_OPEN_PRO_WELCOME_EVENT, welcome)
        }
    }, [])

    return { preview, clearPreview: () => setPreview(null) }
}
