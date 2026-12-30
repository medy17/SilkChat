import type { Infer } from "convex/values"
import type { CardUpdate, Message } from "../schema/message"
import { isConfirmationCard } from "./confirmation_cards"

type Update = Infer<typeof CardUpdate>
type ImageAsset = NonNullable<Update["assets"]>[number]
type State = {
    status: string
    cardId: string
    kind: string
    error?: string
    completedAt?: string
    memoryId?: string
    jobIds?: string[]
    generatedImageIds?: string[]
    assets?: Omit<ImageAsset, "referenceId">[]
    submittedSettings?: Update["submittedSettings"]
    variantOutcomes?: Update["variants"]
    variants?: number
    confirmationExpiresAt?: number
}

function imageStatus(card: State) {
    const outcomes = card.variantOutcomes ?? []
    if (!outcomes.length) return card.status
    const expected = card.submittedSettings?.variants ?? card.variants ?? 1
    if (card.jobIds?.length && card.jobIds.length < expected) return "partial"
    if (outcomes.length < expected) return "processing"
    return outcomes.every((v) => v.status === outcomes[0].status) ? outcomes[0].status : "partial"
}

// Inputs are newest first, as returned by chat readiness. Only look at turns
// retained on this branch. A retry keeps the updates already on its user turn.
export function collectCardUpdates(history: Infer<typeof Message>[], now: number): Update[] {
    const latest = new Map<string, Update>()
    const seen = new Set<string>()
    const knownJobs = new Set<string>()
    const knownImages = new Set<string>()
    const knownSettings = new Set<string>()
    const variants = new Map<string, NonNullable<Update["variants"]>[number]>()
    for (const message of history) {
        for (const update of [...(message.metadata?.cardUpdates ?? [])].reverse()) {
            if (!latest.has(update.cardId)) latest.set(update.cardId, update)
            for (const asset of update.assets ?? []) seen.add(asset.generatedImageId)
            for (const job of update.jobIds ?? []) knownJobs.add(job)
            for (const id of update.generatedImageIds ?? []) knownImages.add(id)
            if (update.submittedSettings) knownSettings.add(update.cardId)
            for (const variant of update.variants ?? []) {
                const key = `${update.cardId}:${variant.variantIndex}`
                if (!variants.has(key)) variants.set(key, variant)
            }
        }
    }

    const updates: Update[] = []
    for (const message of history) {
        if (message.role !== "assistant") continue
        for (const part of message.parts) {
            if (part.type !== "tool-invocation") continue
            const { state, toolName, result } = part.toolInvocation
            if (state !== "result" || !isConfirmationCard(toolName, result)) continue
            const card: State = result
            const { cardId } = card
            const previous = latest.get(cardId)
            const kind =
                card.kind === "prepared_image_generation"
                    ? "silkscreen"
                    : card.kind === "computer_request"
                      ? "computer"
                      : "memory"
            let status = kind === "silkscreen" ? imageStatus(card) : card.status
            if (status === "pending_confirmation") {
                if (
                    kind !== "computer" ||
                    !card.confirmationExpiresAt ||
                    now < card.confirmationExpiresAt
                )
                    continue
                status = "expired"
            }
            const update: Update = { cardId, kind, status }
            if (card.error && status !== "completed" && status !== "processing")
                update.error = card.error
            if (kind === "memory" && status === "completed") {
                if (card.memoryId) update.memoryId = card.memoryId
                if (card.completedAt) update.completedAt = card.completedAt
            }
            if (kind === "silkscreen") {
                if (card.submittedSettings && !knownSettings.has(cardId))
                    update.submittedSettings = card.submittedSettings
                const jobs = card.jobIds?.filter((id) => !knownJobs.has(id))
                const images = card.generatedImageIds?.filter((id) => !knownImages.has(id))
                if (jobs?.length) update.jobIds = jobs
                if (images?.length) update.generatedImageIds = images
                const changed = card.variantOutcomes?.filter((variant) => {
                    const old = variants.get(`${cardId}:${variant.variantIndex}`)
                    return old?.status !== variant.status || old?.error !== variant.error
                })
                if (changed?.length) update.variants = changed
                for (const asset of card.assets ?? []) {
                    if (
                        !asset.storageKey?.startsWith("generations/") ||
                        !asset.generatedImageId ||
                        seen.has(asset.generatedImageId)
                    )
                        continue
                    seen.add(asset.generatedImageId)
                    update.assets ??= []
                    update.assets.push({
                        storageKey: asset.storageKey,
                        generatedImageId: asset.generatedImageId,
                        ...(asset.variantIndex ? { variantIndex: asset.variantIndex } : {}),
                        referenceId: `image_ref_g${seen.size}`
                    })
                }
            }
            if (
                !previous ||
                update.assets ||
                previous.status !== status ||
                previous.error !== update.error ||
                previous.completedAt !== update.completedAt ||
                previous.memoryId !== update.memoryId ||
                update.submittedSettings ||
                update.jobIds ||
                update.generatedImageIds ||
                update.variants
            )
                updates.push(update)
        }
    }
    return updates
}
