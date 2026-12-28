import { beforeEach, describe, expect, it, vi } from "vitest"

const { getUserIdentityMock, createProviderMock, createOpenAIMock } = vi.hoisted(() => ({
    getUserIdentityMock: vi.fn(),
    createProviderMock: vi.fn(),
    createOpenAIMock: vi.fn()
}))

vi.mock("../../convex/lib/identity", () => ({
    getUserIdentity: getUserIdentityMock
}))

vi.mock("../../convex/lib/provider_factory", () => ({
    createOpenRouterProvider: createProviderMock
}))

vi.mock("@ai-sdk/openai", () => ({
    createOpenAI: createOpenAIMock
}))

vi.mock("../../convex/_generated/api", () => ({
    internal: {
        settings: {
            getUserRegistryInternal: "getUserRegistryInternal"
        }
    }
}))

import { ChatError } from "@/lib/errors"
import { getModel } from "../../convex/chat_http/get_model"

type GetModelCtx = Parameters<typeof getModel>[0]

const createCtx = (registry: Record<string, unknown>) =>
    ({
        auth: {},
        runQuery: vi.fn().mockResolvedValue(registry)
    }) as unknown as GetModelCtx

describe("getModel", () => {
    beforeEach(() => {
        getUserIdentityMock.mockReset().mockResolvedValue({ id: "user-1" })
        createProviderMock.mockReset()
        createOpenAIMock.mockReset()
        Reflect.deleteProperty(process.env, "OPENROUTER_API_KEY")
    })

    it.each([undefined, false, true])(
        "preserves the model's useStrictCharts=%s setting",
        async (useStrictCharts) => {
            process.env.OPENROUTER_API_KEY = "test"
            createProviderMock.mockReturnValue({ chat: vi.fn().mockReturnValue({}) })
            const result = await getModel(
                createCtx({
                    providers: {},
                    models: {
                        "shared-text": {
                            id: "shared-text",
                            abilities: ["function_calling"],
                            adapters: ["openrouter:or-shared"],
                            useStrictCharts
                        }
                    }
                }),
                "shared-text",
                { internalOnly: true }
            )
            expect(result).toMatchObject({ modelId: "shared-text", useStrictCharts })
        }
    )

    it("has OpenRouter fetch images itself, whatever their extension", async () => {
        process.env.OPENROUTER_API_KEY = "test"
        createProviderMock.mockReturnValue({
            chat: () => ({ supportedUrls: { "image/*": [/\.png$/], "application/*": [/^https:/] } })
        })
        const result = await getModel(
            createCtx({
                providers: {},
                models: {
                    "shared-text": {
                        id: "shared-text",
                        abilities: ["vision"],
                        adapters: ["openrouter:or-shared"]
                    }
                }
            }),
            "shared-text",
            { internalOnly: true }
        )
        if (result instanceof ChatError) throw result
        const urls = await (result.model as { supportedUrls: Record<string, RegExp[]> })
            .supportedUrls

        expect(urls["image/*"].some((url) => url.test("https://assets.test/photo.avif"))).toBe(true)
        expect(urls["application/*"]).toHaveLength(1)
    })

    it("rejects unavailable routing modes before creating a provider", async () => {
        const result = await getModel(
            createCtx({
                settings: { modelRouting: "zdr" },
                providers: {},
                models: {
                    "shared-text": {
                        id: "shared-text",
                        abilities: [],
                        adapters: ["openrouter:or-shared"],
                        routing: { zdr: { available: false, fetchedAt: 1 } }
                    }
                }
            }),
            "shared-text"
        )
        expect(result).toMatchObject({ cause: "No ZDR providers available." })
        expect(createProviderMock).not.toHaveBeenCalled()
    })

    it.each(["zdr", "floor"] as const)(
        "applies %s without carrying curated provider restrictions",
        async (mode) => {
            process.env.OPENROUTER_API_KEY = "test"
            const chat = vi.fn().mockReturnValue({})
            createProviderMock.mockReturnValue({ chat })
            const result = await getModel(
                createCtx({
                    settings: { modelRouting: mode },
                    providers: {},
                    models: {
                        "shared-text": {
                            id: "shared-text",
                            abilities: [],
                            adapters: ["openrouter:or-shared"],
                            preferredOpenRouterProviders: ["curated"]
                        }
                    }
                }),
                "shared-text",
                { internalOnly: true }
            )
            expect(chat.mock.calls[0][0]).toBe(mode === "floor" ? "or-shared:floor" : "or-shared")
            expect(chat.mock.calls[0][1].provider).toEqual({
                require_parameters: true,
                ...(mode === "zdr" ? { zdr: true } : {})
            })
            expect(result).toMatchObject({ modelId: "shared-text" })
        }
    )

    it("returns unauthorized when the user identity cannot be resolved", async () => {
        getUserIdentityMock.mockResolvedValueOnce({ error: "Unauthorized" })

        await expect(
            getModel(createCtx({ models: {}, providers: {} }), "shared-text")
        ).rejects.toMatchObject({
            type: "unauthorized"
        })
    })

    it("resolves for a given user without auth, as scheduled generation does", async () => {
        process.env.OPENROUTER_API_KEY = "test"
        getUserIdentityMock.mockResolvedValue({ error: "Unauthorized" })
        createProviderMock.mockReturnValue({ chat: vi.fn().mockReturnValue({}) })
        const ctx = createCtx({
            providers: {},
            models: {
                "shared-text": {
                    id: "shared-text",
                    abilities: [],
                    adapters: ["openrouter:or-shared"]
                }
            }
        })

        const result = await getModel(ctx, "shared-text", { userId: "user-2" })

        expect(result).not.toBeInstanceOf(ChatError)
        expect(getUserIdentityMock).not.toHaveBeenCalled()
        expect(ctx.runQuery).toHaveBeenCalledWith("getUserRegistryInternal", { userId: "user-2" })
    })

    describe.each([
        ["an OpenRouter-only model", ["openrouter:vendor/model"]],
        ["a model with a hosted adapter", ["i3-openai:model", "openrouter:vendor/model"]]
    ])("whose key serves %s", (_name, adapters) => {
        const resolveKey = async (
            usageMode: "fallback" | "priority" | undefined,
            options?: Parameters<typeof getModel>[2],
            hasAppKey = true
        ) => {
            if (hasAppKey) process.env.OPENROUTER_API_KEY = "internal-key"
            const chat = vi.fn().mockReturnValue({})
            createProviderMock.mockReturnValue({ chat })
            const result = await getModel(
                createCtx({
                    providers: usageMode ? { openrouter: { key: "user-key", usageMode } } : {},
                    models: { m: { id: "m", abilities: [], adapters: [...adapters] } }
                }),
                "m",
                options
            )
            if (result instanceof ChatError) return "error"
            expect(chat.mock.calls[0][0]).toBe("vendor/model")
            // The label the footer shows has to match the key that was used.
            const credentials = createProviderMock.mock.calls[0][0]
            return [credentials.apiKey ?? credentials.source, result.providerSource]
        }

        it.each([
            [undefined, ["internal", "internal"]],
            ["fallback", ["internal", "internal"]],
            ["priority", ["user-key", "openrouter"]]
        ] as const)("chat replies with BYOK %s", async (usageMode, expected) => {
            expect(await resolveKey(usageMode)).toEqual(expected)
        })

        it("switches to the user's key once hosted is ruled out", async () => {
            const options = { openRouterByokOnly: true }
            expect(await resolveKey("fallback", options)).toEqual(["user-key", "openrouter"])
            createProviderMock.mockReset()
            expect(await resolveKey(undefined, options)).toBe("error")
        })

        it("uses the user's key in Fallback when the deployment has none", async () => {
            expect(await resolveKey("fallback", undefined, false)).toEqual([
                "user-key",
                "openrouter"
            ])
            expect(await resolveKey("fallback", { internalOnly: true }, false)).toBe("error")
        })

        it("treats a blank saved key as no key", async () => {
            const result = await getModel(
                createCtx({
                    providers: { openrouter: { key: "  ", usageMode: "priority" } },
                    models: { m: { id: "m", abilities: [], adapters: [...adapters] } }
                }),
                "m"
            )
            expect(result).toBeInstanceOf(ChatError)
            expect(createProviderMock).not.toHaveBeenCalled()
        })

        it("keeps app features on the app's key in Priority", async () => {
            expect(await resolveKey("priority", { internalOnly: true })).toEqual([
                "internal",
                "internal"
            ])
        })
    })

    it("uses custom OpenAI-compatible providers for custom models", async () => {
        const customModel = { provider: "custom-openai-compatible" }
        const chatMock = vi.fn().mockReturnValue(customModel)
        const responsesMock = vi.fn()
        createOpenAIMock.mockReturnValueOnce({
            chat: chatMock,
            responses: responsesMock
        })

        const result = await getModel(
            createCtx({
                providers: {
                    customProvider: {
                        key: "custom-key",
                        endpoint: "https://custom.example/v1",
                        name: "Custom Provider",
                        apiMode: "chat"
                    }
                },
                models: {
                    "custom-model": {
                        id: "my-model-id",
                        name: "My Custom Model",
                        mode: "text",
                        abilities: ["reasoning"],
                        customProviderId: "customProvider",
                        adapters: ["customProvider:my-model-id"]
                    }
                }
            }),
            "custom-model"
        )

        expect(createOpenAIMock).toHaveBeenCalledWith({
            baseURL: "https://custom.example/v1",
            apiKey: "custom-key",
            name: "Custom Provider"
        })
        expect(chatMock).toHaveBeenCalledWith("my-model-id")
        expect(responsesMock).not.toHaveBeenCalled()
        expect(result).toMatchObject({
            modelId: "my-model-id",
            modelName: "My Custom Model",
            providerSource: "custom",
            runtimeProvider: "custom",
            model: {
                provider: "custom-openai-compatible",
                modelType: "text"
            }
        })
    })

    it("uses the Responses API for custom providers configured that way", async () => {
        const customModel = { provider: "custom-openai-compatible-responses" }
        const chatMock = vi.fn()
        const responsesMock = vi.fn().mockReturnValue(customModel)
        createOpenAIMock.mockReturnValueOnce({
            chat: chatMock,
            responses: responsesMock
        })

        const result = await getModel(
            createCtx({
                providers: {
                    customProvider: {
                        key: "custom-key",
                        endpoint: "https://custom.example/v1",
                        name: "Custom Provider",
                        apiMode: "responses"
                    }
                },
                models: {
                    "custom-model": {
                        id: "my-model-id",
                        name: "My Custom Model",
                        mode: "text",
                        abilities: ["reasoning"],
                        customProviderId: "customProvider",
                        adapters: ["customProvider:my-model-id"]
                    }
                }
            }),
            "custom-model"
        )

        expect(chatMock).not.toHaveBeenCalled()
        expect(responsesMock).toHaveBeenCalledWith("my-model-id")
        expect(result).toMatchObject({
            providerSource: "custom",
            runtimeProvider: "custom",
            model: {
                provider: "custom-openai-compatible-responses",
                modelType: "text"
            }
        })
    })

    it("uses OpenRouter BYOK for custom OpenRouter models", async () => {
        const openRouterModel = { provider: "custom-openrouter" }
        createProviderMock.mockReturnValueOnce({
            chat: vi.fn().mockReturnValue(openRouterModel)
        })

        const result = await getModel(
            createCtx({
                providers: {
                    openrouter: {
                        key: "user-openrouter-key",
                        usageMode: "fallback"
                    }
                },
                models: {
                    "custom-openrouter-model": {
                        id: "vendor/custom-model",
                        name: "Custom OpenRouter Model",
                        mode: "text",
                        abilities: ["reasoning"],
                        customProviderId: "openrouter",
                        adapters: ["openrouter:vendor/custom-model"]
                    }
                }
            }),
            "custom-openrouter-model"
        )

        expect(createProviderMock).toHaveBeenCalledWith({
            source: "user",
            apiKey: "user-openrouter-key"
        })
        expect(result).toMatchObject({
            modelId: "vendor/custom-model",
            providerSource: "openrouter",
            runtimeProvider: "openrouter",
            model: {
                provider: "custom-openrouter",
                modelType: "text"
            }
        })
    })

    it("does not run custom OpenRouter models with the internal OpenRouter key", async () => {
        process.env.OPENROUTER_API_KEY = "internal-openrouter-key"

        const result = await getModel(
            createCtx({
                providers: {},
                models: {
                    "custom-openrouter-model": {
                        id: "vendor/custom-model",
                        name: "Custom OpenRouter Model",
                        mode: "text",
                        abilities: ["reasoning"],
                        customProviderId: "openrouter",
                        adapters: ["openrouter:vendor/custom-model"]
                    }
                }
            }),
            "custom-openrouter-model"
        )

        expect(createProviderMock).not.toHaveBeenCalled()
        expect(result).toBeInstanceOf(ChatError)
        expect((result as ChatError).type).toBe("bad_model")
    })

    it("never treats a custom provider as hosted, whatever its ID", async () => {
        process.env.OPENROUTER_API_KEY = "internal-key"
        createOpenAIMock.mockReturnValueOnce({ chat: vi.fn().mockReturnValue({}) })

        const result = await getModel(
            createCtx({
                providers: {
                    "i3-openai": { key: "custom-key", endpoint: "https://custom.example/v1" }
                },
                models: {
                    m: {
                        id: "gpt-6-sol",
                        abilities: [],
                        customProviderId: "i3-openai",
                        adapters: ["i3-openai:gpt-6-sol"]
                    }
                }
            }),
            "m"
        )

        expect(createProviderMock).not.toHaveBeenCalled()
        expect(result).toMatchObject({ providerSource: "custom" })
    })

    it("returns a bad_model error when internalOnly has no hosted adapter", async () => {
        const result = await getModel(
            createCtx({
                providers: {},
                models: {
                    "custom-model": {
                        id: "my-model-id",
                        name: "My Custom Model",
                        mode: "text",
                        abilities: ["reasoning"],
                        customProviderId: "customProvider",
                        adapters: ["customProvider:my-model-id"]
                    }
                }
            }),
            "custom-model",
            {
                internalOnly: true
            }
        )

        expect(result).toBeInstanceOf(ChatError)
        expect((result as ChatError).type).toBe("bad_model")
        expect((result as ChatError).cause).toBe("No internal adapters found for model")
    })
})
