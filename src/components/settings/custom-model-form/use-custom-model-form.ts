import { api } from "@/convex/_generated/api"
import { DEFAULT_OLLAMA_CONTEXT_LENGTH, type OllamaModelEntry } from "@/convex/lib/ollama"
import type { OpenRouterCatalogEntry } from "@/convex/lib/openrouter_catalog"
import type { ModelAbility } from "@/convex/schema/settings"
import type { CustomModelFormData, useAvailableModels } from "@/lib/models-providers-shared"
import { useAction, useQuery } from "convex/react"
import { ConvexError } from "convex/values"
import { useEffect, useRef, useState } from "react"

export type CurrentProviders = ReturnType<typeof useAvailableModels>["currentProviders"]

// Defaults for new custom models; OpenRouter picks replace them with catalog values.
const DEFAULT_CONTEXT_LENGTH = 128_000
const DEFAULT_MAX_TOKENS = 8192

export const EMPTY_CUSTOM_MODEL: CustomModelFormData = {
    name: "",
    modelId: "",
    providerId: "",
    contextLength: DEFAULT_CONTEXT_LENGTH,
    maxTokens: DEFAULT_MAX_TOKENS,
    abilities: [],
    enabled: true
}

// OpenRouter names read "Vendor: Model"; the vendor is already in the model ID.
const cleanCatalogName = (name: string) => name.replace(/^[^:]+:\s*/, "")

const toPositiveInt = (value: string, fallback: number) => {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

// The models on the user's Ollama server, loaded once per form. Picker entries need a
// display name, which for Ollama is the model's tag.
function useOllamaModels(enabled: boolean) {
    const listOllamaModels = useAction(api.model_provider_metadata.listOllamaModels)
    const [entries, setEntries] = useState<(OllamaModelEntry & { name: string })[]>()
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!enabled) return
        let cancelled = false
        setError(null)
        listOllamaModels({})
            .then((models) => {
                if (!cancelled) setEntries(models.map((model) => ({ ...model, name: model.id })))
            })
            .catch((caught: unknown) => {
                if (cancelled) return
                setError(
                    caught instanceof ConvexError && typeof caught.data === "string"
                        ? caught.data
                        : "Couldn't load models from your Ollama server"
                )
            })
        return () => {
            cancelled = true
        }
    }, [enabled, listOllamaModels])

    return { entries, error }
}

export type CustomModelFormState = ReturnType<typeof useCustomModelForm>

