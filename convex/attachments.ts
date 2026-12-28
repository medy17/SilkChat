// convex/attachments.ts
import { R2 } from "@convex-dev/r2"
import { paginationOptsValidator } from "convex/server"
import { ConvexError, v } from "convex/values"
import { components } from "./_generated/api"
import { mutation, query } from "./_generated/server"
import { assertAccountNotDeleting } from "./lib/account_deletion_status"
import { DEFAULT_UPLOAD_POLICY, DEFAULT_UPLOAD_POLICY_VERSION } from "./lib/file_constants"
import type { UploadPolicy } from "./lib/file_constants"
import {
    type FileSort,
    type FileTypeFilter,
    filterAndSortFiles,
    getFilePaginationOffset,
    getUserVisibleFilePrefixes
} from "./lib/file_listing"
import { getUserIdentity } from "./lib/identity"

const r2Unavailable = {
    get config(): R2["config"] {
        throw new Error("R2 is not configured")
    },
    get client(): R2["client"] {
        throw new Error("R2 is not configured")
    },
    store: async () => {
        throw new Error("R2 is not configured")
    },
    getMetadata: async () => {
        throw new Error("R2 is not configured")
    },
    deleteObject: async () => {
        throw new Error("R2 is not configured")
    },
    listMetadata: async () => {
        throw new Error("R2 is not configured")
    },
    getUrl: async () => {
        throw new Error("R2 is not configured")
    },
    generateUploadUrl: async () => {
        throw new Error("R2 is not configured")
    },
    createDirectUpload: async () => {
        throw new Error("R2 is not configured")
    },
    syncMetadata: async () => {
        throw new Error("R2 is not configured")
    }
} satisfies Pick<
    R2,
    | "config"
    | "client"
    | "store"
    | "getMetadata"
    | "deleteObject"
    | "listMetadata"
    | "getUrl"
    | "generateUploadUrl"
    | "createDirectUpload"
    | "syncMetadata"
>

export const r2 =
    process.env.R2_BUCKET &&
    process.env.R2_FORCE_PATH_STYLE &&
    process.env.R2_ENDPOINT &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
        ? new R2(components.r2)
        : r2Unavailable

export const getUploadPolicy = query({
    args: {},
    handler: async (): Promise<UploadPolicy & { version: string }> => ({
        ...DEFAULT_UPLOAD_POLICY,
        version: DEFAULT_UPLOAD_POLICY_VERSION
    })
})

// Get file metadata - now with auth check
export const getFileMetadata = query({
    args: { key: v.string() },
    handler: async (ctx, args) => {
        try {
            //i guess if you have the key, you have the file anyway
            // so no auth here...
            const metadata = await r2.getMetadata(ctx, args.key)
            return metadata
        } catch (error) {
            console.error("Error getting file metadata:", error)
            return null
        }
    }
})

// Get file metadata for multiple keys in a single query
export const getFilesMetadataBatch = query({
    args: { keys: v.array(v.string()) },
    handler: async (ctx, args) => {
        const results: Record<string, Awaited<ReturnType<typeof r2.getMetadata>> | null> = {}
        await Promise.all(
            args.keys.map(async (key) => {
                try {
                    results[key] = await r2.getMetadata(ctx, key)
                } catch (error) {
                    console.error("Error getting file metadata for key:", key, error)
                    results[key] = null
                }
            })
        )
        return results
    }
})

// Mutation to delete file - now with auth check
export const deleteFile = mutation({
    args: { key: v.string() },
    handler: async (ctx, args) => {
        try {
            const user = await getUserIdentity(ctx.auth, { allowAnons: false })
            if ("error" in user) {
                return {
                    success: false,
                    error: "Unauthorized"
                }
            }
            await assertAccountNotDeleting(ctx, user.id)

            const metadata = await r2.getMetadata(ctx, args.key)
            // getMetadata hides pending uploads. Cancellation must also own and
            // invalidate their reservations so /complete cannot revive them.
            const reservation = metadata
                ? null
                : await ctx.runQuery(components.r2.lib.getUploadReservation, {
                      bucket: r2.config.bucket,
                      key: args.key
                  })
            if (!metadata && !reservation) {
                return {
                    success: false,
                    error: "File not found"
                }
            }

            if ((metadata?.authorId ?? reservation?.authorId) !== user.id) {
                return {
                    success: false,
                    error: "Access denied: File does not belong to user"
                }
            }

            if (
                reservation?.uploadStatus === "pending" &&
                reservation.uploadExpiresAt !== undefined
            ) {
                // A PUT already received by storage can finish after browser abort.
                // Reap once more after its signed URL expires plus the same grace
                // period used by the patched R2 reservation expiry job.
                await ctx.scheduler.runAt(
                    Math.max(Date.now(), reservation.uploadExpiresAt) + 5 * 60 * 1000,
                    components.r2.lib.deleteObject,
                    { ...r2.config, key: args.key }
                )
            }
            await r2.deleteObject(ctx, args.key)

            console.log("Successfully deleted file:", args.key)
            return { success: true }
        } catch (error) {
            console.error("Error deleting file:", error)
            return {
                success: false,
                error: `Failed to delete file: ${error instanceof Error ? error.message : "Unknown error"}`
            }
        }
    }
})

// List files for current user only
export const listFiles = query({
    args: {
        paginationOpts: paginationOptsValidator,
        type: v.optional(
            v.union(
                v.literal("all"),
                v.literal("image"),
                v.literal("pdf"),
                v.literal("text"),
                v.literal("other")
            )
        ),
        sort: v.optional(v.union(v.literal("newest"), v.literal("oldest")))
    },
    handler: async (ctx, args) => {
        try {
            const user = await getUserIdentity(ctx.auth, { allowAnons: false })
            if ("error" in user) {
                return { page: [], isDone: true, continueCursor: "" }
            }

            // All files resumes in either date order using the same index. Explicit
            // type filters retain the full-inventory path below.
            if ((args.type ?? "all") === "all") {
                const bucket = process.env.R2_BUCKET
                if (!bucket) throw new Error("R2 is not configured")
                return await ctx.runQuery(components.r2.lib.paginateUserFiles, {
                    bucket,
                    authorId: user.id,
                    keyPrefixes: getUserVisibleFilePrefixes(user.id),
                    sort: args.sort,
                    paginationOpts: args.paginationOpts
                })
            }

            const files: Awaited<ReturnType<typeof r2.listMetadata>>["page"] = []
            for (const keyPrefix of getUserVisibleFilePrefixes(user.id)) {
                for await (const page of iterateMetadataPages(
                    (cursor) => r2.listMetadata(ctx, user.id, 200, cursor, keyPrefix),
                    () =>
                        console.warn(
                            `[attachments.listFiles] Repeated pagination cursor for ${keyPrefix}`
                        )
                )) {
                    files.push(...page)
                }
            }

            const filteredFiles = filterAndSortFiles(
                files,
                (args.type ?? "all") as FileTypeFilter,
                (args.sort ?? "newest") as FileSort
            )
            const startIndex = getFilePaginationOffset(args.paginationOpts.cursor)
            const pageSize = Math.max(1, Math.min(args.paginationOpts.numItems, 100))
            const page = filteredFiles.slice(startIndex, startIndex + pageSize)
            const nextOffset = startIndex + page.length
            const isDone = nextOffset >= filteredFiles.length

            return {
                page,
                isDone,
                continueCursor: isDone ? "" : String(nextOffset)
            }
        } catch (error) {
            console.error("Error listing files:", error)
            throw new ConvexError("Unable to load your files. Please try again.")
        }
    }
})

import { iterateMetadataPages } from "./lib/r2_pagination"
