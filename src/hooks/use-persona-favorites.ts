import { useMemo } from "react"
import { useSyncedFavorites } from "@/hooks/use-synced-favorites"
import {
    getDefaultFavoritePersonaKeys,
    getPersonaFavoritesStorageKey
} from "@/lib/persona-favorites"

export function usePersonaFavorites(
    userId: string | undefined,
    availablePersonaKeys: readonly string[],
    userPersonaKeys: readonly string[]
) {
    const defaultIds = useMemo(
        () => getDefaultFavoritePersonaKeys(userPersonaKeys),
        [userPersonaKeys]
    )
    const resolveId = useMemo(() => {
        if (availablePersonaKeys.length === 0) return undefined
        const availableSet = new Set(availablePersonaKeys)
        return (personaKey: string) => (availableSet.has(personaKey) ? personaKey : null)
    }, [availablePersonaKeys])

    const { favoriteIds, canAddFavorite, toggleFavorite, reorderFavorites } = useSyncedFavorites({
        kind: "persona",
        userId,
        legacyStorageKey: userId ? getPersonaFavoritesStorageKey(userId) : null,
        defaultIds,
        resolveId
    })

    return {
        favoritePersonaKeys: favoriteIds,
        canAddFavorite,
        toggleFavorite,
        reorderFavorites
    }
}
