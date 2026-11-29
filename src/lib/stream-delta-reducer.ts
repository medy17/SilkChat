import { STREAM_DELTA_FLUSH_INTERVAL_MS } from "@/convex/lib/stream_delta_cadence"
import type { ChatMessage, ChatMessageMetadata } from "@/lib/chat-store"
import { ABILITIES, type AbilityId } from "@/lib/tool-abilities"
import type { UIMessageChunk } from "ai"

export type AutoSelectedToolsEvent = {
    threadId: string
    requestId?: string
    enabledTools: AbilityId[]
}

export type StreamAccumulatorState = {
    messageId: string
    parts: ChatMessage["parts"]
    metadata: ChatMessageMetadata
    textPartIndexById: Record<string, number>
    reasoningPartIndexById: Record<string, number>
    toolPartIndexByCallId: Record<string, number>
    toolRawInputByCallId: Record<string, string>
    autoSelectedTools?: AutoSelectedToolsEvent
    finished: boolean
    finishReason?: string
}

export const createStreamAccumulator = (messageId = ""): StreamAccumulatorState => ({
    messageId,
    parts: [],
    metadata: {},
    textPartIndexById: {},
    reasoningPartIndexById: {},
    toolPartIndexByCallId: {},
    toolRawInputByCallId: {},
    finished: false
})

const parseToolInputBestEffort = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return undefined
    try {
        return JSON.parse(trimmed)
    } catch {
        return undefined
    }
}

const parseStreamErrorPayload = (errorText: string) => {
    try {
        const parsed = JSON.parse(errorText) as {
            code?: unknown
            message?: unknown
            detail?: unknown
        }
        if (
            parsed &&
            typeof parsed === "object" &&
            typeof parsed.code === "string" &&
            typeof parsed.message === "string"
        ) {
            return {
                code: parsed.code,
                message: parsed.message,
                ...(parsed.detail !== undefined ? { detail: parsed.detail } : {})
            }
        }
    } catch {
        // Plain-text error fallback below.
    }

    return {
        code: "stream_error",
        message: errorText || "Stream error occurred"
    }
}

