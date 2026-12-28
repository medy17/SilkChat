import { api } from "@/convex/_generated/api"
import { COMFY_ID_PREFIX, isAboveComfyLimit } from "@/convex/lib/comfyui"
import type {
    ComfyControl,
    ComfySection,
    ComfyValue,
    ComfyWorkflow
} from "@/convex/lib/comfyui_proxy"
import type { ImageResolution, SharedModel } from "@/convex/lib/models"
import type { ComfyUIModel } from "@/convex/schema/settings"
import { useCurrentUserSettings } from "@/hooks/use-current-user-settings"
import { useSession } from "@/hooks/auth-hooks"
import { SELECTABLE_IMAGE_ASPECT_RATIOS } from "@/lib/image-aspect-ratios"
import { IMAGE_RESOLUTION_OPTIONS } from "@/lib/image-generation-defaults"
import { useAction } from "convex/react"
import { ConvexError, type Infer } from "convex/values"
import { useCallback, useEffect, useMemo, useState } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"

// The server and its models are part of the user's settings. What a model is set to, and the
// last thing its workflow said it can be set to, stay in this browser.

export const isComfyModelId = (modelId: string) => modelId.startsWith(COMFY_ID_PREFIX)

export const createComfyModelId = () => `${COMFY_ID_PREFIX}${crypto.randomUUID()}`

/** What to call an image's model once it's no longer in any list. ComfyUI images keep its name. */
export const getUnlistedModelName = (modelId: string) =>
    isComfyModelId(modelId) ? modelId.slice(COMFY_ID_PREFIX.length) : modelId

export type ComfyModel = Infer<typeof ComfyUIModel>
export type ComfyModelFormData = Omit<ComfyModel, "id">

export type ComfyModelSettings = {
    // Null picks a new seed for every image. A string because ComfyUI seeds outgrow a number.
    seed: string | null
    // What was changed here. The workflow has the rest.
    values: Record<string, ComfyValue>
}

const DEFAULT_SETTINGS: ComfyModelSettings = { seed: null, values: {} }

type ComfyUIStore = {
    settings: Record<string, ComfyModelSettings>
    // By file name, so a model's page opens before the server has answered.
    workflows: Record<string, ComfyWorkflow>
    storeWorkflow: (workflow: ComfyWorkflow) => void
    setSeed: (id: string, seed: string | null) => void
    setValue: (id: string, controlId: string, value: ComfyValue) => void
    resetSettings: (id: string) => void
}

const omit = <T>(record: Record<string, T>, key: string) => {
    const { [key]: _omitted, ...rest } = record
    return rest
}

export const useComfyUIStore = create<ComfyUIStore>()(
    persist(
        (set) => {
            const patchSettings = (
                id: string,
                patch: (settings: ComfyModelSettings) => Partial<ComfyModelSettings>
            ) =>
                set((state) => {
                    const settings = state.settings[id] ?? DEFAULT_SETTINGS
                    return {
                        settings: { ...state.settings, [id]: { ...settings, ...patch(settings) } }
                    }
                })

            return {
                settings: {},
                workflows: {},
                storeWorkflow: (workflow) =>
                    set((state) => ({
                        workflows: { ...state.workflows, [workflow.id]: workflow }
                    })),
                setSeed: (id, seed) => patchSettings(id, () => ({ seed })),
                setValue: (id, controlId, value) =>
                    patchSettings(id, ({ values }) => ({
                        values: { ...values, [controlId]: value }
                    })),
                resetSettings: (id) => set((state) => ({ settings: omit(state.settings, id) }))
            }
        },
        { name: "comfyui-store" }
    )
)

export const useComfyModelSettings = (modelId: string) =>
    useComfyUIStore((state) => state.settings[modelId]) ?? DEFAULT_SETTINGS

/** The server's own explanation when there is one. */
export const getComfyErrorMessage = (error: unknown, fallback: string) =>
    error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback

/** What a workflow can be set to: what's known from last time, then what the server says now. */
export const useComfyWorkflow = (workflowId: string) => {
    const getWorkflow = useAction(api.comfyui.getWorkflow)
    const workflow = useComfyUIStore((state) => state.workflows[workflowId])
    const [error, setError] = useState<string | null>(null)

    const load = useCallback(async () => {
        setError(null)
        try {
            useComfyUIStore.getState().storeWorkflow(await getWorkflow({ workflowId }))
        } catch (caught) {
            setError(getComfyErrorMessage(caught, "Couldn't load this workflow"))
        }
    }, [getWorkflow, workflowId])
    useEffect(() => void load(), [load])

    return { workflow, error, retry: load }
}

const NO_MODELS: ComfyModel[] = []

/** The ComfyUI models the image sidebar can offer, by ID. */
export const useActiveComfyModels = () => {
    const session = useSession()
    const settings = useCurrentUserSettings(session.user?.id, session.isPending)
    const models =
        !("error" in settings) && settings.comfyUI?.enabled
            ? (settings.comfyUIModels ?? NO_MODELS)
            : NO_MODELS

    return useMemo(
        () => new Map(models.filter((model) => model.enabled).map((model) => [model.id, model])),
        [models]
    )
}

