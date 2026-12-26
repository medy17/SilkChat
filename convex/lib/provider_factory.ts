"use node"

import { type OpenRouterProvider, createOpenRouter } from "@openrouter/ai-sdk-provider"

import { getOpenRouterAttribution } from "./openrouter_attribution"

/** Tagged rather than a magic string, so no saved user key can ever select the app's key. */
export type ProviderCredentials = { source: "internal" } | { source: "user"; apiKey: string }

export const createOpenRouterProvider = (credentials: ProviderCredentials): OpenRouterProvider => {
    const apiKey = (
        credentials.source === "internal" ? process.env.OPENROUTER_API_KEY : credentials.apiKey
    )?.trim()
    if (!apiKey) throw new Error("OpenRouter API key is required")

    return createOpenRouter({
        apiKey,
        compatibility: "strict",
        ...getOpenRouterAttribution()
    })
}
