import {
    addSupermemoryNote,
    forgetSupermemoryMemory,
    replaceSupermemoryMemory
} from "./supermemory_api"

export type PreparedMemoryChange = {
    success?: boolean
    kind?: string
    operation?: "add" | "update" | "forget"
    content?: string
    memoryId?: string
    currentContent?: string
    newContent?: string
    reason?: string
    metadata?: Record<string, string | number | boolean | string[]>
}

export const applyPreparedMemoryChange = async ({
    apiKey,
    containerTag,
    change
}: {
    apiKey: string
    containerTag: string
    change: PreparedMemoryChange
}): Promise<{ operation: "add" | "update" | "forget"; memoryId?: string }> => {
    if (!change.operation) throw new Error("The memory operation is missing.")

    const metadata =
        change.metadata && Object.keys(change.metadata).length > 0 ? change.metadata : undefined

    // Supermemory extracts memories from saved documents asynchronously, so an add or an
    // update has no memory id to report yet.
    if (change.operation === "add") {
        if (!change.content?.trim()) throw new Error("The proposed memory is empty.")
        await addSupermemoryNote({
            apiKey,
            containerTag,
            content: change.content.trim(),
            metadata
        })
        return { operation: change.operation }
    }

    if (change.operation === "update") {
        if (!change.memoryId || !change.newContent?.trim()) {
            throw new Error("The proposed memory update is incomplete.")
        }
        await replaceSupermemoryMemory({
            apiKey,
            containerTag,
            memoryId: change.memoryId,
            content: change.newContent.trim(),
            metadata
        })
        return { operation: change.operation }
    }

    if (!change.memoryId) throw new Error("The memory to forget is missing.")
    await forgetSupermemoryMemory({ apiKey, containerTag, memoryId: change.memoryId })
    return { operation: change.operation, memoryId: change.memoryId }
}
