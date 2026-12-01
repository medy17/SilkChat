const SUPERMEMORY_API_URL = "https://api.supermemory.ai"
const SUPERMEMORY_REQUEST_TIMEOUT_MS = 15_000
const DEFAULT_CONTAINER_PREFIX = "silkchat"

type SupermemoryRequestOptions = {
    method?: "GET" | "POST" | "PATCH" | "DELETE"
    body?: Record<string, unknown>
    timeoutMs?: number
}

const getSupermemoryErrorMessage = async (response: Response) => {
    try {
        const payload = (await response.json()) as {
            error?: string | { message?: string }
            message?: string
        }
        if (typeof payload.error === "string") return payload.error
        if (payload.error && typeof payload.error.message === "string") {
            return payload.error.message
        }
        if (typeof payload.message === "string") return payload.message
    } catch {
        // Fall through to the HTTP status when the upstream body is not JSON.
    }
    return `Supermemory request failed with status ${response.status}.`
}

export class SupermemoryApiError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message)
        this.name = "SupermemoryApiError"
    }
}

export const getSupermemoryApiKey = () => process.env.SUPERMEMORY_API_KEY?.trim() || null

const getContainerPrefix = () => {
    const prefix = process.env.SUPERMEMORY_CONTAINER_PREFIX?.trim() || DEFAULT_CONTAINER_PREFIX
    if (!/^[a-zA-Z0-9_:-]{1,40}$/.test(prefix)) {
        throw new Error(
            "SUPERMEMORY_CONTAINER_PREFIX must be 1-40 letters, numbers, underscores, colons, or hyphens."
        )
    }
    return prefix
}

export const getSupermemoryContainerTag = async (userId: string) => {
    const prefix = getContainerPrefix()
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`${prefix}:${userId}`)
    )
    const opaqueUserId = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0")
    ).join("")
    return `${prefix}:user:${opaqueUserId.slice(0, 48)}`
}

export const getSupermemoryConversationCustomId = async (userId: string, threadId: string) => {
    const prefix = getContainerPrefix()
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`${prefix}:conversation:${userId}:${threadId}`)
    )
    const opaqueConversationId = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0")
    ).join("")
    return `${prefix}:chat:${opaqueConversationId.slice(0, 48)}`
}

export const supermemoryRequest = async <T>(
    apiKey: string,
    path: string,
    {
        method = "POST",
        body,
        timeoutMs = SUPERMEMORY_REQUEST_TIMEOUT_MS
    }: SupermemoryRequestOptions = {}
): Promise<T> => {
    const response = await fetch(`${SUPERMEMORY_API_URL}${path}`, {
        method,
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
            Accept: "application/json",
            Authorization: `Bearer ${apiKey}`,
            ...(body ? { "Content-Type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
    })

    if (!response.ok) {
        throw new SupermemoryApiError(await getSupermemoryErrorMessage(response), response.status)
    }

    return (await response.json()) as T
}

// Supermemory's v5 routes scope every request to one namespace in the path. Existing
// container tags resolve unchanged as namespaces.
export const supermemoryNamespacePath = (namespace: string, path = "") =>
    `/ns/${encodeURIComponent(namespace)}${path}`

export const createSupermemoryNoteId = () => `${getContainerPrefix()}:note:${crypto.randomUUID()}`

export type SupermemoryRelatedMemory = {
    id?: string
    memory?: string
}

export type SupermemoryMemorySearchResult = {
    id: string
    memory?: string
    similarity?: number
    metadata?: Record<string, unknown> | null
    updatedAt?: string
    system?: { createdAt?: string; updatedAt?: string }
    included?: {
        related?: {
            parents?: SupermemoryRelatedMemory[]
            children?: SupermemoryRelatedMemory[]
            siblings?: SupermemoryRelatedMemory[]
        }
    }
}

export type SupermemoryMemorySearchResponse = {
    results: SupermemoryMemorySearchResult[]
}

export type SupermemoryProfileEntry = string | { id?: string; memory?: string }

export type SupermemoryProfileResponse = {
    profile: {
        static?: SupermemoryProfileEntry[]
        dynamic?: SupermemoryProfileEntry[]
    }
}

export const getProfileEntryText = (entry: SupermemoryProfileEntry) =>
    typeof entry === "string" ? entry : (entry.memory ?? "")

export type SupermemoryMemoryEntry = {
    id: string
    memory: string
    version: number
    isLatest: boolean
    isForgotten: boolean
    isStatic: boolean
    isInference: boolean
    createdAt: string
    updatedAt: string
    metadata?: Record<string, unknown> | null
}

export type SupermemoryMemoryListResponse = {
    memoryEntries: SupermemoryMemoryEntry[]
    pagination: {
        currentPage: number
        limit: number
        totalItems: number
        totalPages: number
    }
}

type SupermemoryV5MemoryRecord = Partial<Omit<SupermemoryMemoryEntry, "id" | "memory">> & {
    id: string
    memory?: string
    system?: { createdAt?: string; updatedAt?: string }
}

type SupermemoryV5MemoryListResponse = {
    memories?: SupermemoryV5MemoryRecord[]
    pagination?: Partial<SupermemoryMemoryListResponse["pagination"]>
}

const normalizeMemoryEntry = (record: SupermemoryV5MemoryRecord): SupermemoryMemoryEntry => {
    const createdAt = record.createdAt ?? record.system?.createdAt ?? ""
    return {
        id: record.id,
        memory: record.memory ?? "",
        version: record.version ?? 1,
        isLatest: record.isLatest ?? true,
        isForgotten: record.isForgotten ?? false,
        isStatic: record.isStatic ?? false,
        isInference: record.isInference ?? false,
        createdAt,
        updatedAt: record.updatedAt ?? record.system?.updatedAt ?? createdAt,
        metadata: record.metadata ?? null
    }
}

// v5 lists already hide forgotten and superseded memories. The response is normalized to
// the entry shape the settings page and account export were built on.
export const listSupermemoryMemoryPage = async ({
    apiKey,
    containerTag,
    page,
    limit
}: {
    apiKey: string
    containerTag: string
    page: number
    limit: number
}): Promise<SupermemoryMemoryListResponse> => {
    const query = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sort: "updatedAt",
        order: "desc"
    })
    const result = await supermemoryRequest<SupermemoryV5MemoryListResponse>(
        apiKey,
        supermemoryNamespacePath(containerTag, `/list/memories?${query}`),
        { body: {} }
    )
    return {
        memoryEntries: (result.memories ?? []).map(normalizeMemoryEntry),
        pagination: {
            currentPage: result.pagination?.currentPage ?? page,
            limit: result.pagination?.limit ?? limit,
            totalItems: result.pagination?.totalItems ?? 0,
            totalPages: result.pagination?.totalPages ?? 0
        }
    }
}

