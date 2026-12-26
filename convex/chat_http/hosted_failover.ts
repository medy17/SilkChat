import { readStatusCode } from "@/lib/provider-errors"
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider"
import { wrapLanguageModel } from "ai"

const OUT_OF_CREDITS = 402
const RATE_LIMITED = 429

const isExhausted = (error: unknown) => {
    const status = readStatusCode(error)
    return status === OUT_OF_CREDITS || status === RATE_LIMITED
}

/** Parts sent before the model has produced anything. */
const PREAMBLE_PARTS = new Set<LanguageModelV4StreamPart["type"]>([
    "stream-start",
    "response-metadata",
    "raw"
])

/**
 * Throws when hosted refuses inside the stream. OpenRouter sends its 200 as soon as a provider
 * accepts, so a 429 can still arrive as the first event. Otherwise returns the stream intact.
 */
const rejectRefusedStream = async (stream: ReadableStream<LanguageModelV4StreamPart>) => {
    const reader = stream.getReader()
    const preamble: LanguageModelV4StreamPart[] = []
    while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value.type === "error" && isExhausted(value.error)) {
            await reader.cancel().catch(() => {})
            throw value.error
        }
        preamble.push(value)
        if (!PREAMBLE_PARTS.has(value.type)) break
    }

    reader.releaseLock()
    return stream.pipeThrough(
        new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
            start(controller) {
                for (const part of preamble) controller.enqueue(part)
            }
        })
    )
}

/**
 * Runs a turn on the app's key and moves it to the user's as soon as hosted is out of credits or
 * rate limited. It only switches before the first response, so one reply never mixes keys, and
 * later steps stay on whichever key answered.
 */
export const withHostedFailover = (
    hosted: LanguageModelV4,
    /** Moves the usage reservation and returns the user's model, or null if they have none. */
    switchToUserKey: () => Promise<LanguageModelV4 | null>
): LanguageModelV4 => {
    let userModel: LanguageModelV4 | null = null
    let hostedAnswered = false

    return wrapLanguageModel({
        model: hosted,
        middleware: {
            specificationVersion: "v4",
            wrapStream: async ({ doStream, params }) => {
                if (userModel) return userModel.doStream(params)
                if (hostedAnswered) return doStream()
                try {
                    const result = await doStream()
                    const stream = await rejectRefusedStream(result.stream)
                    hostedAnswered = true
                    return { ...result, stream }
                } catch (error) {
                    if (!isExhausted(error)) throw error
                    userModel = await switchToUserKey()
                    if (!userModel) throw error
                    return userModel.doStream(params)
                }
            }
        }
    })
}
