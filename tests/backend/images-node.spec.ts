import { beforeEach, describe, expect, it, vi } from "vitest"

const {
    falConfigMock,
    falQueueSubmitMock,
    getUserIdentityMock,
    r2GetMetadataMock,
    r2GetUrlMock,
    r2StoreMock
} = vi.hoisted(() => ({
    falConfigMock: vi.fn(),
    falQueueSubmitMock: vi.fn(),
    getUserIdentityMock: vi.fn(),
    r2GetMetadataMock: vi.fn(),
    r2GetUrlMock: vi.fn(),
    r2StoreMock: vi.fn()
}))

vi.mock("@fal-ai/client", () => ({
    fal: {
        config: falConfigMock,
        queue: {
            submit: falQueueSubmitMock
        }
    }
}))

vi.mock("../../convex/_generated/api", () => ({
    internal: {
        credits: {
            getUserCreditStateInternal: "getUserCreditStateInternal",
            reserveCreditForMessage: "reserveCreditForMessage",
            releaseReservedCreditForMessage: "releaseReservedCreditForMessage"
        },
        account_deletion: {
            getAccountDeletionBlockerInternal: "getAccountDeletionBlockerInternal"
        },
        messages: {
            claimPreparedImageGenerationCard: "claimPreparedImageGenerationCard",
            patchPreparedImageGenerationToolResult: "patchPreparedImageGenerationToolResult"
        },
        threads: {
            getThreadById: "getThreadById"
        },
        image_generation_jobs: {
            createImageGenerationJob: "createImageGenerationJob",
            attachFalRequestToImageGenerationJob: "attachFalRequestToImageGenerationJob",
            markImageGenerationJobFailed: "markImageGenerationJobFailed"
        },
        images: {
            insertGeneratedImage: "insertGeneratedImage"
        }
    }
}))

vi.mock("../../convex/lib/identity", () => ({
    getUserIdentity: getUserIdentityMock
}))

vi.mock("../../convex/attachments", () => ({
    r2: {
        store: r2StoreMock,
        getMetadata: r2GetMetadataMock,
        getUrl: r2GetUrlMock
    }
}))

import {
    confirmPreparedChatImageGeneration,
    generateStandaloneImage
} from "../../convex/images_node"
import { FAL_IMAGE_SAFETY_MESSAGE } from "../../convex/lib/models/fal"

type GenerateStandaloneImageCtx = {
    auth: Record<string, unknown>
    runMutation: ReturnType<typeof vi.fn>
    runQuery: ReturnType<typeof vi.fn>
}

const generateStandaloneImageHandler = generateStandaloneImage as unknown as (
    ctx: GenerateStandaloneImageCtx,
    args: {
        prompt: string
        modelId: string
        clientRequestId?: string
        aspectRatio?: string
        resolution?: string
        quality?: "low" | "medium" | "high" | "xhigh" | "max"
        referenceImageIds?: string[]
    }
) => Promise<string[]>
const confirmPreparedChatImageGenerationHandler = confirmPreparedChatImageGeneration as unknown as (
    ctx: GenerateStandaloneImageCtx,
    args: {
        threadId: string
        assistantMessageId: string
        toolCallId: string
        cardId: string
    }
) => Promise<string[]>

const createCtx = (): GenerateStandaloneImageCtx =>
    ({
        auth: {},
        runMutation: vi.fn().mockImplementation(async (name: string) => {
            if (name === "reserveCreditForMessage") {
                return { allowed: true, bypassed: false, existing: false, committed: false }
            }

            if (name === "createImageGenerationJob") {
                return "image-generation-job-1"
            }

            return null
        }),
        runQuery: vi.fn().mockImplementation(async (name: string) => {
            if (name === "getAccountDeletionBlockerInternal") {
                return null
            }

            return null
        })
    }) as GenerateStandaloneImageCtx

