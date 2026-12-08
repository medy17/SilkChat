import { getServerBuildId } from "@/lib/build-id"
import { createFileRoute } from "@tanstack/react-router"

// Which build is live, so a tab that crashes can tell a bug from an outdated page.
export const Route = createFileRoute("/api/build")({
    server: {
        handlers: {
            GET: () =>
                Response.json(
                    { buildId: getServerBuildId() },
                    { headers: { "Cache-Control": "no-store" } }
                )
        }
    }
})
