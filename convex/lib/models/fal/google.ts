import type { RegistryKey, SharedModel } from "../types"
import type { FalImageDescriptor } from "./types"

const falImageAdapters = (endpoint: string) => [`fal:${endpoint}`] satisfies RegistryKey[]

const GEMINI_IMAGE_SIZES = [
    "1:1",
    "3:2",
    "2:3",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9"
] satisfies SharedModel["supportedImageSizes"]

export const FAL_GOOGLE_IMAGE_MODELS: SharedModel[] = [
    {
        id: "gemini-2.5-flash-image",
        name: "Nano Banana",
        shortName: "2.5 Flash Image",
        releaseOrder: 20250826,
        adapters: falImageAdapters("fal-ai/nano-banana"),
        abilities: [],
        mode: "image",
        maxPerMessage: 4,
        supportsReferenceImages: true,
        openrouterImageModalities: ["image", "text"],
        customIcon: "google",
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        supportedImageResolutions: ["1K", "2K", "4K"],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByResolution: { "1K": 0.039, "2K": 0.039, "4K": 0.039 }
        },
        legacy: true,
        sunsetOn: "2026-10-02",
        replacementId: "gemini-3.1-flash-image-preview"
    },
    {
        id: "gemini-3.1-flash-image-preview",
        name: "Nano Banana 2",
        addedOn: "2026-02-26",
        shortName: "3.1 Flash Image",
        releaseOrder: 20260226,
        adapters: falImageAdapters("fal-ai/nano-banana-2"),
        abilities: [],
        mode: "image",
        maxPerMessage: 4,
        supportsReferenceImages: true,
        maxReferenceImages: 14,
        openrouterImageModalities: ["image", "text"],
        customIcon: "google",
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        supportedImageResolutions: ["1K", "2K", "4K"],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByResolution: { "1K": 0.08, "2K": 0.12, "4K": 0.16 }
        },
        legacy: true,
        replacementId: "gemini-nano-banana-2.1"
    },
    {
        id: "gemini-nano-banana-2.1",
        name: "Nano Banana 2.1",
        addedOn: "2026-10-07",
        shortName: "Nano Banana 2.1",
        releaseOrder: 20261007,
        adapters: falImageAdapters("google/nano-banana-2.1"),
        abilities: [],
        mode: "image",
        maxPerMessage: 4,
        supportsReferenceImages: true,
        customIcon: "google",
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        supportedImageResolutions: ["1K", "2K", "4K"],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByResolution: { "1K": 0.0395, "2K": 0.0593, "4K": 0.1334 },
            usdPerReferenceImage: 0.002
        },
        legacy: true,
        replacementId: "gemini-nano-banana-3"
    },
    {
        id: "gemini-nano-banana-3",
        name: "Nano Banana 3",
        addedOn: "2026-12-09",
        shortName: "Nano Banana 3",
        releaseOrder: 20261208,
        adapters: falImageAdapters("google/nano-banana-3"),
        abilities: [],
        mode: "image",
        maxPerMessage: 4,
        supportsReferenceImages: true,
        maxReferenceImages: 14,
        customIcon: "google",
        supportsTransparentBackground: true,
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        // fal also offers 8K, but those PNGs can exceed our 25MB derivative and 100MB ingest limits.
        supportedImageResolutions: ["1K", "2K", "4K"],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByResolution: { "1K": 0.0395, "2K": 0.0593, "4K": 0.1334 },
            usdPerReferenceImage: 0.002
        }
    },
    {
        id: "gemini-3.1-flash-lite-image",
        name: "Nano Banana 2 Lite",
        addedOn: "2026-07-01",
        shortName: "3.1 Flash Lite",
        releaseOrder: 20260630,
        adapters: falImageAdapters("google/nano-banana-2-lite"),
        abilities: [],
        mode: "image",
        maxPerMessage: 4,
        supportsReferenceImages: true,
        openrouterImageModalities: ["image", "text"],
        customIcon: "google",
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImage: 0.05
        }
    },
    {
        id: "gemini-3-pro-image-preview",
        name: "Nano Banana Pro",
        addedOn: "2025-11-20",
        shortName: "3 Pro Image",
        releaseOrder: 20251120,
        adapters: falImageAdapters("fal-ai/gemini-3-pro-image-preview"),
        abilities: [],
        mode: "image",
        maxPerMessage: 2,
        supportsReferenceImages: true,
        openrouterImageModalities: ["image", "text"],
        customIcon: "google",
        supportedImageSizes: [...GEMINI_IMAGE_SIZES],
        supportedImageResolutions: ["1K", "2K", "4K"],
        imagePricing: {
            source: "fal",
            kind: "fixed",
            usdPerImageByResolution: { "1K": 0.15, "2K": 0.15, "4K": 0.3 }
        },
        legacy: true
    }
]

export const FAL_GOOGLE_IMAGE_DESCRIPTORS: FalImageDescriptor[] = [
    {
        appModelId: "gemini-2.5-flash-image",
        endpoint: "fal-ai/nano-banana",
        editEndpoint: "fal-ai/nano-banana/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio" },
        safety: {
            safetyTolerance: "6"
        }
    },
    {
        appModelId: "gemini-3.1-flash-image-preview",
        endpoint: "fal-ai/nano-banana-2",
        editEndpoint: "fal-ai/nano-banana-2/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio", resolutionParam: "uppercase" },
        safety: {
            safetyTolerance: "6"
        }
    },
    {
        appModelId: "gemini-nano-banana-2.1",
        endpoint: "google/nano-banana-2.1",
        editEndpoint: "google/nano-banana-2.1/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio", resolutionParam: "uppercase" },
        safety: {
            safetyTolerance: "6"
        }
    },
    {
        appModelId: "gemini-nano-banana-3",
        endpoint: "google/nano-banana-3",
        editEndpoint: "google/nano-banana-3/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio", resolutionParam: "uppercase" },
        usesBackground: true,
        safety: {
            safetyTolerance: "6"
        }
    },
    {
        appModelId: "gemini-3.1-flash-lite-image",
        endpoint: "google/nano-banana-2-lite",
        editEndpoint: "google/nano-banana-2-lite/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio" },
        safety: {
            safetyTolerance: "6"
        }
    },
    {
        appModelId: "gemini-3-pro-image-preview",
        endpoint: "fal-ai/gemini-3-pro-image-preview",
        editEndpoint: "fal-ai/gemini-3-pro-image-preview/edit",
        supportsReferences: true,
        sizing: { input: "aspectRatio", resolutionParam: "uppercase" },
        safety: {
            safetyTolerance: "6"
        }
    }
]
