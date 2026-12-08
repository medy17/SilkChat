import { ConvexBootAuthProvider } from "@/components/auth/convex-boot-auth-provider"
import { RecoveryPage } from "@/components/recovery-page"
import { NotFoundPage } from "@/components/status-page"
import { seedBootSession } from "@/lib/boot-auth"
import { preloadBootChunks } from "@/lib/boot-chunks"
import { runBackgroundPreload } from "@/lib/stale-asset-recovery"
import { createRouter as createTanStackRouter } from "@tanstack/react-router"
import { routerWithQueryClient } from "@tanstack/react-router-with-query"
import { getConvexQueryClient, queryClient } from "./providers"
import { routeTree } from "./routeTree.gen"

const createAppRouter = () =>
    routerWithQueryClient(
        createTanStackRouter({
            routeTree,
            defaultPreload: "intent",
            context: { queryClient },
            defaultErrorComponent: RecoveryPage,
            defaultNotFoundComponent: NotFoundPage,
            Wrap: ({ children }) =>
                typeof window === "undefined" ? (
                    children
                ) : (
                    <ConvexBootAuthProvider
                        client={getConvexQueryClient()!.convexClient}
                        queryClient={queryClient}
                    >
                        {children}
                    </ConvexBootAuthProvider>
                )
        }),
        queryClient
    )

let routerInstance: ReturnType<typeof createAppRouter> | undefined

export function getRouter() {
    if (typeof window === "undefined") {
        return createAppRouter()
    }

    if (!routerInstance) {
        // Before the first render, so no session observer ever starts its own request.
        getConvexQueryClient()
        seedBootSession(queryClient)
        preloadBootChunks(window.location.pathname)
        const router = createAppRouter()
        const preloadRoute = router.preloadRoute
        router.preloadRoute = ((options) =>
            runBackgroundPreload(() => preloadRoute(options))) as typeof preloadRoute
        routerInstance = router
    }
    return routerInstance
}

export function createRouter() {
    return getRouter()
}

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof createRouter>
    }
}