export const applyStreamChunk = (
    state: StreamAccumulatorState,
    rawChunk: UIMessageChunk | Record<string, unknown>
): StreamAccumulatorState => {
    const chunk = rawChunk as Record<string, unknown>
    const type = typeof chunk.type === "string" ? chunk.type : ""

    switch (type) {
        case "start": {
            const nextMessageId =
                typeof chunk.messageId === "string" && chunk.messageId
                    ? chunk.messageId
                    : state.messageId
            const incomingMetadata =
                chunk.messageMetadata && typeof chunk.messageMetadata === "object"
                    ? (chunk.messageMetadata as ChatMessageMetadata)
                    : undefined
            return {
                ...state,
                messageId: nextMessageId,
                metadata: incomingMetadata
                    ? { ...state.metadata, ...incomingMetadata }
                    : state.metadata
            }
        }

        case "data-auto-selected-tools": {
            const data =
                chunk.data && typeof chunk.data === "object"
                    ? (chunk.data as {
                          threadId?: unknown
                          requestId?: unknown
                          enabledTools?: unknown
                      })
                    : undefined
            if (!data || typeof data.threadId !== "string" || !Array.isArray(data.enabledTools)) {
                return state
            }
            const enabledTools = [
                ...new Set(
                    data.enabledTools.filter(
                        (id): id is AbilityId =>
                            typeof id === "string" && ABILITIES.includes(id as AbilityId)
                    )
                )
            ]
            return {
                ...state,
                autoSelectedTools: {
                    threadId: data.threadId,
                    requestId: typeof data.requestId === "string" ? data.requestId : undefined,
                    enabledTools
                }
            }
        }

        case "text-start": {
            const id = typeof chunk.id === "string" ? chunk.id : `text-${state.parts.length}`
            const existingIndex = state.textPartIndexById[id]
            if (existingIndex !== undefined) return state
            const parts = [
                ...state.parts,
                { type: "text" as const, text: "", state: "streaming" as const }
            ]
            return {
                ...state,
                parts,
                textPartIndexById: {
                    ...state.textPartIndexById,
                    [id]: parts.length - 1
                }
            }
        }

        case "text-delta": {
            const id = typeof chunk.id === "string" ? chunk.id : "default-text"
            const delta = typeof chunk.delta === "string" ? chunk.delta : ""
            if (!delta) return state
            const parts = [...state.parts]
            let index = state.textPartIndexById[id]
            let textPartIndexById = state.textPartIndexById
            if (index === undefined) {
                index = parts.length
                parts.push({ type: "text" as const, text: delta, state: "streaming" as const })
                textPartIndexById = { ...textPartIndexById, [id]: index }
            } else {
                const current = parts[index] as {
                    type: "text"
                    text: string
                    state?: "streaming" | "done"
                }
                parts[index] = {
                    ...current,
                    text: current.text + delta,
                    state: "streaming" as const
                }
            }
            return { ...state, parts, textPartIndexById }
        }

        case "text-end": {
            const id = typeof chunk.id === "string" ? chunk.id : "default-text"
            const index = state.textPartIndexById[id]
            if (index === undefined) return state
            const parts = [...state.parts]
            const current = parts[index] as {
                type: "text"
                text: string
                state?: "streaming" | "done"
            }
            parts[index] = { ...current, state: "done" as const }
            return { ...state, parts }
        }

        case "reasoning-start": {
            const id = typeof chunk.id === "string" ? chunk.id : `reasoning-${state.parts.length}`
            const existingIndex = state.reasoningPartIndexById[id]
            if (existingIndex !== undefined) return state
            const parts = [
                ...state.parts,
                { type: "reasoning" as const, text: "", state: "streaming" as const }
            ]
            return {
                ...state,
                parts,
                reasoningPartIndexById: {
                    ...state.reasoningPartIndexById,
                    [id]: parts.length - 1
                }
            }
        }

        case "reasoning-delta": {
            const id = typeof chunk.id === "string" ? chunk.id : "default-reasoning"
            const delta = typeof chunk.delta === "string" ? chunk.delta : ""
            if (!delta) return state
            const parts = [...state.parts]
            let index = state.reasoningPartIndexById[id]
            let reasoningPartIndexById = state.reasoningPartIndexById
            if (index === undefined) {
                index = parts.length
                parts.push({ type: "reasoning" as const, text: delta, state: "streaming" as const })
                reasoningPartIndexById = { ...reasoningPartIndexById, [id]: index }
            } else {
                const current = parts[index] as {
                    type: "reasoning"
                    text: string
                    state?: "streaming" | "done"
                }
                parts[index] = {
                    ...current,
                    text: current.text + delta,
                    state: "streaming" as const
                }
            }
            return { ...state, parts, reasoningPartIndexById }
        }

        case "reasoning-end": {
            const id = typeof chunk.id === "string" ? chunk.id : "default-reasoning"
            const index = state.reasoningPartIndexById[id]
            if (index === undefined) return state
            const parts = [...state.parts]
            const current = parts[index] as {
                type: "reasoning"
                text: string
                state?: "streaming" | "done"
            }
            parts[index] = { ...current, state: "done" as const }
            return { ...state, parts }
        }

        case "file": {
            if (typeof chunk.url !== "string" || typeof chunk.mediaType !== "string") return state
            return {
                ...state,
                parts: [
                    ...state.parts,
                    {
                        type: "file" as const,
                        mediaType: chunk.mediaType,
                        url: chunk.url,
                        ...(typeof chunk.filename === "string" ? { filename: chunk.filename } : {})
                    }
                ]
            }
        }

        case "source-url": {
            if (typeof chunk.sourceId !== "string" || typeof chunk.url !== "string") return state
            return {
                ...state,
                parts: [
                    ...state.parts,
                    {
                        type: "source-url" as const,
                        sourceId: chunk.sourceId,
                        url: chunk.url,
                        ...(typeof chunk.title === "string" ? { title: chunk.title } : {})
                    }
                ]
            }
        }

        case "source-document": {
            if (
                typeof chunk.sourceId !== "string" ||
                typeof chunk.mediaType !== "string" ||
                typeof chunk.title !== "string"
            ) {
                return state
            }
            return {
                ...state,
                parts: [
                    ...state.parts,
                    {
                        type: "source-document" as const,
                        sourceId: chunk.sourceId,
                        mediaType: chunk.mediaType,
                        title: chunk.title,
                        ...(typeof chunk.filename === "string" ? { filename: chunk.filename } : {})
                    }
                ]
            }
        }

        case "tool-input-start": {
            const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
            const toolName = typeof chunk.toolName === "string" ? chunk.toolName : ""
            if (!toolCallId || !toolName) return state
            if (state.toolPartIndexByCallId[toolCallId] !== undefined) return state
            const part = {
                type: `tool-${toolName}` as const,
                toolCallId,
                state: "input-streaming" as const,
                input: undefined
            } as unknown as ChatMessage["parts"][number]
            const parts = [...state.parts, part]
            return {
                ...state,
                parts,
                toolPartIndexByCallId: {
                    ...state.toolPartIndexByCallId,
                    [toolCallId]: parts.length - 1
                },
                toolRawInputByCallId: {
                    ...state.toolRawInputByCallId,
                    [toolCallId]: ""
                }
            }
        }

        case "tool-input-delta": {
            const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
            const delta = typeof chunk.inputTextDelta === "string" ? chunk.inputTextDelta : ""
            const index = state.toolPartIndexByCallId[toolCallId]
            if (!toolCallId || index === undefined || !delta) return state
            const nextRaw = (state.toolRawInputByCallId[toolCallId] ?? "") + delta
            return {
                ...state,
                toolRawInputByCallId: {
                    ...state.toolRawInputByCallId,
                    [toolCallId]: nextRaw
                }
            }
        }

        case "tool-input-available": {
            const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
            const toolName = typeof chunk.toolName === "string" ? chunk.toolName : ""
            if (!toolCallId || !toolName) return state
            const parts = [...state.parts]
            const existingIndex = state.toolPartIndexByCallId[toolCallId]
            const nextPart = {
                type: `tool-${toolName}` as const,
                toolCallId,
                state: "input-available" as const,
                input: chunk.input
            } as unknown as ChatMessage["parts"][number]
            if (existingIndex !== undefined) {
                parts[existingIndex] = nextPart
                return { ...state, parts }
            }
            parts.push(nextPart)
            return {
                ...state,
                parts,
                toolPartIndexByCallId: {
                    ...state.toolPartIndexByCallId,
                    [toolCallId]: parts.length - 1
                }
            }
        }

        case "tool-output-available": {
            const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
            const index = state.toolPartIndexByCallId[toolCallId]
            if (!toolCallId || index === undefined) return state
            const parts = [...state.parts]
            const current = parts[index] as Record<string, unknown>
            parts[index] = {
                ...current,
                state: "output-available",
                output: chunk.output
            } as unknown as ChatMessage["parts"][number]
            return { ...state, parts }
        }

        case "tool-output-error": {
            const toolCallId = typeof chunk.toolCallId === "string" ? chunk.toolCallId : ""
            const index = state.toolPartIndexByCallId[toolCallId]
            if (!toolCallId || index === undefined) return state
            const parts = [...state.parts]
            const current = parts[index] as Record<string, unknown>
            parts[index] = {
                ...current,
                state: "output-error",
                errorText: typeof chunk.errorText === "string" ? chunk.errorText : "Tool error"
            } as unknown as ChatMessage["parts"][number]
            return { ...state, parts }
        }

        case "error": {
            const errorText = typeof chunk.errorText === "string" ? chunk.errorText : ""
            const payload = parseStreamErrorPayload(errorText)
            return {
                ...state,
                parts: [
                    ...state.parts,
                    {
                        type: "data-context-error",
                        data: payload
                    } as unknown as ChatMessage["parts"][number]
                ]
            }
        }

        case "start-step":
            return {
                ...state,
                parts: [...state.parts, { type: "step-start" as const }]
            }

        case "finish": {
            const incomingMetadata =
                chunk.messageMetadata && typeof chunk.messageMetadata === "object"
                    ? (chunk.messageMetadata as ChatMessageMetadata)
                    : undefined
            const parts = state.parts.map((part) => {
                if (part.type === "text" || part.type === "reasoning") {
                    return { ...part, state: "done" as const }
                }
                return part
            })
            return {
                ...state,
                parts,
                metadata: incomingMetadata
                    ? { ...state.metadata, ...incomingMetadata }
                    : state.metadata,
                finished: true,
                finishReason:
                    typeof chunk.finishReason === "string" ? chunk.finishReason : undefined
            }
        }

        default:
            return state
    }
}

