import type { RegistryKey, SharedModel } from "../types"
import {
    type CustomImageSizeLimits,
    type FalImageSizing,
    LEGACY_OPENAI_IMAGE_SIZE_PRESETS,
    STANDARD_IMAGE_SIZE_PRESETS
} from "./sizing"
import type { FalImageDescriptor } from "./types"

const falImageAdapters = (endpoint: string) => [`fal:${endpoint}`] satisfies RegistryKey[]

// fal's documented limits for concrete GPT Image 2 / 2.5 / 2.6 sizes.
const GPT_IMAGE_SIZE_LIMITS: CustomImageSizeLimits = {
    multiple: 16,
    maxEdge: 3840,
    minPixels: 655_360,
    maxPixels: 8_294_400,
    maxRatio: 3
}

const LEGACY_OPENAI_SIZING: FalImageSizing = {
    input: "pixels",
    presets: LEGACY_OPENAI_IMAGE_SIZE_PRESETS,
    edit: "auto",
    format: "string"
}

const GPT_IMAGE_2_SIZES = [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "21:9"
] satisfies SharedModel["supportedImageSizes"]

const GPT_IMAGE_VARIANTS = ["flare", "sunburst"] as const
const variantLabel = (variant: (typeof GPT_IMAGE_VARIANTS)[number]) =>
    variant === "flare" ? "Flare" : "Sunburst"

export const FAL_OPENAI_IMAGE_MODELS: SharedModel[] = [
    ...GPT_IMAGE_VARIANTS.map(
        (variant): SharedModel => ({
            id: `gpt-image-2.6-${variant}`,
            name: `GPT Image 2.6 ${variantLabel(variant)}`,
            shortName: `Image 2.6 ${variantLabel(variant)}`,
            addedOn: "2026-11-05",
            releaseOrder: variant === "flare" ? 20261103 : 20261104,
            adapters: falImageAdapters(`openai/gpt-image-2.6/${variant}/text-to-image`),
            abilities: [],
            mode: "image",
            maxPerMessage: 10,
            supportsReferenceImages: true,
            maxReferenceImages: 16,
            customIcon: "openai",
            supportsTransparentBackground: true,
            supportedImageSizes: [...GPT_IMAGE_2_SIZES],
            supportedImageResolutions: ["1K", "2K", "4K"],
            // Live requests reject xhigh/max, even though fal's schema and OpenAI's docs list them.
            supportedImageQualities: ["low", "medium", "high"],
            defaultImageQuality: "high",
            // OpenAI's `complexity`. Documented with no separate fee, so it isn't in the estimate.
            supportedImageReasoningEfforts: ["low", "medium", "high"],
            defaultImageReasoningEffort: "high",
            imagePricing: {
                source: "fal",
                kind: "gpt_image_2_5",
                // OpenAI's calculator: 2.6 multiplies the 2.5 token grid at low and medium.
                // https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
                outputTokenMultiplierByQuality: { low: 4.2, medium: 3.3 },
                // Reference allowance for reservations; fal billing events settle actual input usage.
                usdPerReferenceImage: 0.008,
                roundRequestUsdUpTo: 0.0001
            }
        })
    ),
    ...GPT_IMAGE_VARIANTS.map(
        (variant): SharedModel => ({
            id: `gpt-image-2.5-${variant}`,
            name: `GPT Image 2.5 ${variantLabel(variant)}`,
            shortName: `Image 2.5 ${variantLabel(variant)}`,
            addedOn: "2026-09-08",
            releaseOrder: variant === "flare" ? 20261101 : 20261102,
            adapters: falImageAdapters(`openai/gpt-image-2.5/${variant}/text-to-image`),
            abilities: [],
            mode: "image",
            maxPerMessage: 10,
            supportsReferenceImages: true,
            maxReferenceImages: 16,
            customIcon: "openai",
            supportsTransparentBackground: true,
            supportedImageSizes: [...GPT_IMAGE_2_SIZES],
            supportedImageResolutions: ["1K", "2K", "4K"],
            supportedImageQualities: ["low", "medium", "high", "xhigh", "max"],
            defaultImageQuality: "high",
            imagePricing: {
                source: "fal",
                kind: "gpt_image_2_5",
                // Reference allowance for reservations; fal billing events settle actual input usage.
                usdPerReferenceImage: 0.008,
                roundRequestUsdUpTo: 0.0001
            },
            replacementId: `gpt-image-2.6-${variant}`
        })
    ),
    {
        id: "gpt-5.4-image-2",
        name: "GPT Image 2",
        addedOn: "2026-04-21",
        shortName: "GPT Image 2",
        releaseOrder: 20261023,
        adapters: falImageAdapters("openai/gpt-image-2"),
        abilities: [],
        mode: "image",
        maxPerMessage: 10,
        supportsReferenceImages: true,
        customIcon: "openai",
        supportsTransparentBackground: true,
        supportedImageSizes: [...GPT_IMAGE_2_SIZES],
        supportedImageResolutions: ["1K", "2K", "4K"],
        supportedImageQualities: ["low", "medium", "high"],
        defaultImageQuality: "medium",
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByQualityAndResolution: {
                low: { "1K": 0.006, "2K": 0.007, "4K": 0.012 },
                medium: { "1K": 0.053, "2K": 0.056, "4K": 0.101 },
                high: { "1K": 0.211, "2K": 0.222, "4K": 0.401 }
            },
            usdPerReferenceImageByQuality: {
                low: 0.009,
                medium: 0.008,
                high: 0.008
            }
        },
        legacy: true,
        sunsetOn: "2027-02-10",
        replacementId: "gpt-image-2.6-flare"
    },
    {
        id: "gpt-5-image-mini",
        name: "GPT Image Mini",
        shortName: "GPT Image Mini",
        releaseOrder: 20261016,
        adapters: falImageAdapters("fal-ai/gpt-image-1-mini"),
        abilities: [],
        mode: "image",
        maxPerMessage: 2,
        openrouterImageModalities: ["image", "text"],
        customIcon: "openai",
        supportsTransparentBackground: true,
        supportedImageSizes: ["1024x1024", "1536x1024", "1024x1536", "16:9", "9:16"],
        defaultImageQuality: "auto",
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByQualityAndResolution: {
                auto: { "1K": 0.005 },
                low: { "1K": 0.005 },
                medium: { "1K": 0.011 },
                high: { "1K": 0.036 }
            },
            usdPerImageByQualityAndSize: {
                auto: { "1024x1024": 0.005, "1536x1024": 0.006, "1024x1536": 0.006 },
                low: { "1024x1024": 0.005, "1536x1024": 0.006, "1024x1536": 0.006 },
                medium: { "1024x1024": 0.011, "1536x1024": 0.015, "1024x1536": 0.015 },
                high: { "1024x1024": 0.036, "1536x1024": 0.052, "1024x1536": 0.052 }
            },
            roundRequestUsdUpTo: 0.01
        },
        legacy: true,
        replacementId: "gpt-5.4-image-2",
        sunsetOn: "2026-12-01"
    },
    {
        id: "gpt-5-image",
        name: "GPT Image",
        shortName: "GPT Image",
        releaseOrder: 20261015,
        adapters: falImageAdapters("fal-ai/gpt-image-1.5"),
        abilities: [],
        mode: "image",
        maxPerMessage: 2,
        openrouterImageModalities: ["image", "text"],
        customIcon: "openai",
        supportsTransparentBackground: true,
        supportedImageSizes: ["1024x1024", "1536x1024", "1024x1536", "16:9", "9:16"],
        defaultImageQuality: "high",
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByQualityAndResolution: {
                low: { "1K": 0.009 },
                medium: { "1K": 0.034 },
                high: { "1K": 0.133 }
            },
            usdPerImageByQualityAndSize: {
                low: { "1024x1024": 0.009, "1536x1024": 0.013, "1024x1536": 0.013 },
                medium: { "1024x1024": 0.034, "1536x1024": 0.05, "1024x1536": 0.051 },
                high: { "1024x1024": 0.133, "1536x1024": 0.199, "1024x1536": 0.2 }
            }
        },
        legacy: true,
        replacementId: "gpt-5.4-image-2",
        sunsetOn: "2026-12-01"
    }
]

