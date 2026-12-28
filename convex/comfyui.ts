import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import type { Id } from "./_generated/dataModel"
import {
    type ActionCtx,
    type MutationCtx,
    action,
    httpAction,
    internalMutation,
    mutation
} from "./_generated/server"
import { assertAccountNotDeletingForAction } from "./lib/account_deletion_gate"
import { assertAccountNotDeleting } from "./lib/account_deletion_status"
import {
    COMFY_ID_PREFIX,
    getComfySize,
    isAboveComfyLimit,
    normalizeComfyEndpoint
} from "./lib/comfyui"
import {
    type ComfyConnection,
    ComfyError,
    type ComfyWorkflow,
    type ComfyWorkflowSummary,
    checkComfyConnection,
    fetchComfyWorkflow,
    fetchComfyWorkflows,
    submitComfyJob
} from "./lib/comfyui_proxy"
import { decryptKey, encryptKey } from "./lib/encryption"
import { verifyFalR2IngestBody } from "./lib/fal_r2_ingest"
import { getUserIdentity } from "./lib/identity"
import { requireFalIngestConfig, saveFalImages } from "./lib/image_generation/save_fal_images"
import { getReferenceSourceForKey, resolveFalReferenceImages } from "./lib/image_generation/shared"
import { ComfyUIConnection, ComfyUIModel, ImageResolutionSchema } from "./schema/settings"
import { getSettings } from "./settings"

// ComfyUI on the user's own computer, behind SilkChat Bridge. Every request to it is
// short. The wait for an image happens over there, and a webhook says when it's done.

const MAX_MODELS = 100

const requireUserId = async (ctx: ActionCtx) => {
    const user = await getUserIdentity(ctx.auth, { allowAnons: false })
    if ("error" in user) throw new ConvexError("Sign in to use ComfyUI")
    await assertAccountNotDeletingForAction(ctx, user.id)
    return user.id
}

const getSavedSettings = async (ctx: ActionCtx, userId: string) =>
    await ctx.runQuery(internal.settings.getUserSettingsInternal, { userId })

const openConnection = async (saved: { endpoint: string; encryptedKey: string }) => ({
    endpoint: saved.endpoint,
    key: await decryptKey(saved.encryptedKey)
})

const getConnection = async (ctx: ActionCtx, userId: string): Promise<ComfyConnection> => {
    const { comfyUI } = await getSavedSettings(ctx, userId)
    if (!comfyUI?.enabled) throw new ConvexError("Turn on ComfyUI in Providers first")
    return await openConnection(comfyUI)
}

/** Shows the person what their server said instead of a generic error. */
const explain = async <T>(run: () => Promise<T>) => {
    try {
        return await run()
    } catch (error) {
        if (error instanceof ComfyError) throw new ConvexError(error.message)
        throw error
    }
}

const patchSettings = async (
    ctx: MutationCtx,
    userId: string,
    patch: Partial<Awaited<ReturnType<typeof getSettings>>>
) => {
    const settings = await getSettings(ctx, userId)
    if (settings._id) await ctx.db.patch(settings._id, patch)
    else await ctx.db.insert("settings", { ...settings, ...patch })
}

export const storeConnection = internalMutation({
    args: { userId: v.string(), connection: v.union(ComfyUIConnection, v.null()) },
    handler: async (ctx, { userId, connection }) => {
        await assertAccountNotDeleting(ctx, userId)
        await patchSettings(ctx, userId, { comfyUI: connection ?? undefined })
    }
})

export const saveConnection = action({
    args: {
        // Null removes the server and its key. The models stay.
        connection: v.union(
            v.object({
                enabled: v.boolean(),
                endpoint: v.string(),
                newKey: v.optional(v.string())
            }),
            v.null()
        )
    },
    handler: async (ctx, { connection }): Promise<null> => {
        const userId = await requireUserId(ctx)
        if (!connection) {
            await ctx.runMutation(internal.comfyui.storeConnection, { userId, connection })
            return null
        }

        const endpoint = normalizeComfyEndpoint(connection.endpoint)
        if (!endpoint) throw new ConvexError("Enter an address that starts with https://")
        const { comfyUI: saved } = await getSavedSettings(ctx, userId)
        const encryptedKey = connection.newKey
            ? await encryptKey(connection.newKey)
            : saved?.encryptedKey
        if (!encryptedKey) throw new ConvexError("Enter the key from SilkChat Bridge")

        // Turning it on or off again works while the computer is asleep.
        if (connection.newKey || endpoint !== saved?.endpoint) {
            // A key never goes to an address it wasn't entered for.
            if (!connection.newKey) throw new ConvexError("Enter the key for this address")
            const key = connection.newKey
            await explain(() =>
                checkComfyConnection({ endpoint, key }, process.env.CONVEX_SITE_URL ?? "")
            )
        }
        await ctx.runMutation(internal.comfyui.storeConnection, {
            userId,
            connection: { enabled: connection.enabled, endpoint, encryptedKey }
        })
        return null
    }
})

