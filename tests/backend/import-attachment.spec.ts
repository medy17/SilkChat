import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { syncMetadata, deleteObject } = vi.hoisted(() => ({
    syncMetadata: vi.fn(),
    deleteObject: vi.fn()
}))
vi.mock("../../convex/attachments", () => ({ r2: { syncMetadata, deleteObject } }))
vi.mock("../../convex/_generated/api", () => ({ internal: {} }))

import {
    AttachmentStorageError,
    mirrorRemoteAttachment
} from "../../convex/import_jobs_mirror_node"
import { PDF_IMPORT_ERROR } from "@/lib/import-attachment-policy"
import { handleAttachmentImport } from "../../workers/fal-r2-ingest/src/import-attachment"

const put = vi.fn()
const env = { FAL_R2_INGEST_SECRET: "test-secret", DESTINATION_BUCKET: { put } } as never
/** What Convex itself requested, as opposed to the Worker. */
let requestedByConvex: string[]
const source = vi.fn<(url: string) => Response>()

const importAttachment = (url: string, filename: string) =>
    mirrorRemoteAttachment({ ctx: {} as never, authorId: "user-1", url, filename })

beforeEach(() => {
    vi.stubEnv("FAL_R2_INGEST_URL", "https://worker.example/ingest")
    vi.stubEnv("FAL_R2_INGEST_SECRET", "test-secret")
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    put.mockReset()
    source.mockReset()
    syncMetadata.mockReset()
    deleteObject.mockReset().mockResolvedValue(undefined)
    requestedByConvex = []
    vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit) => {
        const url = String(input)
        if (init.method !== "POST") return source(url)
        requestedByConvex.push(url)
        return await handleAttachmentImport(new Request(url, init), env)
    })
})
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe("importing attachments", () => {
    it("has the Worker store the file and only records it in Convex", async () => {
        source.mockReturnValue(new Response("png", { headers: { "Content-Type": "image/png" } }))

        const imported = await importAttachment("https://files.example/a", "Été photo")

        expect(imported).toMatchObject({ fileName: "Été photo.png", fileType: "image/png" })
        expect(imported.key).toMatch(/^attachments\/user-1\/\d+-[\w-]+-Ete-photo\.png$/)
        const [key, bytes, options] = put.mock.calls[0]
        expect(key).toBe(imported.key)
        expect(new TextDecoder().decode(bytes)).toBe("png")
        expect(options.httpMetadata.contentType).toBe("image/png")
        expect(syncMetadata).toHaveBeenCalledWith({}, imported.key, { authorId: "user-1" })
        expect(requestedByConvex).toEqual(["https://worker.example/import-attachment"])
    })

    it.each([
        ["a PDF hidden behind a plain name", "application/pdf", "x", PDF_IMPORT_ERROR],
        ["an unsupported type", "application/zip", "x", "Unsupported file type"],
        ["a file over the size limit", "image/png", "x".repeat(16 * 1024 * 1024), "File size"]
    ])("rejects %s without storing it", async (_name, type, content, message) => {
        source.mockReturnValue(new Response(content, { headers: { "Content-Type": type } }))

        const error = await importAttachment("https://files.example/a", "download").catch((e) => e)

        expect(error.message).toContain(message)
        expect(error).not.toBeInstanceOf(AttachmentStorageError)
        expect(put).not.toHaveBeenCalled()
        expect(syncMetadata).not.toHaveBeenCalled()
    })

    it("skips one missing file, but stops the import when storage is broken", async () => {
        source.mockReturnValue(new Response(null, { status: 404 }))
        const missing = await importAttachment("https://files.example/a", "a.png").catch((e) => e)
        expect(missing).not.toBeInstanceOf(AttachmentStorageError)

        source.mockReturnValue(new Response("png", { headers: { "Content-Type": "image/png" } }))
        put.mockRejectedValue(new Error("R2 is down"))
        await expect(importAttachment("https://files.example/a", "a.png")).rejects.toBeInstanceOf(
            AttachmentStorageError
        )

        vi.stubEnv("FAL_R2_INGEST_URL", "https://worker.example/enqueue")
        await expect(importAttachment("https://files.example/a", "a.png")).rejects.toBeInstanceOf(
            AttachmentStorageError
        )
    })

    it("stops the import and removes the file when its owner can't be recorded", async () => {
        source.mockReturnValue(new Response("png", { headers: { "Content-Type": "image/png" } }))
        syncMetadata.mockRejectedValue(new Error("Metadata is unavailable"))

        await expect(importAttachment("https://files.example/a", "a.png")).rejects.toBeInstanceOf(
            AttachmentStorageError
        )
        expect(deleteObject).toHaveBeenCalledWith({}, put.mock.calls[0][0])
    })

    it("refuses a request Convex didn't sign", async () => {
        const response = await handleAttachmentImport(
            new Request("https://worker.example/import-attachment", {
                method: "POST",
                body: JSON.stringify({
                    purpose: "import-attachment",
                    url: "https://files.example/a.png",
                    filename: "a.png",
                    keyPrefix: "attachments/user-2/1-"
                })
            }),
            env
        )
        expect(response.status).toBe(401)
        expect(source).not.toHaveBeenCalled()
    })
})
