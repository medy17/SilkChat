import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    signFalR2IngestBody,
    verifyFalR2IngestBody
} from "../../../convex/lib/fal_r2_ingest"
import { getTranscriptionAudioFormat } from "../../../convex/lib/models/transcription"
import type { FalR2WorkerEnv } from "./index"

const maxAudio = 25 * 1024 * 1024
const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }
const error = (error: string, status: number) => Response.json({ error }, { status, headers })

export async function handleTranscription(
    request: Request,
    env: Pick<FalR2WorkerEnv, "FAL_R2_INGEST_SECRET">
) {
    if (request.method === "OPTIONS")
        return new Response(null, {
            status: 204,
            headers: {
                ...headers,
                "Access-Control-Allow-Methods": "POST",
                "Access-Control-Allow-Headers": "Content-Type, X-SilkChat-Transcription"
            }
        })
    if (request.method !== "POST") return error("Not found", 404)
    const secret = env.FAL_R2_INGEST_SECRET
    let callback: string
    try {
        const { body, timestamp, signature } = JSON.parse(
            request.headers.get("X-SilkChat-Transcription") ?? ""
        )
        if (
            !secret ||
            typeof body !== "string" ||
            typeof signature !== "string" ||
            typeof timestamp !== "string" ||
            !(await verifyFalR2IngestBody({ secret, body, timestamp, signature }))
        )
            throw new Error()
        const ticket = JSON.parse(body)
        if (
            ticket.purpose !== "transcribe" ||
            !ticket.origin ||
            ticket.origin !== request.headers.get("Origin")
        )
            throw new Error()
        callback = ticket.callbackUrl
    } catch {
        return error("Unauthorized", 401)
    }
    const length = Number(request.headers.get("Content-Length"))
    if (!Number.isSafeInteger(length) || length <= 0 || length > maxAudio + 65536)
        return error("Audio file too large (max 25MB)", 413)
    const audio = await request
        .formData()
        .then((data) => data.get("audio"))
        .catch(() => null)
    if (!audio || typeof audio === "string" || !audio.size)
        return error("No audio file provided", 400)
    if (audio.size > maxAudio) return error("Audio file too large (max 25MB)", 413)
    try {
        const signed = await signFalR2IngestBody("transcribe:provider", secret)
        const config = await fetch(callback, {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(15000),
            headers: {
                [FAL_R2_INGEST_SIGNATURE_HEADER]: signed.signature,
                [FAL_R2_INGEST_TIMESTAMP_HEADER]: signed.timestamp
            }
        })
        if (!config.ok) throw new Error(`Convex callback returned ${config.status}`)
        const { key, model, formats, attribution } = (await config.json()) as {
            key: string
            model: string
            formats: string[]
            attribution: { appUrl: string; appName: string; headers: Record<string, string> }
        }
        const format = getTranscriptionAudioFormat(audio.type)
        if (!format || !formats.includes(format))
            return error("Unsupported transcription audio format. Please record again.", 400)
        const form = new FormData()
        form.append("file", audio, `audio.${format}`)
        form.append("model", model)
        const response = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(120000),
            headers: {
                Authorization: `Bearer ${key}`,
                "HTTP-Referer": attribution.appUrl,
                "X-OpenRouter-Title": attribution.appName,
                ...attribution.headers
            },
            body: form
        })
        if (response.status === 429)
            return error("Rate limit exceeded. Please try again later.", 429)
        if (!response.ok) throw new Error(`OpenRouter returned ${response.status}`)
        const { text } = (await response.json()) as { text?: string }
        return Response.json({ text: text?.trim() || "" }, { headers })
    } catch (cause) {
        console.error(
            JSON.stringify({
                message: "transcription failed",
                error: cause instanceof Error ? cause.message : "Unknown error"
            })
        )
        return error("Transcription service temporarily unavailable", 502)
    }
}
