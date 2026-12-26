import { api } from "@/convex/_generated/api"
import { useQuery } from "convex-helpers/react/cache"
import { useEffect, useMemo } from "react"

const STORAGE_KEY = "DISK_CACHE:greeting-name"
const LEGACY_STORAGE_KEY = "DISK_CACHE:user-name"

export type GreetingSettings = { name: string | null; showsCommemorativeDays: boolean }

const readCache = (): (GreetingSettings & { userId: string }) | null => {
    try {
        localStorage.removeItem(LEGACY_STORAGE_KEY)
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (typeof parsed?.userId !== "string") return null
        // Entries from before the setting existed can't say whether it's on.
        if (typeof parsed.showsCommemorativeDays !== "boolean") return null
        return {
            userId: parsed.userId,
            name: typeof parsed.name === "string" ? parsed.name : null,
            showsCommemorativeDays: parsed.showsCommemorativeDays
        }
    } catch {
        return null
    }
}

/**
 * What the new-chat greeting needs from the account: the Customization name as written, falling
 * back to the account's first name, and whether the panda marks commemorative days. `undefined`
 * means they aren't known yet, so the greeting waits instead of showing one line and swapping to
 * another. The last answer is cached so returning sessions show it straight away.
 */
export function useGreetingSettings(
    userId: string | undefined,
    accountName: string | undefined,
    isPending: boolean
): GreetingSettings | undefined {
    const settings = useQuery(api.settings.getUserSettings, userId && !isPending ? {} : "skip")
    const cached = useMemo(readCache, [])

    const resolved = useMemo(
        () =>
            userId && settings
                ? {
                      name:
                          settings.customization?.name?.trim() ||
                          accountName?.trim().split(" ")[0] ||
                          null,
                      showsCommemorativeDays: settings.showCommemorativeDays !== false
                  }
                : undefined,
        [userId, settings, accountName]
    )

    useEffect(() => {
        if (!userId || !resolved) return
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId, ...resolved }))
        } catch {}
    }, [userId, resolved])

    if (resolved) return resolved
    // While the session loads the account isn't known yet; once it is, another account's
    // cached answer is ignored.
    if (cached && (isPending || cached.userId === userId)) return cached
    return undefined
}
