import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { ChatMessage } from "@/lib/chat-store"
import {
    type AutoSelectedToolsEvent,
    type StreamAccumulatorState,
    accumulatorToChatMessage,
    applySmoothPartReveal,
    applyStreamChunks,
    computeSmoothRevealLength,
    createStreamAccumulator,
    findActiveSmoothPartIndex
} from "@/lib/stream-delta-reducer"
import { useQuery as useLiveQuery } from "convex/react"
import { useEffect, useMemo, useRef, useState } from "react"

// Advance the query cursor every few rows so old deltas are never re-read
// repeatedly, keeping total subscription bandwidth O(N) with a small constant.
const CURSOR_ADVANCE_BATCH_THRESHOLD = 6

// On initial refresh/late-join catch-up with a huge backlog, show it at once
// instead of replaying an entire essay character by character. Kept well above
// what one flush of a fast model carries (~400–800 chars at 250ms), so a new
// part's first batch still animates.
const LATE_JOIN_SNAP_CHARS = 1500

// Where the reveal of a newly streaming part starts.
const initialRevealLength = (targetLength: number) =>
    targetLength > LATE_JOIN_SNAP_CHARS || (typeof document !== "undefined" && document.hidden)
        ? targetLength
        : 0

type StreamDeltasResult = {
    liveMessage: ChatMessage | null
    assistantMessageId: string | undefined
    autoSelectedTools: AutoSelectedToolsEvent | undefined
    hasDeltas: boolean
    isStopped: boolean
    isFinished: boolean
}

