import { beforeEach, describe, expect, it, vi } from "vitest"

const { createOpenRouterMock } = vi.hoisted(() => ({
    createOpenRouterMock: vi.fn()
}))

vi.mock("@openrouter/ai-sdk-provider", () => ({
    createOpenRouter: createOpenRouterMock
}))

import { createOpenRouterProvider } from "../../convex/lib/provider_factory"

describe("provider_factory", () => {
    beforeEach(() => {
        createOpenRouterMock.mockReset()
        vi.unstubAllEnvs()
    })

    it("rejects a blank key instead of falling back to the app's", () => {
        vi.stubEnv("OPENROUTER_API_KEY", "app-key")
        expect(() => createOpenRouterProvider({ source: "user", apiKey: "   " })).toThrow()

        vi.stubEnv("OPENROUTER_API_KEY", "")
        expect(() => createOpenRouterProvider({ source: "internal" })).toThrow()
    })

    it("never swaps a user's key for the app's, whatever the user typed", () => {
        vi.stubEnv("OPENROUTER_API_KEY", "app-key")

        createOpenRouterProvider({ source: "user", apiKey: "internal" })

        expect(createOpenRouterMock).toHaveBeenCalledWith(
            expect.objectContaining({ apiKey: "internal" })
        )
    })

    it("adds OpenRouter attribution headers and app metadata", () => {
        vi.stubEnv("VITE_BETTER_AUTH_URL", "https://silkchat.dev")
        createOpenRouterMock.mockReturnValueOnce({ provider: "openrouter" })

        const provider = createOpenRouterProvider({
            source: "user",
            apiKey: "openrouter-key"
        })

        expect(createOpenRouterMock).toHaveBeenCalledWith({
            apiKey: "openrouter-key",
            compatibility: "strict",
            appName: "SilkChat",
            appUrl: "https://silkchat.dev",
            headers: {
                "X-OpenRouter-Categories": "general-chat"
            }
        })
        expect(provider).toEqual({ provider: "openrouter" })
    })
})
