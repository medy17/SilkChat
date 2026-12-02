import { api } from "@/convex/_generated/api"
import {
    IMAGE_PROMPT_HIGHLIGHT_MIN_CHARS,
    type PromptHighlightSpan,
    isPromptHighlightCategory,
    remapSpansAcrossWhitespace,
    sameIgnoringWhitespace
} from "@/convex/lib/image_prompt_highlights"
import { createPersistedLru } from "@/lib/persisted-lru"
import { useAction } from "convex/react"
import { useEffect, useRef, useState } from "react"

// Idle time before tagging. Each time typing resumes while a tagging call is still running
// (its result arrives already stale), the wait grows, up to the cap. A result that lands on the
// current prompt brings it back down.
const HIGHLIGHT_IDLE_MS = 1_000
const HIGHLIGHT_IDLE_MAX_MS = 2_500
const HIGHLIGHT_IDLE_GROWTH = 1.5
// After the usage limit pauses tagging, typing stops asking again for this long.
const PAUSED_RETRY_MS = 60_000
const NO_SPANS: PromptHighlightSpan[] = []

// Keyed by exact prompt text. The version changes whenever the tagger's output changes meaning.
const promptHighlightCache = createPersistedLru(
    "image-prompt-highlights:v3",
    100,
    (value): value is PromptHighlightSpan[] =>
        Array.isArray(value) &&
        value.every(
            (span) =>
                span !== null &&
                typeof span === "object" &&
                Number.isInteger(span.from) &&
                Number.isInteger(span.to) &&
                typeof span.text === "string" &&
                isPromptHighlightCategory(span.category)
        )
)

const readCachedSpans = (prompt: string) => promptHighlightCache.get(prompt)

const writeCachedSpans = (prompt: string, spans: PromptHighlightSpan[]) =>
    promptHighlightCache.set(prompt, spans)

// After an edit whose spans are already known (a remix swap), records them for the new text so
// it is not tagged again.
export const primeImagePromptHighlightCache = (
    prompt: string,
    spans: readonly PromptHighlightSpan[]
) => {
    if (prompt.trim().length >= IMAGE_PROMPT_HIGHLIGHT_MIN_CHARS)
        writeCachedSpans(prompt, [...spans])
}

export type ImagePromptHighlightsState = {
    spans: PromptHighlightSpan[]
    isAnalyzing: boolean
    // Why tagging is paused, such as the usage limit. Cleared by the next tagged prompt.
    notice: string | null
}

export const useImagePromptHighlights = ({
    prompt,
    enabled
}: {
    prompt: string
    enabled: boolean
}): ImagePromptHighlightsState => {
    const highlightPrompt = useAction(api.image_prompt_tools_node.highlightImagePrompt)
    const [spans, setSpans] = useState<PromptHighlightSpan[]>(NO_SPANS)
    const [isAnalyzing, setIsAnalyzing] = useState(false)
    const [notice, setNotice] = useState<string | null>(null)
    const requestIdRef = useRef(0)
    const pausedUntilRef = useRef(0)
    const idleMsRef = useRef(HIGHLIGHT_IDLE_MS)
    // The prompt a tagging call is running for, until typing interrupts it or it returns.
    const inFlightPromptRef = useRef<string | null>(null)
    // The prompt the current spans were tagged for. A whitespace-only change moves them across
    // instead of tagging again.
    const taggedRef = useRef<{ prompt: string; spans: PromptHighlightSpan[] } | null>(null)
    const latestPromptRef = useRef(prompt)
    latestPromptRef.current = prompt

    useEffect(() => {
        const showSpans = (forPrompt: string, next: PromptHighlightSpan[]) => {
            taggedRef.current = { prompt: forPrompt, spans: next }
            setSpans(next)
        }

        const inFlight = inFlightPromptRef.current
        if (inFlight !== null && !sameIgnoringWhitespace(inFlight, prompt)) {
            // Counted once per call, however many keystrokes follow.
            inFlightPromptRef.current = null
            idleMsRef.current = Math.min(
                idleMsRef.current * HIGHLIGHT_IDLE_GROWTH,
                HIGHLIGHT_IDLE_MAX_MS
            )
        }

        if (!enabled || prompt.trim().length < IMAGE_PROMPT_HIGHLIGHT_MIN_CHARS) {
            requestIdRef.current += 1
            taggedRef.current = null
            setSpans(NO_SPANS)
            setIsAnalyzing(false)
            return
        }

        const cached = readCachedSpans(prompt)
        if (cached) {
            requestIdRef.current += 1
            // A fresh array, so returning to a cached prompt (e.g. undoing a remix that
            // cleared the editor's spans) re-applies its highlights.
            showSpans(prompt, [...cached])
            setIsAnalyzing(false)
            return
        }

        // Only whitespace changed since the last tagging: its spans move across. Set again
        // rather than trusting the editor's mapping, which an edit-and-revert can shrink.
        const tagged = taggedRef.current
        const respaced = tagged && remapSpansAcrossWhitespace(tagged.spans, tagged.prompt, prompt)
        if (respaced) {
            requestIdRef.current += 1
            showSpans(prompt, respaced)
            setIsAnalyzing(false)
            return
        }

        // Only whitespace changed since the running call started: its result moves across when
        // it lands, so nothing new is sent.
        if (inFlight !== null && sameIgnoringWhitespace(inFlight, prompt)) return

        // Paused by the usage limit: the editor keeps its mapped highlights and the notice.
        if (Date.now() < pausedUntilRef.current) {
            requestIdRef.current += 1
            setIsAnalyzing(false)
            return
        }

        const requestId = ++requestIdRef.current
        const timer = window.setTimeout(() => {
            setIsAnalyzing(true)
            inFlightPromptRef.current = prompt
            void highlightPrompt({ prompt })
                .then((result) => {
                    const latest = latestPromptRef.current
                    // A stale result is still right for its own text: kept for undo.
                    if (
                        requestId !== requestIdRef.current ||
                        !sameIgnoringWhitespace(latest, prompt)
                    ) {
                        if (result.modelId !== null) writeCachedSpans(prompt, result.spans)
                        return
                    }
                    // Every model failed: keep the editor's mapped highlights and leave the
                    // prompt uncached so the next pause retries.
                    if (result.modelId === null) {
                        setNotice(result.notice ?? null)
                        if (result.notice) pausedUntilRef.current = Date.now() + PAUSED_RETRY_MS
                        return
                    }
                    writeCachedSpans(prompt, result.spans)
                    // Spaces typed while it ran: the spans move onto the text as it is now.
                    showSpans(
                        latest,
                        remapSpansAcrossWhitespace(result.spans, prompt, latest) ?? result.spans
                    )
                    setNotice(null)
                    pausedUntilRef.current = 0
                    idleMsRef.current = HIGHLIGHT_IDLE_MS
                })
                .catch((error) => {
                    // The editor keeps its mapped highlights; the next pause retries.
                    if (requestId !== requestIdRef.current) return
                    console.warn("[image-prompt-highlights] Tagging failed:", error)
                })
                .finally(() => {
                    if (inFlightPromptRef.current === prompt) inFlightPromptRef.current = null
                    if (requestId === requestIdRef.current) {
                        setIsAnalyzing(false)
                    }
                })
        }, idleMsRef.current)

        return () => {
            window.clearTimeout(timer)
        }
    }, [enabled, highlightPrompt, prompt])

    return { spans, isAnalyzing, notice: enabled ? notice : null }
}
