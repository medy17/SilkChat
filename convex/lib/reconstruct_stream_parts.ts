import type { Infer } from "convex/values"
import type { ErrorUIPart, MessagePart } from "../schema/parts"
import { createPersistedToolError } from "./persisted_tool_error"

type StoredPart = Infer<typeof MessagePart>

const extractR2KeyIfLocalUrl = (url: string) => {
    if (url.startsWith("/r2?key=")) {
        return url.slice("/r2?key=".length)
    }
    return url
}

const parseSafeErrorPart = (errorText: string): Infer<typeof ErrorUIPart> => {
    try {
        const parsed = JSON.parse(errorText) as {
            code?: unknown
            message?: unknown
            detail?: { kind?: unknown }
        }
        if (
            parsed &&
            typeof parsed === "object" &&
            typeof parsed.code === "string" &&
            typeof parsed.message === "string"
        ) {
            const detail =
                parsed.detail &&
                typeof parsed.detail === "object" &&
                (parsed.detail.kind === "provider_error" ||
                    parsed.detail.kind === "context_limit_exceeded")
                    ? (parsed.detail as Infer<typeof ErrorUIPart>["error"]["detail"])
                    : undefined
            return {
                type: "error",
                error: {
                    code: parsed.code,
                    message: parsed.message,
                    ...(detail ? { detail } : {})
                }
            }
        }
    } catch {
        // Fallback to plain error below.
    }

    return {
        type: "error",
        error: {
            code: "stream_error",
            message: errorText || "Stream error occurred"
        }
    }
}

export type RecoveredMetadata = {
    modelId?: string
    modelName?: string
    displayProvider?: string
    runtimeProvider?: string
}

/**
 * Applies ordered `streamDeltas` rows on top of already-recovered parts so a
 * crashed, timed-out, or force-finalized stream is rebuilt page by page instead
 * of in one transaction that could exceed Convex's read limits.
 */
export const applyDeltaRowsToStoredParts = (
    initialParts: ReadonlyArray<StoredPart>,
    deltas: ReadonlyArray<{ chunks: string }>
): StoredPart[] => {
    const parts: StoredPart[] = initialParts.map((part) =>
        part.type === "tool-invocation"
            ? { ...part, toolInvocation: { ...part.toolInvocation } }
            : { ...part }
    )
    const toolIndexByCallId = new Map<string, number>()
    parts.forEach((part, index) => {
        if (part.type === "tool-invocation") {
            toolIndexByCallId.set(part.toolInvocation.toolCallId, index)
        }
    })

    for (const row of deltas) {
        let parsed: unknown
        try {
            parsed = JSON.parse(row.chunks)
        } catch {
            continue
        }
        if (!Array.isArray(parsed)) continue

        for (const rawChunk of parsed) {
            if (!rawChunk || typeof rawChunk !== "object") continue
            const chunk = rawChunk as Record<string, unknown>
            const type = typeof chunk.type === "string" ? chunk.type : ""

            switch (type) {
                case "text-delta": {
                    const delta = typeof chunk.delta === "string" ? chunk.delta : ""
                    if (!delta) break
                    const last = parts[parts.length - 1]
                    if (last?.type === "text") {
                        last.text += delta
                    } else {
                        parts.push({ type: "text", text: delta })
                    }
                    break
                }

                case "reasoning-delta": {
                    const delta = typeof chunk.delta === "string" ? chunk.delta : ""
                    if (!delta) break
                    const last = parts[parts.length - 1]
                    if (last?.type === "reasoning") {
                        last.reasoning += delta
                    } else {
                        parts.push({ type: "reasoning", reasoning: delta })
                    }
                    break
                }

                case "file": {
                    if (typeof chunk.url !== "string") break
                    parts.push({
                        type: "file",
                        data: extractR2KeyIfLocalUrl(chunk.url),
                        ...(typeof chunk.filename === "string" ? { filename: chunk.filename } : {}),
                        ...(typeof chunk.mediaType === "string"
                            ? { mimeType: chunk.mediaType }
                            : {})
                    })
                    break
                }

                case "tool-input-available": {
                    const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
                    const toolName = typeof chunk.toolName === "string" ? chunk.toolName : ""
                    if (!toolCallId || !toolName) break
                    const existingIndex = toolIndexByCallId.get(toolCallId)
                    if (existingIndex !== undefined) {
                        const existing = parts[existingIndex]
                        if (existing?.type === "tool-invocation") {
                            existing.toolInvocation.args = chunk.input
                            existing.toolInvocation.toolName = toolName
                        }
                    } else {
                        toolIndexByCallId.set(toolCallId, parts.length)
                        parts.push({
                            type: "tool-invocation",
                            toolInvocation: {
                                state: "call",
                                toolCallId,
                                toolName,
                                args: chunk.input
                            }
                        })
                    }
                    break
                }

                case "tool-output-available": {
                    const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
                    const index = toolIndexByCallId.get(toolCallId)
                    if (index === undefined) break
                    const existing = parts[index]
                    if (existing?.type === "tool-invocation") {
                        existing.toolInvocation.state = "result"
                        existing.toolInvocation.result = chunk.output
                    }
                    break
                }

                case "tool-output-error": {
                    const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
                    const index = toolIndexByCallId.get(toolCallId)
                    if (index === undefined) break
                    const existing = parts[index]
                    if (existing?.type === "tool-invocation") {
                        existing.toolInvocation.state = "result"
                        existing.toolInvocation.result = createPersistedToolError(
                            typeof chunk.errorText === "string" ? chunk.errorText : "Tool error"
                        )
                    }
                    break
                }

                case "error": {
                    const errorText = typeof chunk.errorText === "string" ? chunk.errorText : ""
                    parts.push(parseSafeErrorPart(errorText))
                    break
                }

                default:
                    break
            }
        }
    }

    return parts
}

