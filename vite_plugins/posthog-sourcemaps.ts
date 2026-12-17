import posthog from "@posthog/rollup-plugin"

// Uploads source maps to PostHog on builds that have API credentials; null otherwise.
export function posthogSourcemaps(env: Record<string, string>) {
    const personalApiKey = env.POSTHOG_API_KEY?.trim()
    const projectId = env.POSTHOG_PROJECT_ID?.trim()
    if (!personalApiKey || !projectId) return null

    return posthog({
        personalApiKey,
        projectId,
        host: env.POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
        sourcemaps: {
            enabled: true,
            releaseName: "silkchat-web",
            releaseVersion:
                env.APP_RELEASE?.trim() || env.VERCEL_GIT_COMMIT_SHA?.trim() || "unknown",
            deleteAfterUpload: true
        }
    })
}
