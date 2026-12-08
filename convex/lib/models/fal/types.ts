import type { ImageQuality, ImageReasoningEffort } from "../types"
import type { FalImageSizing, ResolvedImageSize } from "./sizing"

export type FalSafetyMode = {
    enableSafetyChecker?: boolean
    /** Higher is looser. Use the endpoint's loosest level: 6 on Google models, 5 on FLUX 2 Flex. */
    safetyTolerance?: "5" | "6"
}

export const SETTLES_AFTER_SAFETY_REJECTION = {
    settlesAfterSafetyRejection: true
} as const

export type FalImageDescriptor = {
    appModelId: string
    endpoint: string
    editEndpoint?: string
    supportsReferences?: boolean
    /** How the endpoint takes its output size. Read only by `resolveImageSize`. */
    sizing: FalImageSizing
    usesQuality?: boolean
    /** Endpoint takes `background`; we always send it so the model never picks for itself. */
    usesBackground?: boolean
    defaultQuality?: string
    /** Endpoint takes `reasoning_effort`; sent on every request so the level is never implicit. */
    defaultReasoningEffort?: ImageReasoningEffort
    usesMaxImages?: boolean
    omitOutputFormat?: boolean
    safety: FalSafetyMode
    settlesAfterSafetyRejection?: boolean
}

export type FalReferenceImage = {
    key: string
    url: string
}

export type FalImageRequest = {
    prompt: string
    /** From `resolveImageSize`, so it is already legal for the endpoint. */
    size: ResolvedImageSize
    referenceImages: FalReferenceImage[]
    maxAssets?: number
    quality?: Exclude<ImageQuality, "auto">
    reasoningEffort?: ImageReasoningEffort
    transparentBackground?: boolean
}

export type FalGeneratedImage = {
    url: string
    contentType?: string
}

export type FalImageParseResult =
    | { kind: "images"; images: FalGeneratedImage[] }
    | { kind: "refusal"; reason: string }
    | { kind: "error"; reason: string }
    | { kind: "unknown"; reason: string }