export function useCustomModelForm({
    initial,
    providerOptions,
    currentProviders,
    onSave
}: {
    initial: CustomModelFormData
    providerOptions: string[]
    currentProviders: CurrentProviders
    onSave: (data: CustomModelFormData) => Promise<void>
}) {
    const [form, setForm] = useState(() => ({
        ...initial,
        // A new model with only one provider to choose from starts on it.
        providerId: initial.providerId || (providerOptions.length === 1 ? providerOptions[0] : "")
    }))
    // Kept as text so the fields can be cleared while typing.
    const [contextLength, setContextLength] = useState(String(initial.contextLength))
    const [maxTokens, setMaxTokens] = useState(String(initial.maxTokens))
    const [isSaving, setIsSaving] = useState(false)
    // The last name filled from the catalog, so picking again replaces it but not a
    // name the user typed.
    const prefilledNameRef = useRef("")
    const prefilledDescriptionRef = useRef("")

    const isOpenRouter = form.providerId === "openrouter"
    const isOllamaProvider = (providerId: string) =>
        currentProviders.custom[providerId]?.apiMode === "ollama"
    const isOllama = isOllamaProvider(form.providerId)
    const openRouterCatalog = useQuery(
        api.model_provider_metadata.listOpenRouterCatalog,
        isOpenRouter ? {} : "skip"
    )
    const ollamaModels = useOllamaModels(isOllama)
    const ollamaError = isOllama ? ollamaModels.error : null
    const isLoadingOllamaModels = isOllama && !ollamaModels.entries && !ollamaError
    // Levels the server reports are fixed. A model typed in by hand, or a server that couldn't be
    // reached, leaves them editable. Until the server answers they count as fixed, so editing a
    // saved model doesn't offer every level and then take them away.
    const serverReasoningEfforts = isOllama
        ? ollamaModels.entries?.find((entry) => entry.id === form.modelId)?.reasoningEfforts
        : undefined
    const hasFixedReasoningLevels = isLoadingOllamaModels || Boolean(serverReasoningEfforts)
    const reasoningEfforts = serverReasoningEfforts ?? form.reasoningEfforts
    const defaultReasoningEffort = reasoningEfforts?.find(
        (level) => level === form.defaultReasoningEffort
    )

    const update = (patch: Partial<CustomModelFormData>) =>
        setForm((prev) => ({ ...prev, ...patch }))

    // OpenRouter and Ollama have their own model IDs, so an ID doesn't carry over to or from them.
    const setProvider = (providerId: string) =>
        update({
            providerId,
            ...((isOpenRouter ||
                isOllama ||
                providerId === "openrouter" ||
                isOllamaProvider(providerId)) && { modelId: "" })
        })

    const applyOpenRouterEntry = (entry: OpenRouterCatalogEntry) => {
        const name = cleanCatalogName(entry.name)
        const previousPrefilledName = prefilledNameRef.current
        const previousPrefilledDescription = prefilledDescriptionRef.current
        setForm((prev) => ({
            ...prev,
            modelId: entry.id,
            name: !prev.name.trim() || prev.name === previousPrefilledName ? name : prev.name,
            description:
                !prev.description?.trim() || prev.description === previousPrefilledDescription
                    ? (entry.description ?? "")
                    : prev.description,
            abilities: [
                ...(entry.supportsImages ? (["vision"] as const) : []),
                ...(entry.supportsReasoning ? (["reasoning"] as const) : []),
                ...(entry.supportsTools ? (["function_calling"] as const) : []),
                ...(entry.supportsFiles ? (["native_pdf"] as const) : [])
            ],
            reasoningEfforts: entry.reasoningEfforts,
            defaultReasoningEffort: entry.defaultReasoningEffort
        }))
        prefilledNameRef.current = name
        prefilledDescriptionRef.current = entry.description ?? ""
        const context = entry.contextLength ?? DEFAULT_CONTEXT_LENGTH
        setContextLength(String(context))
        setMaxTokens(String(entry.maxCompletionTokens ?? Math.min(DEFAULT_MAX_TOKENS, context)))
    }

    // Ollama models are filled in from what the server reports about them.
    const applyOllamaEntry = (entry: OllamaModelEntry) => {
        const previousPrefilledName = prefilledNameRef.current
        setForm((prev) => ({
            ...prev,
            modelId: entry.id,
            name: !prev.name.trim() || prev.name === previousPrefilledName ? entry.id : prev.name,
            abilities: entry.abilities,
            reasoningEfforts: entry.reasoningEfforts,
            defaultReasoningEffort: entry.defaultReasoningEffort
        }))
        prefilledNameRef.current = entry.id
        const context = Math.min(
            entry.maxContextLength ?? DEFAULT_OLLAMA_CONTEXT_LENGTH,
            DEFAULT_OLLAMA_CONTEXT_LENGTH
        )
        setContextLength(String(context))
        setMaxTokens(String(Math.min(DEFAULT_MAX_TOKENS, context)))
    }

    // What the model field picks from, or null when the model name is typed in.
    const catalog = isOpenRouter
        ? {
              entries: openRouterCatalog,
              placeholder: "Search OpenRouter models",
              select: (id: string) => {
                  const entry = openRouterCatalog?.find((item) => item.id === id)
                  if (entry) applyOpenRouterEntry(entry)
              }
          }
        : isOllama && !ollamaError
          ? {
                entries: ollamaModels.entries,
                placeholder: "Choose a model on your server",
                select: (id: string) => {
                    const entry = ollamaModels.entries?.find((item) => item.id === id)
                    if (entry) applyOllamaEntry(entry)
                }
            }
          : null

    const toggleAbility = (ability: ModelAbility) =>
        setForm((prev) => ({
            ...prev,
            abilities: prev.abilities.includes(ability)
                ? prev.abilities.filter((item) => item !== ability)
                : [...prev.abilities, ability]
        }))

    // Levels only reach OpenRouter and Ollama requests; drop them for other providers.
    const showsReasoningLevels = (isOpenRouter || isOllama) && form.abilities.includes("reasoning")

    const save = async () => {
        setIsSaving(true)
        try {
            await onSave({
                ...form,
                reasoningEfforts: showsReasoningLevels ? reasoningEfforts : undefined,
                defaultReasoningEffort: showsReasoningLevels ? defaultReasoningEffort : undefined,
                name: form.name.trim(),
                modelId: form.modelId.trim(),
                description: form.description?.trim() || undefined,
                contextLength: toPositiveInt(contextLength, DEFAULT_CONTEXT_LENGTH),
                maxTokens: toPositiveInt(maxTokens, DEFAULT_MAX_TOKENS)
            })
        } catch {
            // The parent reports the error; keep the form open.
        } finally {
            setIsSaving(false)
        }
    }

    return {
        form,
        update,
        setProvider,
        toggleAbility,
        reasoningEfforts,
        defaultReasoningEffort,
        contextLength,
        setContextLength,
        maxTokens,
        setMaxTokens,
        catalog,
        ollamaError,
        // Whether the model is picked or typed in depends on the server answering.
        isLoadingOllamaModels,
        // An edited model keeps its provider as an option even if it's now off or removed.
        providerOptions:
            form.providerId && !providerOptions.includes(form.providerId)
                ? [...providerOptions, form.providerId]
                : providerOptions,
        showsOpenRouterHint: !providerOptions.includes("openrouter"),
        showsReasoningLevels,
        hasFixedReasoningLevels,
        // OpenRouter's catalog fills in the rest, so the rest waits until a model is picked. Ollama
        // shows it from the start: if its server can't be reached the model is typed in instead,
        // and waiting would swap the whole form when the request fails.
        showsDetails: Boolean(form.providerId) && (!isOpenRouter || Boolean(form.modelId)),
        canSave: Boolean(form.name.trim() && form.modelId.trim() && form.providerId),
        isSaving,
        save
    }
}
