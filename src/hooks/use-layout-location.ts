import { isRestorableChatPath } from "@/lib/last-chat-route"
import { useLocation } from "@tanstack/react-router"
import { useState } from "react"

/**
 * The location a layout should show. The router's location changes as soon as a navigation
 * starts, while the layout stays on screen until the next page is ready. On the way to a page
 * outside the layout, this holds the last location it owned, so its view doesn't change first.
 */
export function useLayoutLocation(ownsPath: (pathname: string) => boolean) {
    const routerLocation = useLocation()
    const [heldLocation, setHeldLocation] = useState(routerLocation)
    if (!ownsPath(routerLocation.pathname)) return heldLocation
    if (heldLocation !== routerLocation) setHeldLocation(routerLocation)
    return routerLocation
}

// Every page under the _chat route.
const isChatLayoutPath = (pathname: string) =>
    pathname.startsWith("/library") || isRestorableChatPath(pathname)

export const useChatLayoutLocation = () => useLayoutLocation(isChatLayoutPath)
