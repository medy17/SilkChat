import { tool } from "ai"
import { z } from "zod"
import { cardModelOutput, endTurnOnSuccess } from "../confirmation_cards"
import {
    type PreparedImageReference,
    getSelectableImageModels,
    getSupportedAspectRatiosForImageModel,
    getSupportedResolutionsForImageModel,
    validatePreparedImageRequest
} from "../image_generation/shared"
import type { ImageResolution, SharedModel } from "../models"
import { getRoleplayPortraitIdError } from "@/lib/roleplay-portraits"

export type ImageGenerationDefaults = {
    resolution?: ImageResolution
    variants?: number
}

const nonEmptyEnum = (values: string[], fallback: string) =>
    z.enum((values.length > 0 ? values : [fallback]) as [string, ...string[]])

// Drops optional fields no available model supports. They used to be typed z.undefined(),
// which has no JSON Schema form, so loading the tool failed the turn for free-plan users.
// The schema keeps its full type: a dropped field simply arrives as undefined.
const withoutUnsupportedFields = <S extends z.ZodObject>(
    schema: S,
    unsupported: Partial<Record<keyof S["shape"], boolean>>
): S => {
    const mask = Object.fromEntries(
        Object.entries(unsupported).filter(([, isUnsupported]) => isUnsupported)
    )
    return schema.omit(mask as never) as unknown as S
}

export const PREPARE_IMAGE_GENERATION_TOOL_NAME = "prepareImageGeneration"

