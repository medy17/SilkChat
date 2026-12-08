import { StatusPage } from "@/components/status-page"
import { Button } from "@/components/ui/button"
import { isBuildOutdated } from "@/lib/build-id"
import { reloadForStaleAsset } from "@/lib/stale-asset-recovery"
import { captureBrowserException } from "@/lib/telemetry/browser"
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router"
import { useEffect, useState } from "react"

/**
 * Shown in place of whatever crashed: one settings section, a whole page, or the whole app.
 * It can render outside every provider, so it must not depend on any of them.
 */
export function RecoveryPage({ error, reset }: ErrorComponentProps) {
    const router = useRouter()
    const [cause, setCause] = useState<"checking" | "outdated" | "crashed">("checking")

    useEffect(() => {
        // The page is on its way out, so there is nothing to explain.
        if (reloadForStaleAsset(error)) return

        let cancelled = false
        void isBuildOutdated().then((isOutdated) => {
            if (cancelled) return
            setCause(isOutdated ? "outdated" : "crashed")
            captureBrowserException(error, {
                surface: "recovery_page",
                outdated_build: isOutdated
            })
        })
        return () => {
            cancelled = true
        }
    }, [error])

    const handleRetry = () => {
        void router.invalidate()
        reset()
    }

    return (
        <div role="alert" aria-busy={cause === "checking"} className="h-full">
            {cause === "outdated" ? (
                <StatusPage
                    artwork="update"
                    title="SilkChat was updated"
                    description="This tab is on an older version that no longer works here. Refresh to get the latest one."
                >
                    <Button size="lg" onClick={() => window.location.reload()}>
                        Refresh
                    </Button>
                </StatusPage>
            ) : (
                <StatusPage
                    artwork={cause === "crashed" ? "crash" : null}
                    title="Something went wrong"
                    description="This page ran into an unexpected error. Try again, or head back home."
                >
                    <Button size="lg" onClick={handleRetry}>
                        Try again
                    </Button>
                    {/* A full load, so nothing from the crash carries over. */}
                    <Button size="lg" variant="outline" asChild>
                        <a href="/">Go home</a>
                    </Button>
                </StatusPage>
            )}
        </div>
    )
}
