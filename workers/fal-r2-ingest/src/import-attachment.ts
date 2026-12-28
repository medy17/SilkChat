import {
    ATTACHMENT_REJECTED_STATUS,
    type ImportedAttachment,
    parseAttachmentImportRequest
} from "../../../convex/lib/attachment_import"
import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    verifyFalR2IngestBody
} from "../../../convex/lib/fal_r2_ingest"
import { readSpeechRequest } from "../../../convex/lib/speech_ticket"
import { ensureAttachmentFilename } from "../../../convex/lib/thread_import_core/shared"
import {
    MAX_FILE_SIZE,
    MAX_TOKENS_PER_FILE,
    estimateTokenCount,
    formatFileSizeLimit,
    getCorrectMimeType,
    getFileTypeInfo,
    isSupportedFile
} from "../../../src/lib/file_constants"
import { PDF_IMPORT_ERROR, isImportedPdf } from "../../../src/lib/import-attachment-policy"
import type { FalR2WorkerEnv } from "./index"

const MAX_REQUEST_BYTES = 64 * 1024
const DOWNLOAD_TIMEOUT_MS = 30_000

/** Something about the attachment itself, so trying again won't help. */
class RejectedAttachmentError extends Error {}

const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } })

const sanitizeKeySegment = (name: string) =>
    name
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 120) || "file"

const readWithinLimit = async (response: Response, limit: number) => {
    const tooLarge = () =>
        new RejectedAttachmentError(`File size exceeds ${formatFileSizeLimit(limit)} limit`)
    if (Number(response.headers.get("Content-Length")) > limit) {
        await response.body?.cancel()
        throw tooLarge()
    }
    const chunks: Uint8Array[] = []
    let size = 0
    const reader = response.body?.getReader()
    while (reader) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
            await reader.cancel()
            throw tooLarge()
        }
        chunks.push(value)
    }
    return await new Blob(chunks as BlobPart[]).arrayBuffer()
}

const download = async (url: string) => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
        if (response.ok) return response
        await response.body?.cancel()
        throw new Error(`Failed to download attachment (${response.status})`)
    } catch (error) {
        throw new RejectedAttachmentError(
            error instanceof Error ? error.message : "Failed to download attachment"
        )
    }
}

export const handleAttachmentImport = async (
    request: Request,
    env: Pick<FalR2WorkerEnv, "FAL_R2_INGEST_SECRET" | "DESTINATION_BUCKET">
) => {
    if (request.method !== "POST") return json({ error: "Not found" }, 404)
    const secret = env.FAL_R2_INGEST_SECRET
    if (!secret) return json({ error: "Worker secret is not configured" }, 503)

    const body = await readSpeechRequest(request, MAX_REQUEST_BYTES).catch(() => null)
    if (body === null) return json({ error: "Invalid request" }, 400)
    const verified = await verifyFalR2IngestBody({
        body,
        secret,
        timestamp: request.headers.get(FAL_R2_INGEST_TIMESTAMP_HEADER),
        signature: request.headers.get(FAL_R2_INGEST_SIGNATURE_HEADER)
    })
    if (!verified) return json({ error: "Invalid signature" }, 401)
    const task = parseAttachmentImportRequest(body)
    if (!task) return json({ error: "Invalid request" }, 400)

    try {
        const response = await download(task.url)
        const mimeType = response.headers.get("Content-Type") || undefined
        const fileName = ensureAttachmentFilename({
            fileNameHint: task.filename,
            url: task.url,
            mimeType
        })
        const rejection = isImportedPdf({ filename: task.filename, url: task.url, mimeType })
            ? PDF_IMPORT_ERROR
            : isSupportedFile(fileName, mimeType)
              ? null
              : `Unsupported file type: ${fileName}`
        if (rejection) {
            await response.body?.cancel()
            throw new RejectedAttachmentError(rejection)
        }

        const bytes = await readWithinLimit(response, MAX_FILE_SIZE)
        const { isText, isImage, isSvg } = getFileTypeInfo(fileName, mimeType)
        if (
            isText &&
            (!isImage || isSvg) &&
            estimateTokenCount(new TextDecoder().decode(bytes)) > MAX_TOKENS_PER_FILE
        ) {
            throw new RejectedAttachmentError(
                `File exceeds ${MAX_TOKENS_PER_FILE.toLocaleString()} token limit`
            )
        }

        const key = `${task.keyPrefix}${sanitizeKeySegment(fileName)}`
        const fileType = getCorrectMimeType(fileName, mimeType)
        await env.DESTINATION_BUCKET.put(key, bytes, { httpMetadata: { contentType: fileType } })
        return json({ key, fileName, fileType } satisfies ImportedAttachment)
    } catch (error) {
        const message = error instanceof Error ? error.message : "Attachment import failed"
        const rejected = error instanceof RejectedAttachmentError
        console[rejected ? "warn" : "error"](
            JSON.stringify({ message: "attachment import failed", rejected, error: message })
        )
        return json({ error: message }, rejected ? ATTACHMENT_REJECTED_STATUS : 502)
    }
}