const requireMutationUserId = async (ctx: MutationCtx) => {
    const user = await getUserIdentity(ctx.auth, { allowAnons: false })
    if ("error" in user) throw new ConvexError("Sign in to use ComfyUI")
    await assertAccountNotDeleting(ctx, user.id)
    return user.id
}

/** Adds a model, or replaces the one with the same ID. */
export const saveModel = mutation({
    args: { model: ComfyUIModel },
    handler: async (ctx, { model }) => {
        const userId = await requireMutationUserId(ctx)
        const name = model.name.trim().slice(0, 100)
        if (!name || !model.id.startsWith(COMFY_ID_PREFIX)) throw new ConvexError("Name the model")
        const { comfyUIModels: models = [] } = await getSettings(ctx, userId)
        const saved = { ...model, name }
        const isNew = !models.some((item) => item.id === model.id)
        if (isNew && models.length >= MAX_MODELS) {
            throw new ConvexError(`You can add up to ${MAX_MODELS} ComfyUI models`)
        }
        await patchSettings(ctx, userId, {
            comfyUIModels: isNew
                ? [saved, ...models]
                : models.map((item) => (item.id === model.id ? saved : item))
        })
    }
})

export const removeModel = mutation({
    args: { id: v.string() },
    handler: async (ctx, { id }) => {
        const userId = await requireMutationUserId(ctx)
        const { comfyUIModels: models = [] } = await getSettings(ctx, userId)
        await patchSettings(ctx, userId, {
            comfyUIModels: models.filter((model) => model.id !== id)
        })
    }
})

export const listWorkflows = action({
    args: {},
    handler: async (ctx): Promise<ComfyWorkflowSummary[]> => {
        const connection = await getConnection(ctx, await requireUserId(ctx))
        return await explain(() => fetchComfyWorkflows(connection))
    }
})

/** What a workflow lets you change, for the model's page in SilkScreen. */
export const getWorkflow = action({
    args: { workflowId: v.string() },
    handler: async (ctx, { workflowId }): Promise<ComfyWorkflow> => {
        const connection = await getConnection(ctx, await requireUserId(ctx))
        return await explain(() => fetchComfyWorkflow(connection, workflowId))
    }
})

export const generate = action({
    args: {
        clientRequestId: v.string(),
        modelId: v.string(),
        prompt: v.string(),
        aspectRatio: v.string(),
        resolution: ImageResolutionSchema,
        seed: v.string(),
        values: v.record(v.string(), v.union(v.string(), v.number(), v.boolean())),
        referenceImageIds: v.optional(v.array(v.string()))
    },
    handler: async (ctx, args): Promise<Id<"imageGenerationJobs">> => {
        const userId = await requireUserId(ctx)
        // It runs on their own computer, but we store every image it makes.
        const plan = await ctx.runQuery(internal.credits.getUserCreditPlanInternal, { userId })
        if (plan !== "pro") throw new ConvexError("Pro plan required for image generation.")
        const connection = await getConnection(ctx, userId)
        requireFalIngestConfig()

        const { comfyUIModels: models = [] } = await getSavedSettings(ctx, userId)
        const model = models.find((item) => item.id === args.modelId && item.enabled)
        if (!model) throw new ConvexError("This ComfyUI model isn't available anymore")
        const resolution = isAboveComfyLimit(args.resolution, model.maxResolution)
            ? model.maxResolution
            : args.resolution
        const prompt = args.prompt.trim()
        const size = getComfySize(args.aspectRatio, resolution)
        const referenceImageKeys = args.referenceImageIds ?? []
        if (!prompt || !size || referenceImageKeys.length > model.maxReferenceImages) {
            throw new ConvexError("These settings don't work with this ComfyUI model")
        }
        const references = await resolveFalReferenceImages(
            ctx,
            userId,
            referenceImageKeys.map((key) => ({
                key,
                source: getReferenceSourceForKey(key) ?? "attachment"
            }))
        )

        const requestId = crypto.randomUUID()
        const jobId = await ctx.runMutation(
            internal.image_generation_jobs.createImageGenerationJob,
            {
                userId,
                clientRequestId: args.clientRequestId,
                source: "library",
                // By name, so the image still says what made it once the model is gone.
                appModelId: `${COMFY_ID_PREFIX}${model.name}`,
                falEndpoint: "comfyui",
                prompt,
                aspectRatio: args.aspectRatio,
                resolution,
                referenceImageKeys,
                creditEventKey: `${COMFY_ID_PREFIX}${requestId}`
            }
        )
        // Attached first, so a fast job can't report back before it's known here.
        await ctx.runMutation(internal.image_generation_jobs.attachFalRequestToImageGenerationJob, {
            jobId,
            falRequestId: `${COMFY_ID_PREFIX}${requestId}`
        })
        try {
            await submitComfyJob(connection, {
                id: requestId,
                workflow: model.workflowId,
                webhook: `${process.env.CONVEX_SITE_URL}/webhooks/comfyui`,
                prompt,
                ...size,
                seed: args.seed,
                values: args.values,
                images: references.map((reference) => reference.url)
            })
        } catch (error) {
            const message =
                error instanceof ComfyError ? error.message : "ComfyUI couldn't start this image"
            await ctx.runMutation(internal.image_generation_jobs.markImageGenerationJobFailed, {
                jobId,
                status: "failed",
                error: message
            })
            throw new ConvexError(message)
        }
        return jobId
    }
})

