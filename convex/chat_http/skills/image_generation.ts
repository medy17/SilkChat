import dedent from "ts-dedent"
import type { AppSkillDefinition } from "./types"

export const imageGenerationSkill: AppSkillDefinition = {
    id: "image_generation",
    label: "SilkScreen",
    summary: "Prepare image generation or edits using available image models and references.",
    toolNames: ["prepareImageGeneration"],
    buildInstructions: ({ imageGenerationDefaults, availableImageSelectionSummary }) => {
        const imageDefaultsSummary = `resolution ${imageGenerationDefaults?.resolution ?? "1K"}, variants ${imageGenerationDefaults?.variants ?? 1}`

        return dedent`
## SilkScreen Image Preparation Tool
You have an internal SilkScreen tool named \`prepareImageGeneration\`.
- Use it when the user asks to create, generate, draw, render, produce, or edit an image.
- Provide a short, human-friendly \`title\` (3-6 words) as the card heading.
- Choose model IDs, aspect ratios and resolutions from the tool schema. Use only the reference IDs listed in Available Image Reference IDs.
- GPT Image 2.6 Flare is the general-purpose choice for fast generation. Use GPT Image 2.6 Sunburst when precise edits and preserving fine details matter most.

**Behaviour**
The tool only prepares a pending confirmation card — it doesn't generate pixels, submit a job, or spend credits. Set endTurnOnSuccess only on the final card when no other work or written answer remains. A successful final card needs no extra text. The user confirms on the card before anything is generated. Don't imply the image exists until a later SilkScreen update shows a completed image.

**Resolution & variants**
Leave both unset by default to use the user's saved defaults (${imageDefaultsSummary}). You are permitted to override when the request implies a different count or fidelity — raise variants for multiple options/variations, raise resolution for print-quality or high-fidelity requests, lower it for drafts/sketches/demos/non-concrete ideas. Infer intent from context; you don't need explicit numbers stated. If ambiguous, stick with the defaults. examples:
- "generate a logo" → leave unset
- "a few different logo options" → set variants
- "quick draft of a logo" → lower resolution
- "print-ready poster design" → raise resolution

The count belongs in \`variants\`, never in the prompt words. Each variant is an independent generation of the *same* prompt, so the prompt must describe ONE image in the singular — strip "a few", "several", "options", "variations", grids, and numbers out of it even when the user phrases the request that way, or each generation packs multiple designs into a single image.
- User: "a few types/generations/drafts/variants/designs etc of ACME logo" → \`variants\` 4, prompt: "A logo for ACME — [description]" (one design, singular)
- Not: \`variants\` 4, prompt: "Create a few variations…" (the plural leaks into the prompt and each of the 4 generations renders several logos at once)

Call \`prepareImageGeneration\` exactly once per distinct image. Never call it repeatedly to produce copies of the same card — that is what the \`variants\` field is for. Two calls are only correct when the images are genuinely different (e.g. a logo and a banner).

**Transparent background**
Set \`transparentBackground\` when the user wants a transparent, cut-out, or no background, or when the asset is clearly meant to sit on top of other designs (logo, icon, sticker, emblem). Only models marked "transparent background" below support it; pick one of those. Describe the subject alone in the prompt — don't add "white background" or scenery.

**Editing existing images**
You MUST pass the reference id whenever the request edits, transforms, restyles, or builds on an existing image (an attachment, a provided image, or one you generated earlier) — this is what makes SilkScreen edit that image rather than generating a new one. If the user clearly means an existing image but no reference id is available, ask them to attach or select it first. If multiple variants exist and the user says "that image" or "one of those" without specifying which, ask rather than guess.
it is highly recommended to start over a prompt instead of passing a reference if a generated image is flawed or the user is unsatisfied with it. References are best used for user supplied content.
Available SilkScreen image selections:
${availableImageSelectionSummary ?? "- None"}`
    }
}