export const applyStreamChunks = (
    state: StreamAccumulatorState,
    chunks: ReadonlyArray<UIMessageChunk | Record<string, unknown>>
): StreamAccumulatorState => {
    let next = state
    const dirtyToolInputIds = new Set<string>()

    for (const chunk of chunks) {
        const record = chunk as Record<string, unknown>
        if (record.type === "tool-input-delta" && typeof record.toolCallId === "string") {
            dirtyToolInputIds.add(record.toolCallId)
        } else if (
            record.type === "tool-input-available" &&
            typeof record.toolCallId === "string"
        ) {
            dirtyToolInputIds.delete(record.toolCallId)
        }
        next = applyStreamChunk(next, chunk)
    }

    // Parse accumulated tool input JSON at most once per batch per tool call
    // instead of re-parsing the entire growing string on every delta.
    if (dirtyToolInputIds.size > 0) {
        let partsCopy: ChatMessage["parts"] | null = null
        for (const toolCallId of dirtyToolInputIds) {
            const index = next.toolPartIndexByCallId[toolCallId]
            const raw = next.toolRawInputByCallId[toolCallId]
            if (index === undefined || !raw) continue
            const parsed = parseToolInputBestEffort(raw)
            if (parsed === undefined) continue
            partsCopy ??= [...next.parts]
            const current = partsCopy[index] as Record<string, unknown>
            partsCopy[index] = {
                ...current,
                input: parsed
            } as unknown as ChatMessage["parts"][number]
        }
        if (partsCopy) {
            next = { ...next, parts: partsCopy }
        }
    }

    return next
}