type Report = { id?: unknown; status?: unknown; images?: unknown; error?: unknown }

const parseReport = (body: string): Report | null => {
    try {
        return JSON.parse(body)
    } catch {
        return null
    }
}

export const completed = httpAction(async (ctx, request) => {
    const body = await request.text()
    const report = parseReport(body)
    if (typeof report?.id !== "string") return new Response(null, { status: 400 })
    const falRequestId = `${COMFY_ID_PREFIX}${report.id}`
    const job = await ctx.runQuery(
        internal.image_generation_jobs.getImageGenerationJobByFalRequestId,
        { falRequestId }
    )
    // Signed with the key of whoever started the job, so nobody can finish someone else's.
    const saved = job && (await getSavedSettings(ctx, job.userId)).comfyUI
    // Nothing to retry once the job or the server is gone.
    if (!saved) return new Response(null, { status: 204 })
    const connection = await openConnection(saved)
    const isVerified = await verifyFalR2IngestBody({
        body,
        secret: connection.key,
        timestamp: request.headers.get("X-SilkChat-Timestamp"),
        signature: request.headers.get("X-SilkChat-Signature")
    })
    if (!isVerified) return new Response(null, { status: 401 })

    const claim = await ctx.runMutation(
        internal.image_generation_jobs.claimImageGenerationJobForWebhook,
        { falRequestId }
    )
    if (!claim.claimed) {
        // Still being stored by an earlier delivery, so ask to be told again.
        return new Response(null, { status: claim.status === "processing" ? 409 : 204 })
    }

    // The proxy sends paths, so the images can only come from the server we asked. One run
    // saves one image.
    const images = (Array.isArray(report.images) ? report.images : [])
        .filter((path): path is string => typeof path === "string" && path.startsWith("/view?"))
        .slice(0, 1)
        .map((path) => ({ url: new URL(path, connection.endpoint).href, contentType: "image/png" }))
    if (report.status !== "completed" || images.length === 0) {
        await ctx.runMutation(internal.image_generation_jobs.finalizeImageGenerationJob, {
            falRequestId,
            status: "failed",
            error:
                typeof report.error === "string"
                    ? report.error.slice(0, 500)
                    : "ComfyUI didn't return an image"
        })
        return new Response(null, { status: 204 })
    }

    const { generatedImageIds, failures } = await saveFalImages(
        ctx,
        job,
        job._id,
        falRequestId,
        images
    )
    if (generatedImageIds.length === 0) {
        // The library offers a retry, which works for as long as the link does.
        await ctx.runMutation(internal.image_generation_jobs.markImageGenerationJobStoringFailed, {
            jobId: job._id,
            assetUrls: images,
            error: failures[0]
        })
        return new Response(null, { status: 204 })
    }
    await ctx.runMutation(internal.image_generation_jobs.finalizeImageGenerationJob, {
        falRequestId,
        status: "completed",
        generatedImageIds
    })
    return new Response(null, { status: 204 })
})
