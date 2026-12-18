import { isRestorableChatPath } from "@/lib/last-chat-route"
import { useLocation } from "@tanstack/react-router"
import { useEffect, useLayoutEffect, useRef } from "react"

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect

type RouterLocation = ReturnType<typeof useLocation>

/**
 * The location a layout should show. The router's location changes as soon as a navigation
 * starts, while the layout stays on screen until the next page is ready. On the way to a page
 * outside the layout, this holds the last location it owned, so its view doesn't change first.
 */
export function useLayoutLocation(ownsPath: (pathname: string) => boolean) {
    const routerLocation = useLocation()
    const isOwned = ownsPath(routerLocation.pathname)
    const heldLocationRef = useRef(routerLocation)

    useIsomorphicLayoutEffect(() => {
        if (isOwned) {
            heldLocationRef.current = routerLocation
        }
    }, [isOwned, routerLocation])

    return isOwned ? routerLocation : heldLocationRef.current
}

type PrimitiveLayoutSelection = string | boolean | number | null | undefined

/**
 * Narrow selector over the chat layout's owned location so consumers only re-render when
 * the derived value they actually care about changes.
 */
export function useLayoutLocationSelect<T extends PrimitiveLayoutSelection>(
    ownsPath: (pathname: string) => boolean,
    select: (location: RouterLocation) => T
): T {
    const heldSelectionRef = useRef<{ hasValue: boolean; value: T }>({
        hasValue: false,
        value: undefined as T
    })
    const rawSelected = useLocation({
        select: (routerLocation): PrimitiveLayoutSelection => {
            if (ownsPath(routerLocation.pathname)) {
                return select(routerLocation)
            }
            return heldSelectionRef.current.hasValue
                ? heldSelectionRef.current.value
                : select(routerLocation)
        }
    })
    const selected = rawSelected as T

    useIsomorphicLayoutEffect(() => {
        heldSelectionRef.current = { hasValue: true, value: selected }
    }, [selected])

    return selected
}

// Every page under the _chat route.
const isChatLayoutPath = (pathname: string) =>
    pathname.startsWith("/library") || isRestorableChatPath(pathname)

export const useChatLayoutLocation = () => useLayoutLocation(isChatLayoutPath)

export const useChatLayoutLocationSelect = <T extends PrimitiveLayoutSelection>(
    select: (location: RouterLocation) => T
): T => useLayoutLocationSelect(isChatLayoutPath, select)