export const accumulatorToChatMessage = (state: StreamAccumulatorState): ChatMessage => ({
    id: state.messageId,
    role: "assistant",
    parts: state.parts,
    metadata: Object.keys(state.metadata).length > 0 ? state.metadata : undefined
})

export const findActiveSmoothPartIndex = (parts: ChatMessage["parts"]): number => {
    for (let i = parts.length - 1; i >= 0; i--) {
        const part = parts[i]
        if (
            (part.type === "text" || part.type === "reasoning") &&
            "state" in part &&
            part.state === "streaming"
        ) {
            return i
        }
    }
    return -1
}

// Each frame reveals a share of the backlog, so the reveal never runs dry
// between batches. The window matches the server's flush interval; the share
// is exponential in frame time so 60Hz and 120Hz displays pace the same.
export const computeSmoothRevealLength = ({
    displayed,
    target,
    dtMs,
    catchUpWindowMs = STREAM_DELTA_FLUSH_INTERVAL_MS
}: {
    displayed: number
    target: number
    dtMs: number
    catchUpWindowMs?: number
}): number => {
    if (displayed >= target) return target
    const backlog = target - displayed
    const fraction = 1 - Math.exp(-dtMs / catchUpWindowMs)
    const step = Math.max(1, Math.ceil(backlog * fraction))
    return Math.min(target, displayed + step)
}

export const applySmoothPartReveal = (
    parts: ChatMessage["parts"],
    partIndex: number,
    displayedLength: number
): ChatMessage["parts"] => {
    if (partIndex < 0 || partIndex >= parts.length) return parts
    const part = parts[partIndex]
    if (part.type !== "text" && part.type !== "reasoning") return parts
    if (displayedLength >= part.text.length) return parts
    const sliced = [...parts]
    sliced[partIndex] = {
        ...part,
        text: part.text.slice(0, displayedLength)
    }
    return sliced
}