export function useStreamDeltas({
    threadId,
    streamId,
    enabled = true
}: {
    threadId: string | undefined
    streamId: string | undefined
    enabled?: boolean
}): StreamDeltasResult {
    const activeStreamKey = enabled && threadId && streamId ? `${threadId}:${streamId}` : null
    const [cursorState, setCursorState] = useState<{
        streamKey: string | null
        afterSeq: number
    }>({
        streamKey: activeStreamKey,
        afterSeq: -1
    })

    const effectiveAfterSeq = cursorState.streamKey === activeStreamKey ? cursorState.afterSeq : -1

    const streamData = useLiveQuery(
        api.streams.getStreamDeltas,
        activeStreamKey && threadId && streamId
            ? {
                  threadId: threadId as Id<"threads">,
                  streamId: streamId as Id<"streams">,
                  afterSeq: effectiveAfterSeq
              }
            : "skip"
    )

    const accumulatorRef = useRef<{
        streamKey: string | null
        maxAppliedSeq: number
        state: StreamAccumulatorState
    }>({
        streamKey: activeStreamKey,
        maxAppliedSeq: -1,
        state: createStreamAccumulator()
    })

    // Preserve the latest non-undefined streamData for the active stream so
    // advancing `afterSeq` never briefly flickers isStopped/isFinished to false.
    const lastStreamDataRef = useRef<{
        streamKey: string | null
        data: typeof streamData
    }>({
        streamKey: activeStreamKey,
        data: undefined
    })

    if (accumulatorRef.current.streamKey !== activeStreamKey) {
        accumulatorRef.current = {
            streamKey: activeStreamKey,
            maxAppliedSeq: -1,
            state: createStreamAccumulator()
        }
    }

    if (lastStreamDataRef.current.streamKey !== activeStreamKey) {
        lastStreamDataRef.current = {
            streamKey: activeStreamKey,
            data: streamData
        }
    } else if (streamData !== undefined) {
        lastStreamDataRef.current.data = streamData
    }

    const effectiveStreamData =
        streamData !== undefined ? streamData : lastStreamDataRef.current.data

    const [, setRevision] = useState(0)

    useEffect(() => {
        if (cursorState.streamKey !== activeStreamKey) {
            setCursorState({ streamKey: activeStreamKey, afterSeq: -1 })
        }
    }, [activeStreamKey, cursorState.streamKey])

    useEffect(() => {
        if (!activeStreamKey || !streamData) return

        const acc = accumulatorRef.current
        if (acc.streamKey !== activeStreamKey) return

        let nextState = acc.state
        let nextMaxSeq = acc.maxAppliedSeq
        let changed = false

        if (streamData.assistantMessageId && !nextState.messageId) {
            nextState = { ...nextState, messageId: streamData.assistantMessageId }
            changed = true
        }

        // Reduce the whole window in one pass so partial tool input is parsed once
        // per window rather than once per row during catch-up.
        const windowChunks: Record<string, unknown>[] = []
        for (const delta of streamData.deltas) {
            if (delta.seq <= nextMaxSeq) continue
            try {
                const parsed = JSON.parse(delta.chunks) as unknown[]
                if (Array.isArray(parsed)) {
                    windowChunks.push(...(parsed as Record<string, unknown>[]))
                }
            } catch (error) {
                console.warn("[stream-deltas] Failed to parse delta batch", {
                    seq: delta.seq,
                    error
                })
            }
            nextMaxSeq = delta.seq
        }
        if (windowChunks.length > 0) {
            nextState = applyStreamChunks(nextState, windowChunks)
            changed = true
        }

        if (changed) {
            acc.state = nextState
            acc.maxAppliedSeq = nextMaxSeq
            setRevision((r) => r + 1)
        } else if (nextMaxSeq !== acc.maxAppliedSeq) {
            acc.maxAppliedSeq = nextMaxSeq
        }

        if (
            streamData.deltas.length >= CURSOR_ADVANCE_BATCH_THRESHOLD &&
            nextMaxSeq > effectiveAfterSeq
        ) {
            setCursorState({ streamKey: activeStreamKey, afterSeq: nextMaxSeq })
        }
    }, [activeStreamKey, effectiveAfterSeq, streamData])

    const acc = accumulatorRef.current
    const rawState = acc.streamKey === activeStreamKey ? acc.state : null
    const isStopped = Boolean(effectiveStreamData?.stopRequestedAt !== undefined)
    const isFinished = Boolean(effectiveStreamData?.finalizedAt !== undefined || rawState?.finished)

    // Smooth character reveal on the trailing actively streaming text/reasoning part
    // so delta batches (one per flush interval) render at a steady per-frame cadence
    // across all tabs.
    const smoothTargetIndex =
        rawState && !isFinished && !isStopped ? findActiveSmoothPartIndex(rawState.parts) : -1
    const smoothTargetPart = smoothTargetIndex >= 0 ? rawState?.parts[smoothTargetIndex] : undefined
    const smoothTargetLength =
        smoothTargetPart &&
        (smoothTargetPart.type === "text" || smoothTargetPart.type === "reasoning")
            ? smoothTargetPart.text.length
            : 0

    const [smoothState, setSmoothState] = useState<{
        streamKey: string | null
        partIndex: number
        displayed: number
    }>({
        streamKey: activeStreamKey,
        partIndex: -1,
        displayed: 0
    })

    const smoothRef = useRef(smoothState)
    smoothRef.current = smoothState

    useEffect(() => {
        if (!activeStreamKey || smoothTargetIndex < 0 || isFinished || isStopped) {
            if (
                smoothRef.current.partIndex !== -1 ||
                smoothRef.current.streamKey !== activeStreamKey
            ) {
                setSmoothState({ streamKey: activeStreamKey, partIndex: -1, displayed: 0 })
            }
            return
        }

        // If tab is backgrounded, snap immediately so switching back shows full text.
        if (typeof document !== "undefined" && document.hidden) {
            setSmoothState({
                streamKey: activeStreamKey,
                partIndex: smoothTargetIndex,
                displayed: smoothTargetLength
            })
            return
        }

        const isNewPart =
            smoothRef.current.streamKey !== activeStreamKey ||
            smoothRef.current.partIndex !== smoothTargetIndex
        const currentDisplayed = isNewPart
            ? initialRevealLength(smoothTargetLength)
            : smoothRef.current.displayed

        if (currentDisplayed >= smoothTargetLength) {
            if (isNewPart || smoothRef.current.displayed !== currentDisplayed) {
                setSmoothState({
                    streamKey: activeStreamKey,
                    partIndex: smoothTargetIndex,
                    displayed: currentDisplayed
                })
            }
            return
        }

        if (currentDisplayed >= smoothTargetLength) return

        let rafId = 0
        let lastFrameAt = performance.now()
        let displayed = currentDisplayed

        const tick = (now: number) => {
            const dtMs = Math.max(1, now - lastFrameAt)
            lastFrameAt = now
            displayed = computeSmoothRevealLength({
                displayed,
                target: smoothTargetLength,
                dtMs
            })
            setSmoothState({
                streamKey: activeStreamKey,
                partIndex: smoothTargetIndex,
                displayed
            })
            if (displayed < smoothTargetLength) {
                rafId = requestAnimationFrame(tick)
            }
        }

        rafId = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(rafId)
    }, [activeStreamKey, smoothTargetIndex, smoothTargetLength, isFinished, isStopped])

    const liveMessage = useMemo<ChatMessage | null>(() => {
        if (!activeStreamKey || !rawState || !rawState.messageId) return null
        const hasVisible = rawState.parts.length > 0 || Object.keys(rawState.metadata).length > 0
        if (!hasVisible) return null

        const base = accumulatorToChatMessage(rawState)
        if (smoothTargetIndex < 0 || isFinished || isStopped) return base

        // A part the reveal effect hasn't picked up yet renders at its starting
        // point, not in full. Effects run after paint, so otherwise the first
        // batch of every new part flashes in whole, vanishes, then types out.
        const displayed =
            smoothState.streamKey === activeStreamKey && smoothState.partIndex === smoothTargetIndex
                ? smoothState.displayed
                : initialRevealLength(smoothTargetLength)
        if (displayed < smoothTargetLength) {
            return {
                ...base,
                parts: applySmoothPartReveal(base.parts, smoothTargetIndex, displayed)
            }
        }
        return base
    }, [
        activeStreamKey,
        rawState,
        smoothTargetIndex,
        smoothTargetLength,
        isFinished,
        isStopped,
        smoothState
    ])

    return {
        liveMessage,
        assistantMessageId: rawState?.messageId || effectiveStreamData?.assistantMessageId,
        autoSelectedTools: rawState?.autoSelectedTools,
        hasDeltas: Boolean(
            activeStreamKey && (acc.maxAppliedSeq >= 0 || (rawState && rawState.parts.length > 0))
        ),
        isStopped,
        isFinished
    }
}
