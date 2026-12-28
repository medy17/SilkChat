import { COMFY_ID_PREFIX } from "../comfyui"
import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    FAL_R2_INGEST_VERSION,
    type FalR2IngestTask,
    signFalR2IngestBody
} from "../fal_r2_ingest"
import { internal } from "../../_generated/api"
import type { Doc, Id } from "../../_generated/dataModel"
import type { ActionCtx } from "../../_generated/server"
import { r2 } from "../../attachments"
import type { FalGeneratedImage } from "../models/fal"

const getExtensionFromContentType = (contentType?: string) => {
    const normalized = contentType?.split(";")[0]?.trim().toLowerCase()
    switch (normalized) {
        case "image/jpeg":
        case "image/jpg":
            return "jpg"
        case "image/webp":
            return "webp"
        case "image/avif":
            return "avif"
        case "image/gif":
            return "gif"
        default:
            return "png"
    }
}

export const requireFalIngestConfig = () => {
    const endpoint = process.env.FAL_R2_INGEST_URL?.trim()
    const secret = process.env.FAL_R2_INGEST_SECRET?.trim()
    if (
        !endpoint ||
        !secret ||
        !URL.canParse(endpoint) ||
        new URL(endpoint).protocol !== "https:" ||
        new URL(endpoint).pathname !== "/ingest"
    ) {
        throw new Error("The image storage worker is not configured correctly.")
    }
    return { endpoint, secret }
}

export const createFalR2IngestTasks = ({
    jobId,
    userId,
    images,
    isUserServer
}: {
    jobId: Id<"imageGenerationJobs"> | string
    userId: string
    images: FalGeneratedImage[]
    isUserServer?: boolean
}): FalR2IngestTask[] =>
    images.map((image, index) => ({
        sourceUrl: image.url,
        storageKey: `generations/${userId}/${jobId}-${index + 1}-fal.${getExtensionFromContentType(image.contentType)}`,
        ...(image.contentType ? { contentType: image.contentType } : {}),
        ...(isUserServer ? { isUserServer: true } : {})
    }))

export const ingestFalImagesViaWorker = async (
    tasks: FalR2IngestTask[],
    config = requireFalIngestConfig()
) => {
    const body = JSON.stringify({ version: FAL_R2_INGEST_VERSION, tasks })
    const signed = await signFalR2IngestBody(body, config.secret)
    const response = await fetch(config.endpoint, {
        method: "POST",
        redirect: "manual",
        headers: {
            "Content-Type": "application/json",
            [FAL_R2_INGEST_SIGNATURE_HEADER]: signed.signature,
            [FAL_R2_INGEST_TIMESTAMP_HEADER]: signed.timestamp
        },
        body,
        signal: AbortSignal.timeout(130_000)
    })
    if (response.status !== 204) throw new Error(`Fal R2 ingest worker returned ${response.status}`)
}

type ImageJob = Pick<
    Doc<"imageGenerationJobs">,
    | "userId"
    | "prompt"
    | "appModelId"
    | "aspectRatio"
    | "resolution"
    | "transparentBackground"
    | "referenceImageKeys"
>

export async function saveFalImages(
    ctx: ActionCtx,
    job: ImageJob,
    generationJobId: Id<"imageGenerationJobs">,
    falRequestId: string,
    images: FalGeneratedImage[]
) {
    const generatedImageIds: Id<"generatedImages">[] = []
    const failures: string[] = []
    const tasks = createFalR2IngestTasks({
        jobId: generationJobId,
        userId: job.userId,
        images,
        isUserServer: falRequestId.startsWith(COMFY_ID_PREFIX)
    })
    // A batch may have partly reached R2. Retry with the same keys so the Worker
    // can reuse completed objects. Convex must never retrieve the source URLs.
    try {
        await ingestFalImagesViaWorker(tasks)
    } catch (error) {
        failures.push(error instanceof Error ? error.message : "Image storage failed.")
        return { generatedImageIds, failures }
    }
    for (const { storageKey } of tasks) {
        try {
            await r2.syncMetadata(ctx, storageKey, { authorId: job.userId })
            const id: Id<"generatedImages"> = await ctx.runMutation(
                internal.images.insertGeneratedImage,
                {
                    userId: job.userId,
                    storageKey,
                    prompt: job.prompt,
                    modelId: job.appModelId,
                    aspectRatio: job.aspectRatio,
                    resolution: job.resolution,
                    transparentBackground: job.transparentBackground,
                    referenceImageKeys: job.referenceImageKeys,
                    generationJobId,
                    falRequestId
                }
            )
            generatedImageIds.push(id)
        } catch (error) {
            failures.push(error instanceof Error ? error.message : "Unknown image storage error")
        }
    }
    return { generatedImageIds, failures }
}