export const FAL_OPENAI_IMAGE_DESCRIPTORS: FalImageDescriptor[] = [
    ...(["2.6", "2.5"] as const).flatMap((version) =>
        GPT_IMAGE_VARIANTS.map(
            (variant): FalImageDescriptor => ({
                appModelId: `gpt-image-${version}-${variant}`,
                endpoint: `openai/gpt-image-${version}/${variant}/text-to-image`,
                editEndpoint: `openai/gpt-image-${version}/${variant}/edit`,
                supportsReferences: true,
                sizing: {
                    input: "pixels",
                    presets: STANDARD_IMAGE_SIZE_PRESETS,
                    custom: GPT_IMAGE_SIZE_LIMITS,
                    edit: "explicit"
                },
                usesQuality: true,
                usesBackground: true,
                defaultQuality: "high",
                ...(version === "2.6" ? { defaultReasoningEffort: "high" as const } : {}),
                safety: {
                    enableSafetyChecker: false
                }
            })
        )
    ),
    {
        appModelId: "gpt-5.4-image-2",
        endpoint: "openai/gpt-image-2",
        editEndpoint: "openai/gpt-image-2/edit",
        supportsReferences: true,
        // Priced per resolution, so custom sizes would be mispriced.
        sizing: { input: "pixels", presets: STANDARD_IMAGE_SIZE_PRESETS, edit: "explicit" },
        usesQuality: true,
        usesBackground: true,
        defaultQuality: "medium",
        safety: {
            enableSafetyChecker: false
        }
    },
    {
        appModelId: "gpt-5-image-mini",
        endpoint: "fal-ai/gpt-image-1-mini",
        editEndpoint: "fal-ai/gpt-image-1-mini/edit",
        supportsReferences: true,
        sizing: LEGACY_OPENAI_SIZING,
        usesQuality: true,
        usesBackground: true,
        defaultQuality: "auto",
        safety: {}
    },
    {
        appModelId: "gpt-5-image",
        endpoint: "fal-ai/gpt-image-1.5",
        editEndpoint: "fal-ai/gpt-image-1.5/edit",
        supportsReferences: true,
        sizing: LEGACY_OPENAI_SIZING,
        usesQuality: true,
        usesBackground: true,
        defaultQuality: "high",
        safety: {}
    }
]
