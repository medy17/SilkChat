import type { StopCondition, ToolSet } from "ai"
import { z } from "zod"

export const endTurnOnSuccess = z
    .boolean()
    .optional()
    .describe(
        "Set true only if this card alone finishes all remaining work for this turn. Omit if you still owe another card, tool call or written answer."
    )

const cardKinds = new Map([
    ["prepareImageGeneration", "prepared_image_generation"],
    ["request_computer", "computer_request"],
    ["add_memory", "prepared_memory_change"],
    ["update_memory", "prepared_memory_change"],
    ["forget_memory", "prepared_memory_change"]
])

export function isConfirmationCard(
    name: string,
    result: unknown
): result is Record<string, unknown> & { cardId: string; kind: string; status: string } {
    if (!result || typeof result !== "object") return false
    const card = result as Record<string, unknown>
    return (
        card.success === true &&
        typeof card.kind === "string" &&
        cardKinds.get(name) === card.kind &&
        typeof card.cardId === "string" &&
        typeof card.status === "string"
    )
}

// A single successful preparation can finish the turn only at the model's request.
// Checking the call name alone would also stop failed attempts and parallel work.
export const endsWithConfirmation: StopCondition<ToolSet> = ({ steps }) => {
    const step = steps.at(-1)
    if (
        step?.finishReason !== "tool-calls" ||
        step.toolCalls.length !== 1 ||
        step.toolResults.length !== 1
    )
        return false
    const [call] = step.toolCalls
    const [result] = step.toolResults
    return (
        (call.input as { endTurnOnSuccess?: unknown } | null)?.endTurnOnSuccess === true &&
        call.toolCallId === result.toolCallId &&
        call.toolName === result.toolName &&
        isConfirmationCard(call.toolName, result.output) &&
        result.output.status === "pending_confirmation"
    )
}

// Convex may reorder object keys. Serialize the same preparation for the live
// SDK loop and for every replay, even after the UI card has changed.
export function preparationForModel(name: string, input: unknown, result: unknown) {
    if (!isConfirmationCard(name, result)) return result
    const {
        jobIds,
        generatedImageIds,
        assets,
        error,
        completedAt,
        referenceSources,
        variantOutcomes,
        submittedSettings,
        ...prepared
    } = result
    prepared.status = "pending_confirmation"
    if (result.kind === "prepared_memory_change") {
        const original = (input as { memoryId?: string } | null)?.memoryId
        if (original) prepared.memoryId = original
        else delete prepared.memoryId
    }
    return JSON.parse(
        JSON.stringify(prepared, (_key, value) =>
            value && typeof value === "object" && !Array.isArray(value)
                ? Object.fromEntries(
                      Object.keys(value)
                          .sort()
                          .map((key) => [key, value[key]])
                  )
                : value
        )
    )
}

export const cardModelOutput =
    (toolName: string) =>
    ({ input, output }: { input: unknown; output: unknown }) => ({
        type: "json" as const,
        value: preparationForModel(toolName, input, output)
    })
