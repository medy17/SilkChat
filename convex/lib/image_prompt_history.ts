import type { ModelMessage } from "ai"
import {
    DEFAULT_HOSTED_CONTEXT_MAX_INPUT_TOKENS,
    estimateModelMessagesTokens
} from "./context_limits"
import { buildRecomposeUserPrompt } from "./image_prompt_remix"
import type { ImagePromptRange } from "./image_prompt_spans"

export type PromptChange = {
    prompt: string
    instruction: string
    selection?: ImagePromptRange
}
// A turn that only left a note (a question) has the prompt itself as its result.
export type PromptTurn = PromptChange & { result: string; note?: string }

export const isPromptHistoryTooLong = (history: PromptTurn[]) =>
    estimateModelMessagesTokens(recomposeMessages(history)) >
    DEFAULT_HOSTED_CONTEXT_MAX_INPUT_TOKENS

// Dropping old turns costs their context and a full cache write, so it only happens at the token
// limit, and by half so the prefix can grow again.
export const appendPromptTurn = (history: PromptTurn[], turn: PromptTurn) => {
    let next = [...history, turn]
    while (next.length > 1 && isPromptHistoryTooLong(next)) {
        next = next.slice(Math.ceil(next.length / 2))
    }
    return next
}

export const needsContinuityCheck = (history: PromptTurn[], prompt: string) =>
    history.length > 0 && history.at(-1)?.result !== prompt

// Trial cutoff for the probability of continuity. Missing answers keep the conversation.
export const shouldResetHistory = (probability?: number) =>
    probability !== undefined && probability < 0.55

export const recomposeMessages = (history: PromptTurn[], current?: PromptChange) => {
    const messages: ModelMessage[] = []
    let completeResult: string | undefined
    const addRequest = ({ prompt, instruction, selection }: PromptChange) => {
        const content =
            !selection && completeResult === prompt
                ? `Change: ${instruction}`
                : buildRecomposeUserPrompt(prompt, instruction, selection ?? null)
        messages.push({ role: "user", content })
    }
    for (const turn of history) {
        addRequest(turn)
        const { prompt, selection, result, note = "" } = turn
        // Scoped replies contain only the replacement. Supply the full document next turn.
        const reply =
            result === prompt
                ? null
                : selection
                  ? result.slice(selection.from, result.length - (prompt.length - selection.to))
                  : result
        messages.push({ role: "assistant", content: JSON.stringify({ prompt: reply, note }) })
        completeResult = selection ? undefined : result
    }
    if (current) addRequest(current)
    return messages
}
