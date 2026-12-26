import type { GreetingSettings } from "@/hooks/use-greeting-settings"
import { useDevPandaPreview } from "@/lib/dev-overrides"
import {
    getPandaGreeting,
    getPandaMoments,
    isSamePandaDay,
    rollPandaGreeting
} from "@/lib/panda-calendar"
import { getUserCountry } from "@/lib/user-country"
import { useEffect, useMemo, useState } from "react"

/** When the tab opened, or when someone last came back to it on a different day. */
function useLastReturn() {
    const [lastReturn, setLastReturn] = useState(() => new Date())

    useEffect(() => {
        const update = () =>
            setLastReturn((current) => {
                const now = new Date()
                return isSamePandaDay(now, current) ? current : now
            })
        window.addEventListener("focus", update)
        document.addEventListener("visibilitychange", update)
        return () => {
            window.removeEventListener("focus", update)
            document.removeEventListener("visibilitychange", update)
        }
    }, [])

    return lastReturn
}

/**
 * What the panda says and how she looks on a day she marks, or null on an ordinary one. She waits
 * for the account's settings, as the greeting does.
 */
export function usePandaGreeting({
    settings,
    accountCreatedAt,
    isEnabled
}: {
    settings: GreetingSettings | undefined
    accountCreatedAt: Date | string | number | undefined
    // A new chat with nothing in it yet. Each one draws again.
    isEnabled: boolean
}) {
    const { name, showsCommemorativeDays } = settings ?? {}
    const preview = useDevPandaPreview()
    const lastReturn = useLastReturn()
    const joinedAt = accountCreatedAt ? new Date(accountCreatedAt).getTime() : undefined

    // biome-ignore lint/correctness/useExhaustiveDependencies: a new chat or a dev reroll draws again.
    const { rolls, openedAt } = useMemo(
        () => ({ rolls: rollPandaGreeting(), openedAt: new Date() }),
        [isEnabled, preview?.reroll]
    )
    const today = lastReturn > openedAt ? lastReturn : openedAt

    return useMemo(() => {
        if (!isEnabled || name === undefined || showsCommemorativeDays === undefined) return null
        const moments = getPandaMoments({
            date: preview?.date ?? today,
            country: preview?.country ?? getUserCountry(),
            joinedAt: joinedAt === undefined ? undefined : new Date(joinedAt)
        })
        return getPandaGreeting(moments, {
            name,
            // A previewed day always shows, even one that skips half of new chats.
            rolls: preview ? { ...rolls, minor: 0 } : rolls,
            showsCommemorativeDays
        })
    }, [isEnabled, name, preview, today, joinedAt, rolls, showsCommemorativeDays])
}
