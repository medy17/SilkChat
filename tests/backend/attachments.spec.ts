import { beforeEach, describe, expect, it, vi } from "vitest"

const { getUserIdentityMock } = vi.hoisted(() => ({
    getUserIdentityMock: vi.fn()
}))

vi.mock("@convex-dev/r2", () => ({
    R2: class {}
}))

vi.mock("convex/values", () => ({
    v: new Proxy(
        {},
        {
            get: () => () => ({})
        }
    )
}))

vi.mock("../../convex/_generated/api", () => ({
    components: {
        r2: { lib: { getUploadReservation: "getUploadReservation", deleteObject: "deleteObject" } }
    },
    internal: {
        account_deletion: {
            getAccountDeletionBlockerInternal: "getAccountDeletionBlockerInternal"
        }
    }
}))

vi.mock("../../convex/_generated/server", () => ({
    mutation: (config: { handler: unknown }) => config.handler,
    query: (config: { handler: unknown }) => config.handler
}))

vi.mock("../../convex/lib/identity", () => ({
    getUserIdentity: getUserIdentityMock
}))

import { deleteFile, getUploadPolicy, r2 } from "../../convex/attachments"
import { DEFAULT_UPLOAD_POLICY_VERSION } from "../../src/lib/file_constants"

const getUploadPolicyHandler = getUploadPolicy as unknown as (
    ctx: Record<string, unknown>,
    args: Record<string, never>
) => Promise<unknown>
const deleteFileHandler = deleteFile as unknown as (
    ctx: Record<string, unknown>,
    args: { key: string }
) => Promise<unknown>

type UploadCtx = {
    auth: Record<string, never>
    runQuery: ReturnType<typeof vi.fn>
}
type DeleteCtx = UploadCtx & {
    db: {
        query: ReturnType<typeof vi.fn>
    }
}

const createQueryCtx = () =>
    ({
        auth: {},
        runQuery: vi.fn().mockResolvedValue(null),
        db: {
            query: vi.fn().mockReturnValue({
                withIndex: vi.fn().mockReturnValue({
                    first: vi.fn().mockResolvedValue(null)
                })
            })
        }
    }) as DeleteCtx

describe("attachments", () => {
    beforeEach(() => {
        getUserIdentityMock.mockReset()
        vi.spyOn(console, "error").mockImplementation(() => {})
        vi.spyOn(console, "warn").mockImplementation(() => {})

        r2.getMetadata = vi.fn()
        r2.deleteObject = vi.fn()
    })

    it("exposes upload policy with a deterministic version", async () => {
        await expect(getUploadPolicyHandler(createQueryCtx(), {})).resolves.toMatchObject({
            version: DEFAULT_UPLOAD_POLICY_VERSION,
            maxFileSize: 15 * 1024 * 1024,
            maxImageFileSize: 5 * 1024 * 1024,
            maxImageDimension: 2048,
            maxPdfPages: 30,
            maxAttachmentsPerThread: 100
        })
    })

    it("rejects delete requests for files owned by another user", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        ;(r2.getMetadata as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
            authorId: "user-2"
        })

        const result = await deleteFileHandler(createQueryCtx(), { key: "file-1" })

        expect(result).toEqual({
            success: false,
            error: "Access denied: File does not belong to user"
        })
        expect(r2.deleteObject).not.toHaveBeenCalled()
    })

    it("deletes files owned by the current user", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
        ;(r2.getMetadata as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
            authorId: "user-1"
        })

        const result = await deleteFileHandler(createQueryCtx(), { key: "file-1" })

        expect(r2.deleteObject).toHaveBeenCalledWith(expect.anything(), "file-1")
        expect(result).toEqual({ success: true })
    })

    it.each(["user-1", "user-2"])(
        "checks ownership when canceling a pending reservation belonging to %s",
        async (authorId) => {
            getUserIdentityMock.mockResolvedValueOnce({ id: "user-1" })
            ;(r2.getMetadata as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
            const config = {
                bucket: "uploads",
                endpoint: "https://storage.example",
                accessKeyId: "test",
                secretAccessKey: "test"
            }
            vi.spyOn(r2, "config", "get").mockReturnValue(config)
            const expiresAt = Date.now() + 600_000
            const ctx = { ...createQueryCtx(), scheduler: { runAt: vi.fn() } }
            ctx.runQuery.mockResolvedValueOnce({
                authorId,
                uploadStatus: "pending",
                uploadExpiresAt: expiresAt
            })
            const result = await deleteFileHandler(ctx, { key: "pending-file" })
            if (authorId === "user-1") {
                expect(result).toEqual({ success: true })
                expect(r2.deleteObject).toHaveBeenCalledWith(ctx, "pending-file")
                expect(ctx.scheduler.runAt).toHaveBeenCalledWith(
                    expiresAt + 300_000,
                    "deleteObject",
                    { ...config, key: "pending-file" }
                )
            } else {
                expect(result).toMatchObject({ success: false })
                expect(r2.deleteObject).not.toHaveBeenCalled()
                expect(ctx.scheduler.runAt).not.toHaveBeenCalled()
            }
        }
    )
})
