"use node"

import type { ActionCtx } from "./_generated/server"
import { r2 } from "./attachments"
import {
    ATTACHMENT_REJECTED_STATUS,
    type AttachmentImportRequest,
    type ImportedAttachment
} from "./lib/attachment_import"
import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    signFalR2IngestBody
} from "./lib/fal_r2_ingest"
import { requireFalIngestConfig } from "./lib/image_generation/save_fal_images"

/** The storage Worker failed, rather than one attachment, so the import must not quietly go on. */
export class AttachmentStorageError extends Error {}

/** Has the Worker copy an attachment into R2. The file itself never reaches Convex. */
export const mirrorRemoteAttachment = async ({
    ctx,
    authorId,
    url,
    filename
}: {
    ctx: Pick<ActionCtx, "runAction" | "runMutation" | "runQuery">
    authorId: string
    url: string
    filename: string
}): Promise<ImportedAttachment> => {
    const task: AttachmentImportRequest = {
        purpose: "import-attachment",
        url,
        filename,
        keyPrefix: `attachments/${authorId}/${Date.now()}-${crypto.randomUUID()}-`
    }
    let response: Response
    try {
        const { endpoint, secret } = requireFalIngestConfig()
        const body = JSON.stringify(task)
        const signed = await signFalR2IngestBody(body, secret)
        response = await fetch(new URL("/import-attachment", endpoint), {
            method: "POST",
            redirect: "manual",
            headers: {
                "Content-Type": "application/json",
                [FAL_R2_INGEST_SIGNATURE_HEADER]: signed.signature,
                [FAL_R2_INGEST_TIMESTAMP_HEADER]: signed.timestamp
            },
            body,
            signal: AbortSignal.timeout(60_000)
        })
    } catch (error) {
        console.error("[import] Attachment storage worker is unreachable", error)
        throw new AttachmentStorageError("Attachments could not be saved. Please try again.")
    }

    if (response.status === ATTACHMENT_REJECTED_STATUS) {
        throw new Error((await response.json()).error)
    }
    if (response.status !== 200) {
        console.error("[import] Attachment storage worker failed", response.status)
        throw new AttachmentStorageError("Attachments could not be saved. Please try again.")
    }

    const imported: ImportedAttachment = await response.json()
    try {
        await r2.syncMetadata(ctx, imported.key, { authorId })
    } catch (error) {
        console.error("[import] Attachment owner could not be recorded", error)
        // Account deletion finds files by owner, so a file without one would never be removed.
        await r2.deleteObject(ctx, imported.key).catch((cause) => {
            console.error("[import] Attachment without an owner was left in storage", cause)
        })
        throw new AttachmentStorageError("Attachments could not be saved. Please try again.")
    }
    return imported
}