type SupermemoryNoteMetadata = Record<string, string | number | boolean | string[]>

// v5 has no direct memory write: memories are extracted from source documents. A memory
// the user saves becomes its own small document, processed immediately.
export const addSupermemoryNote = async ({
    apiKey,
    containerTag,
    content,
    metadata
}: {
    apiKey: string
    containerTag: string
    content: string
    metadata?: SupermemoryNoteMetadata
}) =>
    await supermemoryRequest<{ id: string; status: string }>(
        apiKey,
        supermemoryNamespacePath(containerTag, "/document"),
        {
            body: {
                content,
                id: createSupermemoryNoteId(),
                metadata: { ...metadata, type: "note", source: "silkchat" },
                dreaming: "instant"
            }
        }
    )

export const forgetSupermemoryMemory = async ({
    apiKey,
    containerTag,
    memoryId
}: {
    apiKey: string
    containerTag: string
    memoryId: string
}) => {
    const result = await supermemoryRequest<{ count?: number; errors?: unknown[] }>(
        apiKey,
        supermemoryNamespacePath(containerTag, "/memories"),
        { method: "DELETE", body: { ids: [memoryId] } }
    )
    if (!result.count && result.errors?.length) {
        throw new Error("Could not forget this memory.")
    }
    return { id: memoryId, forgotten: true }
}

// v5 cannot edit a memory in place, so an edit saves the corrected text first and then
// forgets the original. A failure part-way never loses the original.
export const replaceSupermemoryMemory = async ({
    apiKey,
    containerTag,
    memoryId,
    content,
    metadata
}: {
    apiKey: string
    containerTag: string
    memoryId: string
    content: string
    metadata?: SupermemoryNoteMetadata
}) => {
    await addSupermemoryNote({ apiKey, containerTag, content, metadata })
    return await forgetSupermemoryMemory({ apiKey, containerTag, memoryId })
}

export const listAllSupermemoryMemories = async (userId: string) => {
    const apiKey = getSupermemoryApiKey()
    if (!apiKey) {
        throw new Error("Memory is unavailable, so the account export could not be completed.")
    }

    const containerTag = await getSupermemoryContainerTag(userId)
    const memories: SupermemoryMemoryEntry[] = []
    let page = 1

    while (page <= 500) {
        const result = await listSupermemoryMemoryPage({ apiKey, containerTag, page, limit: 100 })
        memories.push(...result.memoryEntries.filter((memory) => !memory.isForgotten))
        if (page >= result.pagination.totalPages) break
        page += 1
    }

    return memories
}

export const deleteSupermemoryContainer = async (userId: string) => {
    const apiKey = getSupermemoryApiKey()
    if (!apiKey) {
        throw new Error("Memory is unavailable, so account deletion could not be completed.")
    }

    const containerTag = await getSupermemoryContainerTag(userId)
    try {
        // Never send a body: v5 ignores it, so a body `moveTo` would delete instead of move.
        await supermemoryRequest<{ status: string }>(
            apiKey,
            supermemoryNamespacePath(containerTag),
            { method: "DELETE" }
        )
    } catch (error) {
        if (error instanceof SupermemoryApiError && error.status === 404) return
        throw error
    }
}
