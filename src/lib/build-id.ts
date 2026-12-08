import { createIsomorphicFn } from "@tanstack/react-start"

// Replaced in the server bundle only (see vite.config.ts). In client code it would give its
// chunk, and every chunk importing that one, a new name on each deploy.
declare const __BUILD_ID__: string | undefined

declare global {
    interface Window {
        __SILK_BUILD_ID__?: string
    }
}

const BUILD_CHECK_TIMEOUT_MS = 3_000

export const getServerBuildId = () => (typeof __BUILD_ID__ === "undefined" ? null : __BUILD_ID__)

/** The build rendering this page. Only the server knows it; the page keeps it on `window`. */
export const readPageBuildId = createIsomorphicFn()
    .server(getServerBuildId)
    .client((): string | null => null)

export const buildIdScript = (buildId: string) =>
    `window.__SILK_BUILD_ID__=${JSON.stringify(buildId)}`

/** Whether a newer build has gone live since this tab loaded. Unknown counts as no. */
export const isBuildOutdated = async () => {
    const pageBuildId = window.__SILK_BUILD_ID__
    if (!pageBuildId) return false
    try {
        const response = await fetch("/api/build", {
            cache: "no-store",
            signal: AbortSignal.timeout(BUILD_CHECK_TIMEOUT_MS)
        })
        if (!response.ok) return false
        const { buildId } = (await response.json()) as { buildId: string | null }
        return Boolean(buildId) && buildId !== pageBuildId
    } catch {
        return false
    }
}