export const getPrepareImageGenerationTool = ({
    enabled,
    references,
    defaults,
    hasPersonaStyleReference = false,
    imageModels = getSelectableImageModels()
}: {
    enabled: boolean
    references: PreparedImageReference[]
    defaults?: ImageGenerationDefaults
    hasPersonaStyleReference?: boolean
    imageModels?: readonly SharedModel[]
}) => {
    if (!enabled) return {}
    if (imageModels.length === 0) return {}

    const modelIds = imageModels.map((model) => model.id)
    const aspectRatios = Array.from(
        new Set(imageModels.flatMap((model) => getSupportedAspectRatiosForImageModel(model)))
    )
    const resolutions = Array.from(
        new Set(imageModels.flatMap((model) => getSupportedResolutionsForImageModel(model)))
    )
    const supportsTransparentBackground = imageModels.some(
        (model) => model.supportsTransparentBackground
    )

    const defaultsSummary = `resolution ${defaults?.resolution ?? "1K"}, variants ${defaults?.variants ?? 1}`

    // One tool instance is constructed per turn, so this closure is turn-scoped. It lets us
    // reject duplicate cards from models that call the tool repeatedly (one card per option)
    // instead of setting the variants field on a single call. execute() has no await before
    // the check-and-add, so it is atomic even if the SDK runs parallel tool calls.
    const preparedCardKeys = new Set<string>()

    return {
        [PREPARE_IMAGE_GENERATION_TOOL_NAME]: tool({
            description: [
                "Prepare a SilkScreen image generation or image edit card for the user to confirm.",
                "This is an internal orchestration tool: it does not generate pixels, submit the job, store an asset, or spend credits.",
                "Set endTurnOnSuccess to true on the final card if no other work remains.",
                "Use only valid enum inputs supplied by the schema.",
                "For edits or transformations of an attached/provided/current image, include the relevant referenceIds.",
                "When multiple SilkScreen variants are available, select the variant-specific reference id the user named. If the intended variant is ambiguous, ask the user which variant to use instead of guessing.",
                "Portrait mode (the portrait field) is not for general image generation. Use it only in a roleplay scene when the user explicitly asks for a portrait of a character in that scene; never for posters, edits, illustrations, or any other request, even ones that depict a person. Otherwise omit the portrait field entirely.",
                hasPersonaStyleReference
                    ? "Portrait cards use the saved Persona avatar as a style reference by default when no referenceIds are selected. Set portrait.usePersonaStyle to false to generate without it. Match its style, not the Persona's identity."
                    : "No Persona avatar is available as a style reference. For portraits, use a supplied reference, ask the user for one when needed, or generate without a reference from the scene's description.",
                `Leave resolution and variants unset to apply the user's defaults (${defaultsSummary}); an explicit user request for higher fidelity or multiple images overrides them.`
            ].join("\n"),
            inputSchema: withoutUnsupportedFields(
                z.object({
                    title: z
                        .string()
                        .min(1)
                        .max(80)
                        .describe(
                            'A short, human-friendly title for the image (3-6 words), shown as the card heading. E.g. "Greek goddess on the beach".'
                        ),
                    prompt: z
                        .string()
                        .min(1)
                        .describe(
                            "The prompt for a SINGLE image, written in the singular. For multiple options use the variants field instead — never request several images, a grid, or a count inside this text (each variant re-runs this same prompt independently)."
                        ),
                    modelId: nonEmptyEnum(modelIds, imageModels[0].id).describe(
                        "The SilkScreen image model to use."
                    ),
                    aspectRatio: nonEmptyEnum(aspectRatios, "1:1").describe(
                        "The requested image aspect ratio."
                    ),
                    resolution: nonEmptyEnum(resolutions, "1K")
                        .optional()
                        .describe(
                            "The requested image resolution. Leave unset to use the user's default (standard quality). Only set a higher resolution when the user explicitly asks for high fidelity, large prints, or names a resolution."
                        ),
                    variants: z
                        .number()
                        .int()
                        .min(1)
                        .max(10)
                        .optional()
                        .describe(
                            "How many image variants to prepare. Leave unset to use the user's default. Only request multiple when the user explicitly asks for options or variations."
                        ),
                    transparentBackground: z
                        .boolean()
                        .optional()
                        .describe(
                            "Render on a transparent background (PNG with alpha). Only for models listed with transparent background support. Set when the user asks for a transparent/cut-out/no background, or for assets meant to be placed on other designs such as logos, icons, and stickers."
                        ),
                    portrait: z
                        .object({
                            characterId: z
                                .string()
                                .describe(
                                    "The character's ID exactly as written in the scene markup."
                                ),
                            name: z
                                .string()
                                .trim()
                                .min(1)
                                .max(80)
                                .describe("The character's display name."),
                            usePersonaStyle: z
                                .boolean()
                                .optional()
                                .describe(
                                    "Use the Persona avatar's style when available and no explicit references are selected (default true). Set false when the user wants a different style or no reference."
                                )
                        })
                        .optional()
                        .describe(
                            "Roleplay only. Set this only when the user explicitly asks for a portrait of a character from the current roleplay scene; omit it for all other image generation and edits. The card then offers to set the image as that character's portrait. Portraits are square."
                        ),
                    endTurnOnSuccess,
                    referenceIds: z
                        .array(z.string().min(1))
                        .default([])
                        .describe(
                            "Use IDs from Available Image Reference IDs for edits. Omit for new images."
                        )
                }),
                {
                    resolution: resolutions.length === 0,
                    transparentBackground: !supportsTransparentBackground
                }
            ),
            toModelOutput: cardModelOutput(PREPARE_IMAGE_GENERATION_TOOL_NAME),
            execute: async ({
                title,
                prompt,
                modelId,
                aspectRatio,
                resolution,
                variants,
                transparentBackground,
                portrait: requestedPortrait,
                referenceIds
            }) => {
                // Models that fill every optional field send a portrait with a blank
                // characterId on ordinary requests; treat that as no portrait.
                const portrait = requestedPortrait?.characterId.trim()
                    ? requestedPortrait
                    : undefined
                const selectedReferenceIds = new Set(referenceIds)
                const selectedReferences = references.filter((reference) =>
                    selectedReferenceIds.has(reference.id)
                )
                if (selectedReferences.length !== selectedReferenceIds.size) {
                    return {
                        success: false,
                        code: "invalid_selection",
                        error: "Unknown reference ID. Choose only from Available Image Reference IDs."
                    }
                }
                const portraitIdError = portrait
                    ? getRoleplayPortraitIdError(portrait.characterId)
                    : undefined
                if (portraitIdError) {
                    return { success: false, code: "invalid_selection", error: portraitIdError }
                }
                const usePersonaStyleReference = Boolean(
                    portrait &&
                        portrait.usePersonaStyle !== false &&
                        hasPersonaStyleReference &&
                        selectedReferences.length === 0
                )
                const requestedAspectRatio = portrait ? "1:1" : aspectRatio

                try {
                    // Edit vs. text-to-image is decided downstream purely by whether
                    // references are passed (getFalEndpointForRequest switches to the edit
                    // endpoint when referenceImageCount > 0). So we don't sniff the prompt:
                    // the model is told to include referenceIds for edits, and whatever it
                    // selects is honored as-is.
                    const validated = validatePreparedImageRequest({
                        modelId,
                        aspectRatio: requestedAspectRatio,
                        resolution,
                        variants,
                        referenceCount:
                            selectedReferences.length + Number(usePersonaStyleReference),
                        transparentBackground,
                        defaults,
                        // The card shows the size it settled on before anything is spent.
                        onUnsupportedSize: "fallback"
                    })
                    if (portrait && validated.aspectRatio !== "1:1") {
                        throw new Error("Choose an image model that supports square portraits.")
                    }

                    // Dedupe on everything that defines the image (not variant count): a
                    // model that wants N copies of the same card is really asking for N
                    // variants. Distinct prompts/models/references still produce distinct
                    // cards, so legitimate multi-image turns are unaffected.
                    const cardKey = [
                        prompt.trim().replace(/\s+/g, " ").toLowerCase(),
                        validated.model.id,
                        validated.aspectRatio,
                        validated.resolution ?? "",
                        String(validated.transparentBackground),
                        selectedReferences
                            .map((reference) => reference.id)
                            .sort()
                            .join(","),
                        portrait?.characterId ?? "",
                        String(usePersonaStyleReference)
                    ].join("|")
                    if (preparedCardKeys.has(cardKey)) {
                        return {
                            success: false,
                            code: "duplicate_card",
                            error: "An identical image card was already prepared this turn. To create multiple variations of the same image, set the `variants` field on a single call — do not call the tool again."
                        }
                    }
                    preparedCardKeys.add(cardKey)

                    return {
                        success: true,
                        kind: "prepared_image_generation",
                        status: "pending_confirmation",
                        cardId: crypto.randomUUID(),
                        title: title.trim(),
                        prompt: prompt.trim(),
                        modelId: validated.model.id,
                        modelName: validated.model.name,
                        aspectRatio: validated.aspectRatio,
                        resolution: validated.resolution,
                        variants: validated.variants,
                        ...(validated.transparentBackground ? { transparentBackground: true } : {}),
                        referenceIds: selectedReferences.map((reference) => reference.id),
                        references: [
                            ...selectedReferences.map((reference) => ({
                                id: reference.id,
                                label: reference.label,
                                mimeType: reference.mimeType,
                                source: reference.source
                            })),
                            ...(usePersonaStyleReference
                                ? [
                                      {
                                          id: "persona_style",
                                          label: "Persona avatar (style reference)",
                                          source: "persona"
                                      }
                                  ]
                                : [])
                        ],
                        ...(usePersonaStyleReference ? { usePersonaStyleReference: true } : {}),
                        referenceSources: selectedReferences.map((reference) => ({
                            id: reference.id,
                            key: reference.key,
                            source: reference.source,
                            generatedImageId: reference.generatedImageId
                        })),
                        estimatedCredits: validated.creditEstimate,
                        ...(portrait
                            ? {
                                  portrait: {
                                      characterId: portrait.characterId,
                                      name: portrait.name.trim()
                                  }
                              }
                            : {}),
                        validSelectionsVersion: imageModels.map((model) => model.id).join(",")
                    }
                } catch (error) {
                    return {
                        success: false,
                        code: "invalid_selection",
                        error:
                            error instanceof Error
                                ? error.message
                                : "Could not prepare this image request."
                    }
                }
            }
        })
    }
}
