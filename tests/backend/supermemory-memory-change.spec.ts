import { applyPreparedMemoryChange } from "@/convex/lib/supermemory_memory_change"
import { afterEach, describe, expect, it, vi } from "vitest"

const containerTag = "silkchat:user:abc"

describe("prepared hosted memory changes", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("saves an approved memory as its own instantly processed note", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(Response.json({ id: "silkchat:note:1", status: "queued" }))
        vi.stubGlobal("fetch", fetchMock)

        const result = await applyPreparedMemoryChange({
            apiKey: "deployment-key",
            containerTag,
            change: {
                operation: "add",
                content: "  User likes Pepsi.  ",
                metadata: { category: "preference" }
            }
        })

        expect(result).toEqual({ operation: "add" })
        const [url, options] = fetchMock.mock.calls[0]
        expect(url).toBe(
            `https://api.supermemory.ai/ns/${encodeURIComponent(containerTag)}/document`
        )
        expect(JSON.parse(options.body)).toMatchObject({
            content: "User likes Pepsi.",
            metadata: { category: "preference" },
            dreaming: "instant"
        })
    })

    it("saves the corrected memory before forgetting the original", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(Response.json({ id: "silkchat:note:2", status: "queued" }))
            .mockResolvedValueOnce(Response.json({ count: 1, matches: [], errors: [] }))
        vi.stubGlobal("fetch", fetchMock)

        await applyPreparedMemoryChange({
            apiKey: "deployment-key",
            containerTag,
            change: { operation: "update", memoryId: "memory-1", newContent: "User likes tea." }
        })

        expect(fetchMock.mock.calls.map(([, options]) => options.method)).toEqual([
            "POST",
            "DELETE"
        ])
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ ids: ["memory-1"] })
    })

    it("keeps the original memory when saving the correction fails", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(Response.json({ error: "Upstream unavailable" }, { status: 503 }))
        vi.stubGlobal("fetch", fetchMock)

        await expect(
            applyPreparedMemoryChange({
                apiKey: "deployment-key",
                containerTag,
                change: { operation: "update", memoryId: "memory-1", newContent: "User likes tea." }
            })
        ).rejects.toThrow("Upstream unavailable")
        expect(fetchMock).toHaveBeenCalledOnce()
    })
})
