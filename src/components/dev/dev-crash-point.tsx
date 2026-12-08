import { canUseDevTools } from "@/lib/dev-tools"
import { useEffect } from "react"
import { create } from "zustand"

type CrashScope = "page" | "app"

const useDevCrashStore = create<{ scope: CrashScope | null }>(() => ({ scope: null }))

let mountedPagePoints = 0

/**
 * Crashes the nearest {@link DevCrashPoint} of that scope while rendering, as a real bug would.
 * Pages without a point of their own crash the app instead.
 */
export const triggerDevCrash = (scope: CrashScope, { asOutdatedBuild = false } = {}) => {
    // The dev server's build is always "dev", so any other id makes this tab look outdated to
    // the recovery page's own check.
    const pageBuildId = window.__SILK_BUILD_ID__
    if (asOutdatedBuild) window.__SILK_BUILD_ID__ = "outdated"
    useDevCrashStore.setState({ scope: scope === "page" && !mountedPagePoints ? "app" : scope })
    // The store update crashed and started the build check synchronously. Undo both, so "Try
    // again" recovers and a later real crash isn't blamed on an outdated build.
    window.setTimeout(() => {
        useDevCrashStore.setState({ scope: null })
        window.__SILK_BUILD_ID__ = pageBuildId
    })
}

/** Renders nothing until the dev dock's crash tool targets it. */
export function DevCrashPoint({ scope }: { scope: CrashScope }) {
    const isTriggered = useDevCrashStore((state) => state.scope === scope)

    useEffect(() => {
        if (scope !== "page") return
        mountedPagePoints += 1
        return () => {
            mountedPagePoints -= 1
        }
    }, [scope])

    if (canUseDevTools() && isTriggered) {
        throw new Error(`Forced ${scope} crash from the dev utility dock`)
    }
    return null
}