describe("images_node", () => {
    beforeEach(() => {
        vi.stubEnv("FAL_R2_INGEST_URL", "https://worker.example/ingest")
        vi.stubEnv("FAL_R2_INGEST_SECRET", "test-secret")
        vi.stubEnv("FAL_KEY", "fal-key")
        vi.stubEnv("FAL_USAGE_PRICING_ESTIMATE_ENABLED", "0")
        vi.stubEnv("DEV_CREDIT_LAB_ENABLED", "0")
        vi.stubEnv("CONVEX_SITE_URL", "https://silkchat.convex.site/")
        vi.stubEnv("VITE_BETTER_AUTH_URL", "https://app.example.com")
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                new Response(JSON.stringify({ total_cost: 0.1, currency: "USD" }), {
                    status: 200,
                    headers: { "Content-Type": "application/json" }
                })
            )
        )
        getUserIdentityMock.mockReset().mockResolvedValue({ id: "user-1" })
        falConfigMock.mockReset()
        falQueueSubmitMock.mockReset().mockResolvedValue({
            request_id: "fal-request-1",
            gateway_request_id: "fal-gateway-request-1"
        })
        r2GetMetadataMock.mockReset().mockImplementation(async (ctx: unknown, key: string) => ({
            authorId: "user-1",
            type: "image/png",
            size: key.startsWith("generations/") ? 1024 : undefined
        }))
        r2GetUrlMock.mockReset().mockImplementation(async (key: string) => {
            const suffix = encodeURIComponent(key)
            return `https://cdn.example.com/${suffix}`
        })
        r2StoreMock
            .mockReset()
            .mockImplementation(
                async (_ctx: unknown, _bytes: unknown, options: { key: string }) => options.key
            )
    })

    it.each(["", "https://worker.example/enqueue"])(
        "blocks an invalid Worker endpoint before reserving credits (%s)",
        async (url) => {
            vi.stubEnv("FAL_R2_INGEST_URL", url)
            const ctx = createCtx()
            await expect(
                generateStandaloneImageHandler(ctx, {
                    prompt: "test",
                    modelId: "gpt-5.4-image-2",
                    aspectRatio: "1:1"
                })
            ).rejects.toThrow("storage worker")
            expect(ctx.runMutation).not.toHaveBeenCalledWith(
                "reserveCreditForMessage",
                expect.anything()
            )
            expect(falQueueSubmitMock).not.toHaveBeenCalled()
        }
    )

    it("rejects free users before submitting to fal", async () => {
        const ctx = createCtx()
        ctx.runMutation.mockImplementationOnce(async () => ({
            allowed: false,
            reason: "plan"
        }))

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5.4-image-2",
                aspectRatio: "1:1"
            })
        ).rejects.toThrow("Pro plan required for image generation.")

        expect(falQueueSubmitMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                userId: "user-1",
                modelId: "gpt-5.4-image-2",
                providerSource: "internal",
                feature: "image",
                counted: true,
                requiredPlan: "pro"
            })
        )
    })

    it("submits standalone image generation to fal queue and records a job", async () => {
        const ctx = createCtx()

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5.4-image-2",
                clientRequestId: "client-request-1",
                aspectRatio: "1:1",
                resolution: "1K"
            })
        ).resolves.toEqual(["image-generation-job-1"])

        expect(falConfigMock).toHaveBeenCalledWith({ credentials: "fal-key" })
        expect(falQueueSubmitMock).toHaveBeenCalledWith("openai/gpt-image-2", {
            input: expect.objectContaining({
                prompt: "A test image",
                image_size: { width: 1024, height: 1024 },
                quality: "medium",
                enable_safety_checker: false,
                num_images: 1,
                output_format: "png"
            }),
            webhookUrl: "https://silkchat.convex.site/webhooks/fal?jobId=image-generation-job-1"
        })
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                reservedMicrousd: 53_000,
                pricingSource: "fal_manual"
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith("createImageGenerationJob", {
            userId: "user-1",
            clientRequestId: "client-request-1",
            appModelId: "gpt-5.4-image-2",
            falEndpoint: "openai/gpt-image-2",
            prompt: "A test image",
            aspectRatio: "1:1",
            resolution: "1K",
            referenceImageKeys: [],
            creditEventKey: expect.stringContaining("standalone-image:")
        })
        expect(ctx.runMutation).toHaveBeenCalledWith("attachFalRequestToImageGenerationJob", {
            jobId: "image-generation-job-1",
            falRequestId: "fal-request-1",
            falGatewayRequestId: "fal-gateway-request-1"
        })
    })

    it.each([
        ["flare", true, "xhigh", "xhigh", 93_700],
        ["sunburst", true, "max", "max", 210_800],
        ["flare", false, "max", "high", 52_700],
        ["sunburst", false, "low", "high", 52_700]
    ] as const)(
        "gates %s quality overrides for staff=%s",
        async (variant, isStaff, requested, expected, reservedMicrousd) => {
            const ctx = createCtx()
            ctx.runQuery.mockImplementation(async (name: string) =>
                name === "getUserCreditStateInternal" ? { isStaff } : null
            )
            await generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: `gpt-image-2.5-${variant}`,
                quality: requested
            })
            expect(falQueueSubmitMock).toHaveBeenCalledWith(
                `openai/gpt-image-2.5/${variant}/text-to-image`,
                expect.objectContaining({ input: expect.objectContaining({ quality: expected }) })
            )
            expect(ctx.runMutation).toHaveBeenCalledWith(
                "reserveCreditForMessage",
                expect.objectContaining({ reservedMicrousd })
            )
        }
    )

    it("allows the dev credit lab to use max without staff access", async () => {
        vi.stubEnv("DEV_CREDIT_LAB_ENABLED", "1")
        const ctx = createCtx()
        await generateStandaloneImageHandler(ctx, {
            prompt: "A test image",
            modelId: "gpt-image-2.5-flare",
            quality: "max"
        })
        expect(falQueueSubmitMock).toHaveBeenCalledWith(
            "openai/gpt-image-2.5/flare/text-to-image",
            expect.objectContaining({
                input: expect.objectContaining({ quality: "max" })
            })
        )
    })

    it("ignores unsupported quality levels even for staff", async () => {
        const ctx = createCtx()
        ctx.runQuery.mockImplementation(async (name: string) =>
            name === "getUserCreditStateInternal" ? { isStaff: true } : null
        )
        await generateStandaloneImageHandler(ctx, {
            prompt: "A test image",
            modelId: "gpt-5.4-image-2",
            quality: "max"
        })
        expect(falQueueSubmitMock).toHaveBeenCalledWith(
            "openai/gpt-image-2",
            expect.objectContaining({
                input: expect.objectContaining({ quality: "medium" })
            })
        )
    })

    it("allows staff to override GPT Image 2 quality", async () => {
        const ctx = createCtx()
        ctx.runQuery.mockImplementation(async (name: string) =>
            name === "getUserCreditStateInternal" ? { isStaff: true } : null
        )

        await generateStandaloneImageHandler(ctx, {
            prompt: "A test image",
            modelId: "gpt-5.4-image-2",
            aspectRatio: "1:1",
            quality: "high"
        })

        expect(falQueueSubmitMock).toHaveBeenCalledWith(
            "openai/gpt-image-2",
            expect.objectContaining({
                input: expect.objectContaining({ quality: "high" })
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({ reservedMicrousd: 211_000 })
        )
    })

    it("ignores GPT Image 2 quality overrides from non-staff users", async () => {
        const ctx = createCtx()
        ctx.runQuery.mockImplementation(async (name: string) =>
            name === "getUserCreditStateInternal" ? { isStaff: false } : null
        )

        await generateStandaloneImageHandler(ctx, {
            prompt: "A test image",
            modelId: "gpt-5.4-image-2",
            aspectRatio: "1:1",
            quality: "high"
        })

        expect(falQueueSubmitMock).toHaveBeenCalledWith(
            "openai/gpt-image-2",
            expect.objectContaining({
                input: expect.objectContaining({ quality: "medium" })
            })
        )
    })

    it("prefers local model pricing even when fal unit-price estimates are enabled", async () => {
        vi.stubEnv("FAL_USAGE_PRICING_ESTIMATE_ENABLED", "1")
        const pricingFetchMock = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ total_cost: 0.007, currency: "USD" }), {
                status: 200,
                headers: { "Content-Type": "application/json" }
            })
        )
        vi.stubGlobal("fetch", pricingFetchMock)
        const ctx = createCtx()

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5.4-image-2",
                aspectRatio: "1:1",
                resolution: "1K"
            })
        ).resolves.toEqual(["image-generation-job-1"])

        expect(pricingFetchMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                reservedMicrousd: 53_000,
                pricingSource: "fal_manual"
            })
        )
    })

    it("uploads reference keys to fal input without reusing the app model id as fal id", async () => {
        const ctx = createCtx()

        await generateStandaloneImageHandler(ctx, {
            prompt: "Edit this",
            modelId: "gpt-5.4-image-2",
            aspectRatio: "3:4",
            resolution: "4K",
            referenceImageIds: ["references/user-1/ref.png"]
        })

        expect(falQueueSubmitMock).toHaveBeenCalledWith("openai/gpt-image-2/edit", {
            input: expect.objectContaining({
                image_size: { width: 2448, height: 3264 },
                image_urls: ["https://cdn.example.com/references%2Fuser-1%2Fref.png"]
            }),
            webhookUrl: "https://silkchat.convex.site/webhooks/fal?jobId=image-generation-job-1"
        })
        expect(falQueueSubmitMock.mock.calls[0]?.[1].input).not.toHaveProperty("image_url")
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "createImageGenerationJob",
            expect.objectContaining({
                appModelId: "gpt-5.4-image-2",
                falEndpoint: "openai/gpt-image-2/edit",
                aspectRatio: "3:4",
                resolution: "4K",
                referenceImageKeys: ["references/user-1/ref.png"]
            })
        )
    })

    it("reserves Seedream 5 Lite edits at its flat local output price", async () => {
        const ctx = createCtx()

        await generateStandaloneImageHandler(ctx, {
            prompt: "Edit this",
            modelId: "seedream-5-lite",
            aspectRatio: "1:1",
            resolution: "4K",
            referenceImageIds: ["references/user-1/ref.png"]
        })

        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({
                reservedMicrousd: 35_000,
                requiredPlan: "free"
            })
        )
    })

    it("passes small generated references to fal without creating a derivative", async () => {
        const ctx = createCtx()

        await generateStandaloneImageHandler(ctx, {
            prompt: "Edit this",
            modelId: "gpt-5.4-image-2",
            aspectRatio: "1:1",
            referenceImageIds: ["generations/user-1/small.png"]
        })

        expect(r2StoreMock).not.toHaveBeenCalled()
        expect(falQueueSubmitMock).toHaveBeenCalledWith("openai/gpt-image-2/edit", {
            input: expect.objectContaining({
                image_urls: ["https://cdn.example.com/generations%2Fuser-1%2Fsmall.png"]
            }),
            webhookUrl: "https://silkchat.convex.site/webhooks/fal?jobId=image-generation-job-1"
        })
    })

    it("uses a compressed derivative for oversized generated references", async () => {
        const ctx = createCtx()
        const png1x1 = Uint8Array.from([
            137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8,
            6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 255, 255,
            63, 0, 5, 254, 2, 254, 167, 53, 129, 132, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
        ])
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(png1x1, {
                status: 200,
                headers: { "Content-Type": "image/png" }
            })
        )
        vi.stubGlobal("fetch", fetchMock)
        r2GetMetadataMock.mockImplementation(async (_ctx: unknown, key: string) => {
            if (key === "generations/user-1/huge.png") {
                return {
                    authorId: "user-1",
                    type: "image/png",
                    size: 8 * 1024 * 1024
                }
            }
            if (key.startsWith("references/user-1/generated/")) {
                return null
            }
            return { authorId: "user-1", type: "image/png", size: 1024 }
        })

        await generateStandaloneImageHandler(ctx, {
            prompt: "Edit this",
            modelId: "gpt-5.4-image-2",
            aspectRatio: "1:1",
            referenceImageIds: ["generations/user-1/huge.png"]
        })

        expect(fetchMock).toHaveBeenCalledWith(
            "https://cdn.example.com/generations%2Fuser-1%2Fhuge.png",
            expect.objectContaining({
                headers: expect.objectContaining({
                    Accept: "image/*"
                })
            })
        )
        expect(r2StoreMock).toHaveBeenCalledWith(
            ctx,
            expect.any(Uint8Array),
            expect.objectContaining({
                authorId: "user-1",
                key: expect.stringMatching(
                    /^references\/user-1\/generated\/[a-f0-9]{32}-[a-f0-9]+\.webp$/
                ),
                type: "image/webp"
            })
        )
        const derivativeKey = r2StoreMock.mock.calls[0]?.[2].key
        expect(falQueueSubmitMock).toHaveBeenCalledWith("openai/gpt-image-2/edit", {
            input: expect.objectContaining({
                image_urls: [`https://cdn.example.com/${encodeURIComponent(derivativeKey)}`]
            }),
            webhookUrl: "https://silkchat.convex.site/webhooks/fal?jobId=image-generation-job-1"
        })
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "createImageGenerationJob",
            expect.objectContaining({
                referenceImageKeys: ["generations/user-1/huge.png"]
            })
        )
    })

    it("allows legacy OpenAI image models to receive ratio values mapped by fal descriptors", async () => {
        const ctx = createCtx()

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5-image",
                aspectRatio: "1:1"
            })
        ).resolves.toEqual(["image-generation-job-1"])

        expect(falQueueSubmitMock).toHaveBeenCalledWith("fal-ai/gpt-image-1.5", {
            input: expect.objectContaining({
                image_size: "1024x1024",
                quality: "high"
            }),
            webhookUrl: "https://silkchat.convex.site/webhooks/fal?jobId=image-generation-job-1"
        })
    })

    it("rejects references for a text-to-image-only model", async () => {
        const ctx = createCtx()

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "flux-2-flex",
                aspectRatio: "1:1",
                referenceImageIds: ["references/user-1/ref.png"]
            })
        ).rejects.toThrow("Reference images are not supported by this model.")

        expect(falQueueSubmitMock).not.toHaveBeenCalled()
    })

    it("rejects models when reference images exceed the registry limit", async () => {
        const ctx = createCtx()

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "Edit these",
                modelId: "grok-imagine-image",
                aspectRatio: "1:1",
                referenceImageIds: [
                    "references/user-1/ref-1.png",
                    "references/user-1/ref-2.png",
                    "references/user-1/ref-3.png",
                    "references/user-1/ref-4.png"
                ]
            })
        ).rejects.toThrow("This model supports up to 3 reference images.")

        expect(falQueueSubmitMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.anything()
        )
    })

    it("releases reserved credit when fal submission fails after reservation", async () => {
        const ctx = createCtx()
        falQueueSubmitMock.mockRejectedValueOnce(new Error("fal down"))

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5.4-image-2",
                aspectRatio: "1:1"
            })
        ).rejects.toThrow("fal down")

        expect(ctx.runMutation).toHaveBeenCalledWith(
            "releaseReservedCreditForMessage",
            expect.objectContaining({
                userId: "user-1",
                messageKey: expect.stringContaining("standalone-image:")
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "markImageGenerationJobFailed",
            expect.objectContaining({
                jobId: "image-generation-job-1",
                status: "refunded",
                error: "fal down"
            })
        )
    })

    it("wraps fal 422 submission failures as safety errors", async () => {
        const ctx = createCtx()
        falQueueSubmitMock.mockRejectedValueOnce(new Error("Unexpected status code: 422"))

        await expect(
            generateStandaloneImageHandler(ctx, {
                prompt: "A test image",
                modelId: "gpt-5.4-image-2",
                aspectRatio: "1:1"
            })
        ).rejects.toThrow(FAL_IMAGE_SAFETY_MESSAGE)

        expect(ctx.runMutation).toHaveBeenCalledWith(
            "releaseReservedCreditForMessage",
            expect.objectContaining({
                userId: "user-1",
                messageKey: expect.stringContaining("standalone-image:")
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "markImageGenerationJobFailed",
            expect.objectContaining({
                jobId: "image-generation-job-1",
                status: "refunded",
                error: FAL_IMAGE_SAFETY_MESSAGE
            })
        )
    })

    it("keeps the local pending job when fal accepts without returning a request id", async () => {
        const ctx = createCtx()
        const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
        falQueueSubmitMock.mockResolvedValueOnce({})

        try {
            await expect(
                generateStandaloneImageHandler(ctx, {
                    prompt: "A test image",
                    modelId: "gpt-5.4-image-2",
                    aspectRatio: "1:1"
                })
            ).resolves.toEqual(["image-generation-job-1"])
        } finally {
            consoleErrorSpy.mockRestore()
        }

        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "releaseReservedCreditForMessage",
            expect.anything()
        )
        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "markImageGenerationJobFailed",
            expect.anything()
        )
    })

    it.each([
        ["builtin", "/avatars/seraphine.webp", "https://app.example.com/avatars/seraphine.webp"],
        ["r2", "persona-avatars/user-1/aria.webp", "https://cdn.example.com/aria.webp"]
    ])(
        "passes the saved %s Persona style reference to portrait generation",
        async (kind, value, url) => {
            const ctx = createCtx()
            const defaultMutation = ctx.runMutation.getMockImplementation() as (
                name: string,
                args: unknown
            ) => Promise<unknown>
            ctx.runQuery.mockImplementation(async (name: string) =>
                name === "getThreadById"
                    ? { authorId: "user-1", personaAvatarKind: kind, personaAvatarValue: value }
                    : null
            )
            r2GetUrlMock.mockResolvedValue(url)
            ctx.runMutation.mockImplementation(async (name: string, args: unknown) => {
                if (name === "claimPreparedImageGenerationCard")
                    return {
                        ok: true,
                        result: {
                            success: true,
                            prompt: "Kael, a weathered ranger",
                            modelId: "gpt-5.4-image-2",
                            aspectRatio: "16:9",
                            variants: 1,
                            portrait: { characterId: "kael", name: "Kael" },
                            usePersonaStyleReference: true
                        }
                    }
                return defaultMutation(name, args)
            })
            await confirmPreparedChatImageGenerationHandler(ctx, {
                threadId: "thread-1",
                assistantMessageId: "a",
                toolCallId: "call",
                cardId: "card"
            })
            expect(falQueueSubmitMock).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    input: expect.objectContaining({ image_urls: [url] })
                })
            )
            expect(ctx.runMutation).toHaveBeenCalledWith(
                "createImageGenerationJob",
                expect.objectContaining({ aspectRatio: "1:1", referenceImageKeys: [value] })
            )
            if (kind === "builtin") expect(r2GetUrlMock).not.toHaveBeenCalled()
        }
    )

    it("fails chat confirmation before submitting when requested variants exceed remaining credits", async () => {
        const ctx = createCtx()
        let reservationAttempts = 0
        ctx.runQuery.mockImplementation(async (name: string) => {
            if (name === "getThreadById") {
                return { _id: "thread-1", authorId: "user-1" }
            }
            return null
        })
        ctx.runMutation.mockImplementation(async (name: string) => {
            if (name === "claimPreparedImageGenerationCard") {
                return {
                    ok: true,
                    result: {
                        success: true,
                        status: "pending_confirmation",
                        cardId: "card-1",
                        prompt: "A test image",
                        modelId: "gpt-5.4-image-2",
                        aspectRatio: "1:1",
                        resolution: "1K",
                        variants: 2,
                        referenceSources: []
                    }
                }
            }
            if (name === "reserveCreditForMessage") {
                reservationAttempts += 1
                if (reservationAttempts === 1) {
                    return { allowed: true, bypassed: false, existing: false, committed: false }
                }
                return {
                    allowed: false,
                    reason: "usage",
                    window: "five_hour",
                    bypassed: false,
                    existing: false,
                    usedUsd: 1,
                    limitUsd: 1,
                    remainingUsd: 0
                }
            }
            return null
        })

        await expect(
            confirmPreparedChatImageGenerationHandler(ctx, {
                threadId: "thread-1",
                assistantMessageId: "assistant-message-1",
                toolCallId: "tool-call-1",
                cardId: "card-1"
            })
        ).rejects.toThrow("You've hit your 5-hour limit. It resets as recent usage rolls off.")

        expect(falQueueSubmitMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.objectContaining({ reservedMicrousd: 53_000 })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "releaseReservedCreditForMessage",
            expect.objectContaining({
                userId: "user-1"
            })
        )
        expect(ctx.runMutation).toHaveBeenCalledWith(
            "patchPreparedImageGenerationToolResult",
            expect.objectContaining({
                threadId: "thread-1",
                messageId: "assistant-message-1",
                toolCallId: "tool-call-1",
                cardId: "card-1",
                update: expect.objectContaining({
                    status: "failed",
                    jobIds: [],
                    error: "You've hit your 5-hour limit. It resets as recent usage rolls off."
                })
            })
        )
    })

    it("bails out without reserving or submitting when the card is already claimed", async () => {
        const ctx = createCtx()
        ctx.runQuery.mockImplementation(async (name: string) => {
            if (name === "getThreadById") {
                return { _id: "thread-1", authorId: "user-1" }
            }
            return null
        })
        ctx.runMutation.mockImplementation(async (name: string) => {
            // A concurrent confirm already flipped the card to "submitting".
            if (name === "claimPreparedImageGenerationCard") {
                return { ok: false, reason: "not_pending" }
            }
            return null
        })

        await expect(
            confirmPreparedChatImageGenerationHandler(ctx, {
                threadId: "thread-1",
                assistantMessageId: "assistant-message-1",
                toolCallId: "tool-call-1",
                cardId: "card-1"
            })
        ).rejects.toThrow("Image generation card is no longer confirmable.")

        expect(falQueueSubmitMock).not.toHaveBeenCalled()
        expect(ctx.runMutation).not.toHaveBeenCalledWith(
            "reserveCreditForMessage",
            expect.anything()
        )
    })
})
