import { httpAction } from "./_generated/server"
import { getAccountDeletionBlockerForAction } from "./lib/account_deletion_gate"
import { getUserIdentity } from "./lib/identity"
import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    signFalR2IngestBody,
    verifyFalR2IngestBody
} from "./lib/fal_r2_ingest"
import { COMPOSER_TRANSCRIPTION_MODEL } from "./lib/models/microsoft"
import { getOpenRouterAttribution } from "./lib/openrouter_attribution"

const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } })

// Only signs an upload ticket. The browser sends the recording straight to the Worker.
export const transcribeAudio = httpAction(async (ctx, request) => {
    const user = await getUserIdentity(ctx.auth, { allowAnons: false })
    if ("error" in user) return json({ error: "Unauthorized" }, 401)
    if (await getAccountDeletionBlockerForAction(ctx, user.id))
        return json({ error: "Account deletion is in progress" }, 403)
    const secret = process.env.FAL_R2_INGEST_SECRET?.trim()
    const endpoint = process.env.FAL_R2_INGEST_URL?.trim()
    const origin = request.headers.get("Origin")
    if (
        !origin ||
        request.headers.has("Content-Type") ||
        Number(request.headers.get("Content-Length")) > 0
    )
        return json({ error: "Refresh the page before recording again." }, 400)
    if (
        !secret ||
        !endpoint ||
        !process.env.OPENROUTER_API_KEY?.trim() ||
        !process.env.CONVEX_SITE_URL
    )
        return json({ error: "Voice input service not configured." }, 503)
    const body = JSON.stringify({
        purpose: "transcribe",
        origin,
        userId: user.id,
        callbackUrl: new URL("/transcribe/worker", process.env.CONVEX_SITE_URL).href
    })
    return json({
        url: new URL("/transcribe", endpoint).href,
        ticket: { body, ...(await signFalR2IngestBody(body, secret)) }
    })
})

// The browser's upload ticket cannot be replayed as a Worker credential request.
export const transcriptionWorkerCallback = httpAction(async (_ctx, request) => {
    const secret = process.env.FAL_R2_INGEST_SECRET?.trim()
    if (
        !secret ||
        !(await verifyFalR2IngestBody({
            secret,
            body: "transcribe:provider",
            timestamp: request.headers.get(FAL_R2_INGEST_TIMESTAMP_HEADER),
            signature: request.headers.get(FAL_R2_INGEST_SIGNATURE_HEADER)
        }))
    )
        return json({ error: "Unauthorized" }, 401)
    const key = process.env.OPENROUTER_API_KEY?.trim()
    const model = COMPOSER_TRANSCRIPTION_MODEL.adapters
        .find((a) => a.startsWith("openrouter:"))
        ?.slice("openrouter:".length)
    if (!key || !model) return json({ error: "Voice input service not configured." }, 503)
    return json({
        key,
        model,
        attribution: getOpenRouterAttribution(),
        formats: COMPOSER_TRANSCRIPTION_MODEL.transcription.acceptedFormats
    })
})
