import { writeDiskCache } from "@/lib/convex-cached-query"

// A small least-recently-used cache in the app's localStorage disk cache, so it survives
// reloads. Storage failures (private mode, blocked site data) degrade it to an in-memory cache.
export type PersistedLru<T> = {
    get: (key: string) => T | undefined
    set: (key: string, value: T) => void
    clear: () => void
}

export const createPersistedLru = <T>(
    cacheKey: string,
    limit: number,
    isValue: (value: unknown) => value is T
): PersistedLru<T> => {
    const storageKey = `CVX_DISK_CACHE:${cacheKey}`
    let entries: Map<string, T> | null = null
    // Whether the entries made it to storage, so a key that later disappears means it was
    // cleared rather than never written.
    let onDisk = false

    const load = () => {
        let raw: string | null
        try {
            raw = localStorage.getItem(storageKey)
        } catch {
            entries ??= new Map()
            return entries
        }
        // Signing out clears the disk cache; the copy in memory goes with it, so another
        // account in the same tab never sees these entries.
        if (entries && (raw !== null || !onDisk)) return entries
        entries = new Map()
        onDisk = raw !== null
        try {
            const parsed: unknown = JSON.parse(raw ?? "[]")
            if (Array.isArray(parsed)) {
                for (const entry of parsed.slice(-limit)) {
                    if (Array.isArray(entry) && typeof entry[0] === "string" && isValue(entry[1]))
                        entries.set(entry[0], entry[1])
                }
            }
        } catch {}
        return entries
    }

    const save = (map: Map<string, T>) => {
        if (typeof window === "undefined") return
        writeDiskCache(storageKey, JSON.stringify([...map]))
        try {
            onDisk = localStorage.getItem(storageKey) !== null
        } catch {
            onDisk = false
        }
    }

    return {
        get: (key) => {
            const map = load()
            if (!map.has(key)) return undefined
            const value = map.get(key) as T
            // Refresh recency in memory; the order on disk catches up on the next write.
            map.delete(key)
            map.set(key, value)
            return value
        },
        set: (key, value) => {
            const map = load()
            map.delete(key)
            map.set(key, value)
            while (map.size > limit) {
                const oldest = map.keys().next().value
                if (oldest === undefined) break
                map.delete(oldest)
            }
            save(map)
        },
        clear: () => {
            const map = load()
            map.clear()
            save(map)
        }
    }
}
