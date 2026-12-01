import type {
    SupermemoryMemoryEntry,
    SupermemoryMemoryListResponse
} from "@/convex/lib/supermemory_api"

export const filterCurrentMemories = (memories: readonly SupermemoryMemoryEntry[]) =>
    memories.filter((memory) => memory.isLatest && !memory.isForgotten)

// Patches reflect a mutation on a list page. They are no-ops when the page already
// reflects it, so they can run on a refetched page as well as the stale one. The page
// keeps at most `limit` entries, with `totalPages` derived from the new total.
export const removeMemory = (
    page: SupermemoryMemoryListResponse,
    memoryId: string
): SupermemoryMemoryListResponse => {
    const memoryEntries = page.memoryEntries.filter((entry) => entry.id !== memoryId)
    const removed = page.memoryEntries.length - memoryEntries.length
    if (removed === 0) return page

    const { limit } = page.pagination
    const totalItems = Math.max(0, page.pagination.totalItems - removed)
    return {
        memoryEntries: memoryEntries.slice(0, limit),
        pagination: {
            ...page.pagination,
            totalItems,
            totalPages: Math.max(1, Math.ceil(totalItems / limit))
        }
    }
}
