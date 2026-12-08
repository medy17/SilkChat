import { SharedChat } from "@/components/shared-chat"
import { createLazyFileRoute } from "@tanstack/react-router"

export const Route = createLazyFileRoute("/_chat/s/$sharedThreadId")({
    component: RouteComponent
})

function RouteComponent() {
    const { sharedThreadId } = Route.useParams()
    return <SharedChat sharedThreadId={sharedThreadId} />
}
