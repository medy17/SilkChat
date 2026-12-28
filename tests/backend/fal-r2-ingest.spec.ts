import { afterEach, describe, expect, it, vi } from "vitest"
import {
    createFalR2IngestTasks,
    ingestFalImagesViaWorker,
    saveFalImages
} from "../../convex/lib/image_generation/save_fal_images"
import {
    FAL_R2_INGEST_SIGNATURE_HEADER,
    FAL_R2_INGEST_TIMESTAMP_HEADER,
    FAL_R2_INGEST_VERSION,
    type FalR2IngestEnvelope,
    parseFalR2IngestEnvelope,
    signFalR2IngestBody,
    verifyFalR2IngestBody
} from "../../convex/lib/fal_r2_ingest"
import {
    type FalR2WorkerEnv,
    handleIngestRequest,
    storeFalAsset
} from "../../workers/fal-r2-ingest/src/index"

const task = {
    sourceUrl: "https://v3b.fal.media/files/b/image.png",
    storageKey: "generations/user-1/job-1-1-fal.png",
    contentType: "image/png"
}
const envelope: FalR2IngestEnvelope = {
    version: FAL_R2_INGEST_VERSION,
    tasks: [task]
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe("fal R2 ingestion", () => {
    it("authenticates exact request bodies and rejects stale or changed payloads", async () => {
        const body = JSON.stringify(envelope)
        const signed = await signFalR2IngestBody(body, "shared-secret")

        await expect(
            verifyFalR2IngestBody({
                body,
                secret: "shared-secret",
                timestamp: signed.timestamp,
                signature: signed.signature
            })
        ).resolves.toBe(true)
        await expect(
            verifyFalR2IngestBody({
                body: `${body} `,
                secret: "shared-secret",
                timestamp: signed.timestamp,
                signature: signed.signature
            })
        ).resolves.toBe(false)
        await expect(
            verifyFalR2IngestBody({
                body,
                secret: "shared-secret",
                timestamp: signed.timestamp,
                signature: signed.signature,
                nowSeconds: Number(signed.timestamp) + 301
            })
        ).resolves.toBe(false)
    })

    it("accepts only HTTPS sources and generation keys", () => {
        expect(parseFalR2IngestEnvelope(envelope)).toEqual(envelope)
        expect(
            parseFalR2IngestEnvelope({
                ...envelope,
                tasks: [{ ...task, sourceUrl: "http://v3b.fal.media/image.png" }]
            })
        ).toBeNull()
        expect(
            parseFalR2IngestEnvelope({
                ...envelope,
                tasks: [{ ...task, storageKey: "attachments/user-1/file.png" }]
            })
        ).toBeNull()
    })

    it("creates deterministic object keys for webhook retries", () => {
        const args = {
            jobId: "job-1",
            userId: "user-1",
            images: [{ url: task.sourceUrl, contentType: "image/jpeg" }]
        }

        expect(createFalR2IngestTasks(args)).toEqual(createFalR2IngestTasks(args))
        expect(createFalR2IngestTasks(args)[0]).toMatchObject({
            storageKey: "generations/user-1/job-1-1-fal.jpg"
        })
    })

    it("sends one signed request to the Worker", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
        vi.stubGlobal("fetch", fetchMock)

        await expect(
            ingestFalImagesViaWorker([task], {
                endpoint: "https://ingest.example.com/ingest",
                secret: "shared-secret"
            })
        ).resolves.toBeUndefined()

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        const headers = new Headers(init.headers)
        expect(url).toBe("https://ingest.example.com/ingest")
        await expect(
            verifyFalR2IngestBody({
                body: String(init.body),
                secret: "shared-secret",
                timestamp: headers.get(FAL_R2_INGEST_TIMESTAMP_HEADER),
                signature: headers.get(FAL_R2_INGEST_SIGNATURE_HEADER)
            })
        ).resolves.toBe(true)
    })

    it.each([404, 502, 200])(
        "keeps failed Worker responses (%s) off the Convex download path",
        async (status) => {
            const endpoint = "https://worker.example/ingest"
            vi.stubEnv("FAL_R2_INGEST_URL", endpoint)
            vi.stubEnv("FAL_R2_INGEST_SECRET", "test-secret")
            const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status }))
            vi.stubGlobal("fetch", fetchMock)
            const result = await saveFalImages(
                {} as never,
                {
                    userId: "user-1",
                    appModelId: "test",
                    prompt: "example",
                    aspectRatio: "1:1",
                    referenceImageKeys: []
                },
                "job-1" as never,
                "request-1",
                [{ url: task.sourceUrl }]
            )
            expect(result.generatedImageIds).toEqual([])
            expect(result.failures).toEqual([expect.stringContaining(String(status))])
            expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([endpoint])
        }
    )

    it("passes the original fixed-length fal response stream into R2", async () => {
        const upstreamResponse = new Response(new Uint8Array([1, 2, 3]), {
            headers: { "Content-Length": "3", "Content-Type": "image/png" }
        })
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstreamResponse))
        const put = vi.fn(async (_key: string, body: ReadableStream<Uint8Array>) => {
            expect(body).toBe(upstreamResponse.body)
            expect(new Uint8Array(await new Response(body).arrayBuffer())).toEqual(
                new Uint8Array([1, 2, 3])
            )
            return { size: 3, httpMetadata: { contentType: "image/png" } }
        })
        const body = JSON.stringify(envelope)
        const signed = await signFalR2IngestBody(body, "shared-secret")
        const request = new Request("https://ingest.example.com/ingest", {
            method: "POST",
            headers: {
                [FAL_R2_INGEST_SIGNATURE_HEADER]: signed.signature,
                [FAL_R2_INGEST_TIMESTAMP_HEADER]: signed.timestamp
            },
            body
        })
        const env = {
            FAL_R2_INGEST_SECRET: "shared-secret",
            ALLOWED_SOURCE_HOSTS: ".fal.media",
            MAX_ASSET_BYTES: "104857600",
            UPSTREAM_TIMEOUT_MS: "120000",
            DESTINATION_BUCKET: { head: vi.fn(async () => null), put }
        } as FalR2WorkerEnv

        const response = await handleIngestRequest(request, env)

        expect(response.status).toBe(204)
        expect(put).toHaveBeenCalledOnce()
    })

    it("takes any host for a person's own server, but keeps nothing that isn't a PNG", async () => {
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
        const stored = new Map<string, Uint8Array>()
        const env = {
            ALLOWED_SOURCE_HOSTS: ".fal.media",
            DESTINATION_BUCKET: {
                head: async () => null,
                put: async (key: string, body: ReadableStream<Uint8Array>) => {
                    stored.set(key, new Uint8Array(await new Response(body).arrayBuffer()))
                    return { size: 1 }
                },
                get: async (key: string) => new Response(stored.get(key)?.slice(0, 8)),
                delete: async (key: string) => stored.delete(key)
            }
        } as unknown as FalR2WorkerEnv
        const answer = (body: Uint8Array<ArrayBuffer>) =>
            vi.stubGlobal("fetch", async () => {
                return new Response(body, {
                    headers: { "Content-Length": `${body.length}`, "Content-Type": "image/png" }
                })
            })
        const own = { ...task, sourceUrl: "https://home.example.com/view?a=1" }

        answer(png)
        await expect(storeFalAsset(own, env)).rejects.toThrow("host is not allowed")
        await storeFalAsset({ ...own, isUserServer: true }, env)
        expect(stored.get(task.storageKey)).toEqual(png)

        answer(new TextEncoder().encode("<script>alert(1)</script>"))
        await expect(storeFalAsset({ ...own, isUserServer: true }, env)).rejects.toThrow(
            "didn't return an image"
        )
        expect(stored.size).toBe(0)
    })

    it("rejects fal responses without a valid Content-Length", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                new Response(new Uint8Array([1, 2, 3]), {
                    headers: { "Content-Type": "image/png" }
                })
            )
        )
        const env = {
            FAL_R2_INGEST_SECRET: "shared-secret",
            ALLOWED_SOURCE_HOSTS: ".fal.media",
            MAX_ASSET_BYTES: "2",
            UPSTREAM_TIMEOUT_MS: "120000",
            DESTINATION_BUCKET: {
                head: vi.fn(async () => null),
                put: vi.fn(async (_key: string, body: ReadableStream<Uint8Array>) => {
                    await new Response(body).arrayBuffer()
                    return null
                })
            }
        } as FalR2WorkerEnv

        await expect(storeFalAsset(task, env)).rejects.toThrow(
            "Upstream did not declare a valid asset size"
        )
        expect(env.DESTINATION_BUCKET.put).not.toHaveBeenCalled()
    })

    it("rejects fal responses whose declared size exceeds the asset limit", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                new Response(new Uint8Array([1, 2, 3]), {
                    headers: { "Content-Length": "3", "Content-Type": "image/png" }
                })
            )
        )
        const env = {
            FAL_R2_INGEST_SECRET: "shared-secret",
            ALLOWED_SOURCE_HOSTS: ".fal.media",
            MAX_ASSET_BYTES: "2",
            UPSTREAM_TIMEOUT_MS: "120000",
            DESTINATION_BUCKET: {
                head: vi.fn(async () => null),
                put: vi.fn()
            }
        } as FalR2WorkerEnv

        await expect(storeFalAsset(task, env)).rejects.toThrow("Asset exceeds the upload limit")
        expect(env.DESTINATION_BUCKET.put).not.toHaveBeenCalled()
    })
})