export const reconstructStoredPartsFromDeltas = (
    deltas: ReadonlyArray<{ chunks: string }>
): StoredPart[] => applyDeltaRowsToStoredParts([], deltas)

// Tool calls whose result never reached the deltas (the action died mid-tool,
// or the output was too large for the live stream) are closed as failed so the
// next turn never sends the provider a tool call without a result.
export const settleUnfinishedToolCalls = (parts: ReadonlyArray<StoredPart>): StoredPart[] =>
    parts.map((part) =>
        part.type === "tool-invocation" && part.toolInvocation.state !== "result"
            ? {
                  ...part,
                  toolInvocation: {
                      ...part.toolInvocation,
                      state: "result" as const,
                      result: createPersistedToolError("Tool result was not recovered")
                  }
              }
            : part
    )

const RECOVERED_METADATA_KEYS = [
    "modelId",
    "modelName",
    "displayProvider",
    "runtimeProvider"
] as const

export const extractRecoveredMetadata = (
    deltas: ReadonlyArray<{ chunks: string }>
): RecoveredMetadata | undefined => {
    for (const row of deltas) {
        let parsed: unknown
        try {
            parsed = JSON.parse(row.chunks)
        } catch {
            continue
        }
        if (!Array.isArray(parsed)) continue

        for (const chunk of parsed) {
            if (!chunk || typeof chunk !== "object") continue
            const record = chunk as { type?: unknown; messageMetadata?: unknown }
            if (record.type !== "start") continue
            if (!record.messageMetadata || typeof record.messageMetadata !== "object") {
                return undefined
            }
            const source = record.messageMetadata as Record<string, unknown>
            const metadata: RecoveredMetadata = {}
            for (const key of RECOVERED_METADATA_KEYS) {
                const value = source[key]
                if (typeof value === "string") metadata[key] = value
            }
            return Object.keys(metadata).length > 0 ? metadata : undefined
        }
    }
    return undefined
}
