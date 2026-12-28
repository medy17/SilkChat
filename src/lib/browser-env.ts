type Env = {
    VITE_CONVEX_URL: string
    VITE_CONVEX_SITE_URL: string
    VITE_CONVEX_API_URL: string
    VITE_R2_PUBLIC_BASE_URL?: string
    VITE_CLOUDFLARE_IMAGE_HOST?: string
    VITE_LOCAL_IMAGE_OPTIMIZER_ENABLED?: string
    VITE_POSTHOG_KEY?: string
    VITE_POSTHOG_HOST?: string
    VITE_POSTHOG_ENVIRONMENT?: string
    VITE_APP_RELEASE?: string
    VITE_GOOGLE_ADS_ID?: string
    VITE_GOOGLE_SIGNUP_CONVERSION_LABEL?: string
    VITE_ENABLE_VOICE_INPUT?: string
    VITE_ENABLED_INTERNAL_PROVIDERS?: string
    VITE_ENABLE_LEGACY_DIRECT_INFERENCE_PROVIDERS?: string
    VITE_LEMONSQUEEZY_PRO_CHECKOUT_URL?: string
    VITE_LEMONSQUEEZY_CUSTOMER_PORTAL_URL?: string
}

export const browserEnv = (key: keyof Env) => {
    const viteEnv = (import.meta as unknown as { env?: Env }).env
    const processEnv =
        typeof process !== "undefined" ? (process.env as Partial<Record<keyof Env, string>>) : {}
    const value = (viteEnv?.[key] ?? processEnv[key])?.trim()
    if (!value) {
        throw new Error(`Missing environment variable(browser): ${key}`)
    }
    return value
}

export const optionalBrowserEnv = (key: keyof Env) =>
    (
        (import.meta as unknown as { env?: Env }).env?.[key] ??
        (typeof process !== "undefined"
            ? (process.env as Partial<Record<keyof Env, string>>)[key]
            : undefined)
    )?.trim()
