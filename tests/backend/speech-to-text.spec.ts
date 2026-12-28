import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { getUserIdentityMock } = vi.hoisted(() => ({
    getUserIdentityMock: vi.fn()
}))

vi.mock("../../convex/_generated/server", () => ({
    httpAction: (handler: unknown) => handler
}))

vi.mock("../../convex/lib/identity", () => ({
    getUserIdentity: getUserIdentityMock
}))

vi.mock("../../convex/lib/account_deletion_gate", () => ({
    getAccountDeletionBlockerForAction: vi.fn().mockResolvedValue(null)
}))

// The user's key is readable, so only choosing not to use it keeps it out of the request.
vi.mock("../../convex/lib/encryption", () => ({
    decryptKey: vi.fn().mockResolvedValue("user-key")
}))

vi.mock("../../convex/_generated/api", () => ({
    internal: { settings: { getUserSettingsInternal: "getUserSettingsInternal" } }
}))

import { handleTranscription } from "../../workers/fal-r2-ingest/src/transcription"
import { transcribeAudio, transcriptionWorkerCallback } from "../../convex/speech_to_text"

const transcribeAudioHandler = transcribeAudio as unknown as (
    ctx: {
        auth: Record<string, never>
        runQuery: ReturnType<typeof vi.fn>
    },
    request: Request
) => Promise<Response>

type SpeechCtx = Parameters<typeof transcribeAudioHandler>[0]

const createCtx = (settings?: Record<string, unknown>) =>
    ({
        auth: {},
        runQuery: vi.fn().mockResolvedValue(settings ?? { coreAIProviders: {} })
    }) as SpeechCtx

const origin = "https://silkchat.dev"
const env = { FAL_R2_INGEST_SECRET: "test-shared" }
const callback = transcriptionWorkerCallback as unknown as typeof transcribeAudioHandler
const requestTicket = () =>
    transcribeAudioHandler(
        createCtx(),
        new Request("https://site.example/transcribe", {
            method: "POST",
            headers: { Origin: origin }
        })
    )
async function upload(audio?: Blob) {
    const { url, ticket } = await (await requestTicket()).json()
    const form = new FormData()
    if (audio) form.append("audio", audio, "voice.wav")
    return new Request(url, {
        method: "POST",
        headers: {
            Origin: origin,
            "X-SilkChat-Transcription": JSON.stringify(ticket),
            "Content-Length": String((audio?.size ?? 0) + 256)
        },
        body: form
    })
}
const wav = new Blob(["abc"], { type: "audio/wav" })
const provider = vi.fn()
beforeEach(() => {
    getUserIdentityMock.mockReset().mockResolvedValue({ id: "user-1" })
    provider.mockReset().mockResolvedValue(Response.json({ text: " hello world " }))
    vi.stubEnv("OPENROUTER_API_KEY", "internal-key")
    vi.stubEnv("FAL_R2_INGEST_SECRET", env.FAL_R2_INGEST_SECRET)
    vi.stubEnv("FAL_R2_INGEST_URL", "https://worker.example/ingest")
    vi.stubEnv("CONVEX_SITE_URL", "https://site.example")
    vi.stubGlobal(
        "fetch",
        vi.fn((url: string, init: RequestInit) => {
            if (url === "https://site.example/transcribe/worker")
                return callback(createCtx(), new Request(url, init))
            return provider(url, init)
        })
    )
})
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})
describe("voice input", () => {
    it("requires authentication and configuration before issuing an upload ticket", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ error: "Unauthorized" })
        expect((await requestTicket()).status).toBe(401)
        vi.stubEnv("OPENROUTER_API_KEY", "")
        expect((await requestTicket()).status).toBe(503)
    })
    it("rejects old uploads to Convex and never gives a browser ticket access to the app key", async () => {
        const req = await upload(wav)
        expect((await transcribeAudioHandler(createCtx(), req)).status).toBe(400)
        const raw = req.headers.get("X-SilkChat-Transcription")!
        expect(raw).not.toContain("internal-key")
        const { timestamp, signature } = JSON.parse(raw)
        expect(
            (
                await callback(
                    createCtx(),
                    new Request("https://site.example/transcribe/worker", {
                        headers: {
                            "X-SilkChat-Ingest-Timestamp": timestamp,
                            "X-SilkChat-Ingest-Signature": signature
                        }
                    })
                )
            ).status
        ).toBe(401)
        req.headers.set("Origin", "https://other.example")
        expect((await handleTranscription(req, env)).status).toBe(401)
        expect(fetch).not.toHaveBeenCalled()
    })
    it("rejects missing, oversized and unsupported recordings before sending audio upstream", async () => {
        expect((await handleTranscription(await upload(), env)).status).toBe(400)
        const req = await upload(wav)
        req.headers.set("Content-Length", String(26 * 1024 * 1024))
        expect((await handleTranscription(req, env)).status).toBe(413)
        expect(
            (
                await handleTranscription(
                    await upload(new Blob(["abc"], { type: "audio/webm" })),
                    env
                )
            ).status
        ).toBe(400)
        expect(provider).not.toHaveBeenCalled()
    })
    it("only sends audio to OpenRouter, using the app key", async () => {
        const res = await handleTranscription(await upload(wav), env)
        expect(await res.json()).toEqual({ text: "hello world" })
        expect(vi.mocked(fetch).mock.calls[0][1]?.body).toBeUndefined()
        const [url, init] = provider.mock.calls[0]
        expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions")
        expect(init.headers.Authorization).toBe("Bearer internal-key")
        expect(init.body.get("model")).toBe("microsoft/mai-transcribe-2")
        expect(await init.body.get("file").text()).toBe("abc")
    })
    it.each([
        [402, 502],
        [429, 429]
    ])("maps provider status %i without disclosing its body", async (status, expected) => {
        provider.mockResolvedValue(new Response("private", { status }))
        const res = await handleTranscription(await upload(wav), env)
        expect(res.status).toBe(expected)
        expect(await res.text()).not.toContain("private")
    })
})