export const toSharedComfyModel = ({ id, name, maxReferenceImages }: ComfyModel): SharedModel => ({
    id,
    name,
    mode: "image",
    adapters: [],
    abilities: [],
    supportedImageSizes: [...SELECTABLE_IMAGE_ASPECT_RATIOS],
    maxPerMessage: 4,
    ...(maxReferenceImages > 0 && { supportsReferenceImages: true, maxReferenceImages })
})

export const createComfySeed = () => {
    const [high, low] = crypto.getRandomValues(new Uint32Array(2))
    return ((BigInt(high) << 32n) | BigInt(low)).toString()
}

const MAX_COMFY_SEED = 2n ** 64n - 1n

/** A fixed seed counts up from one variant to the next, so they don't all come out the same. */
const getVariantSeed = (seed: string | null, variant: number) =>
    seed ? ((BigInt(seed) + BigInt(variant)) % (MAX_COMFY_SEED + 1n)).toString() : createComfySeed()

/** Digits only, capped at the largest seed ComfyUI takes. */
export const parseComfySeed = (text: string) => {
    const digits = text.replace(/\D/g, "")
    if (!digits) return ""
    const seed = BigInt(digits)
    return (seed > MAX_COMFY_SEED ? MAX_COMFY_SEED : seed).toString()
}

const UPPERCASE_WORDS = new Set(
    "ab bf16 cfg ddim ddpm deis dpm er fp4 fp8 fp16 gpu int4 int8 ipndm kl lcm lms lora pc pp sa sde sgm vae xl".split(
        " "
    )
)

/** "krea2_turbo_fp8_scaled.safetensors" as "Krea2 Turbo FP8 Scaled". */
export const formatComfyName = (name: string) =>
    name
        .replace(/\.(safetensors|sft|gguf|ckpt|pth?|bin)$/i, "")
        .replace(/dpmpp/g, "DPM++")
        .replace(/heunpp/g, "heun++")
        .replace(/qwen(\d*)vl/gi, "Qwen$1VL")
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map((word) =>
            UPPERCASE_WORDS.has(word.toLowerCase()) || /^\d+[a-z]$/.test(word)
                ? word.toUpperCase()
                : word.charAt(0).toUpperCase() + word.slice(1)
        )
        .join(" ")

/** A display name to start from, which the user can type over. */
export const suggestComfyModelName = (workflowId: string) =>
    workflowId
        .replace(/^.*\//, "")
        .replace(/\.json$/i, "")
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()

export const getComfyValue = (control: ComfyControl, values: Record<string, ComfyValue>) =>
    values[control.id] ?? control.default

const getWorkflowControls = (workflow: ComfyWorkflow) => [
    ...workflow.controls,
    ...workflow.sections.flatMap((section) => section.controls)
]

export const getVisibleComfyControls = (
    workflow: ComfyWorkflow,
    controls: readonly ComfyControl[],
    values: Record<string, ComfyValue>
) =>
    controls.filter((control) => {
        if (!control.dependsOn) return true
        const parent = getWorkflowControls(workflow).find(({ id }) => id === control.dependsOn)
        return parent ? getComfyValue(parent, values) === true : true
    })

export const getComfySectionSummary = (
    workflow: ComfyWorkflow,
    section: ComfySection,
    values: Record<string, ComfyValue>
) => {
    if (section.summary.length === 0) return null
    const shown = getVisibleComfyControls(workflow, section.controls, values)
        .filter((control) => section.summary.includes(control.id))
        .map((control) => {
            const value = getComfyValue(control, values)
            return typeof value === "string" ? formatComfyName(value) : String(value)
        })
    return shown.length > 0 ? shown.join(" · ") : "Off"
}

export const isComfySettingsChanged = (workflow: ComfyWorkflow, settings: ComfyModelSettings) =>
    settings.seed !== null ||
    getWorkflowControls(workflow).some(
        (control) => getComfyValue(control, settings.values) !== control.default
    )

/** Everything one variant needs besides the prompt and the shape. */
export const getComfyRunSettings = (model: ComfyModel, resolution: string, variant: number) => {
    const { settings, workflows } = useComfyUIStore.getState()
    const { seed, values } = settings[model.id] ?? DEFAULT_SETTINGS
    const workflow = workflows[model.workflowId]
    const defaults = new Map(
        workflow && getWorkflowControls(workflow).map((control) => [control.id, control.default])
    )
    return {
        modelId: model.id,
        resolution: resolution as ImageResolution,
        seed: getVariantSeed(seed, variant),
        // Only what was changed here, so edits to the workflow in ComfyUI carry over.
        values: Object.fromEntries(
            Object.entries(values).filter(([id, value]) => defaults.get(id) !== value)
        )
    }
}

/** The highest limit among the models, so a run with only local models offers no more than that. */
export const getComfyResolutions = (models: readonly ComfyModel[]) =>
    IMAGE_RESOLUTION_OPTIONS.filter((resolution) =>
        models.some((model) => !isAboveComfyLimit(resolution, model.maxResolution))
    )
