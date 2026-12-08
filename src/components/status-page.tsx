import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

const ARTWORK = {
    "not-found": "bg-[url('/artwork/404-day.webp')] dark:bg-[url('/artwork/404-night.webp')]",
    crash: "bg-[url('/artwork/crash-day.webp')] dark:bg-[url('/artwork/crash-night.webp')]",
    update: "bg-[url('/artwork/update-day.webp')] dark:bg-[url('/artwork/update-night.webp')]"
}

/**
 * Artwork beside a short message, for when there is no page to show. Splits down the middle
 * like the sign-in page where it has the width, and stacks on phones and inside a settings
 * section. Without artwork it holds the same layout with the message hidden.
 */
export function StatusPage({
    artwork,
    code,
    title,
    description,
    children
}: {
    artwork: keyof typeof ARTWORK | null
    code?: string
    title: string
    description: string
    children: ReactNode
}) {
    return (
        <div className="@container h-full min-h-[50dvh] overflow-y-auto">
            <div className="flex @4xl:grid @4xl:h-full min-h-full @4xl:grid-cols-2 flex-col items-center justify-center @4xl:gap-0 gap-8 @4xl:p-0 p-4">
                <div
                    aria-hidden="true"
                    className={cn(
                        "@4xl:aspect-auto aspect-square @4xl:h-full h-[min(45dvh,24rem)] max-w-full shrink-0 @4xl:rounded-none rounded-[var(--radius-xl)] bg-center bg-cover bg-muted",
                        artwork && ARTWORK[artwork]
                    )}
                />
                <div
                    className="flex flex-col items-center gap-6 @4xl:p-8 text-center"
                    style={{ visibility: artwork ? undefined : "hidden" }}
                >
                    <div className="space-y-2">
                        {code ? (
                            <p className="font-bold text-8xl text-muted-foreground">{code}</p>
                        ) : null}
                        <h1 className="font-semibold text-2xl">{title}</h1>
                        <p className="mx-auto max-w-md text-balance text-muted-foreground">
                            {description}
                        </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-3">{children}</div>
                </div>
            </div>
        </div>
    )
}

export function NotFoundPage() {
    return (
        <StatusPage
            artwork="not-found"
            code="404"
            title="Page not found"
            description="The page you're looking for doesn't exist or has been moved."
        >
            <Button size="lg" asChild>
                <a href="/">Go home</a>
            </Button>
        </StatusPage>
    )
}
