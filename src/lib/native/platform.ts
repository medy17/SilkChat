/**
 * The Android app runs the same frontend in one of two ways:
 * - bundled: built with `VITE_NATIVE_APP=1` and served by Capacitor from `https://localhost`;
 * - live: a debug build that loads pages from the dev server through the tunnel, so frontend
 *   changes need only a reload. Detected at runtime from Capacitor's injected bridge.
 * Convex also bundles some of `src/lib`, where neither `import.meta.env` nor `window` exists.
 */
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {}

// Build-time only, so server and client render the same document.
export const IS_BUNDLED_APP = env.VITE_NATIVE_APP === "1"

const isCapacitorWebView = () =>
    typeof window !== "undefined" &&
    Boolean(
        (
            window as { Capacitor?: { isNativePlatform?: () => boolean } }
        ).Capacitor?.isNativePlatform?.()
    )

export const IS_NATIVE_APP = IS_BUNDLED_APP || isCapacitorWebView()

const trimOrigin = (value: string | undefined) => (value ?? "").trim().replace(/\/+$/, "")
const pageOrigin = () => (typeof window === "undefined" ? "" : window.location.origin)

// The deployed site that owns the `/api/*` routes (production, or the dev tunnel).
const APP_ORIGIN = trimOrigin(env.VITE_APP_ORIGIN)

// Better Auth also answers on the Convex site; the bundled app talks to it there directly.
const CONVEX_SITE_ORIGIN = trimOrigin(env.VITE_CONVEX_SITE_URL)

/** Where the app reaches Better Auth (`/api/auth/*`). A live app is on the site already. */
export const nativeAuthOrigin = () => (IS_BUNDLED_APP ? CONVEX_SITE_ORIGIN : pageOrigin())

/** Resolves a same-origin path against the site when the bundled app is running. */
export const appUrl = (path: string) => (IS_BUNDLED_APP ? `${APP_ORIGIN}${path}` : path)

/** The site's public URL, for links that must leave the app (share links, legal pages). */
export const siteOrigin = () => (IS_BUNDLED_APP ? APP_ORIGIN : pageOrigin())
