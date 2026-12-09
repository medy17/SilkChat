import { getMessageReasoningDetails } from "@/lib/message-reasoning"
import { SEND_SCROLL_CONFIG } from "@/lib/send-scroll-animation"
import type { UIMessage } from "ai"

export const CHAT_SCROLL_CONFIG = {
    // Target open space beneath a newly sent user message in a long thread.
    // Mirrors the previous min(24rem, 50dvh) feel without overflowing short/new threads.
    desiredResponseSpaceMaxPx: 384,
    desiredResponseSpaceViewportFraction: 0.5,
    // Minimum room below a very tall user message so the typing indicator is visible above the composer.
    minVisibleLoaderPx: 48,
    // Keeps a sent user bubble below the floating header and matches message #1's resting top
    // (pt-6 = 24px + mt-12 = 48px), so a new thread never scrolls up unnecessarily.
    sendTopAnchorGapPx: 72,
    // Gap left below the floating header (--app-header-height = 4rem / 64px) above the AI
    // response when auto-scroll reaches the top of the viewport and stops.
    streamingAnchorHeaderGapPx: 16,
    streamingAnchorTopGapPx: 80,
    // Sub-pixel tolerance to avoid jitter from fractional layout rects.
    scrollThresholdPx: 1
} as const

export type ChatScrollConfig = typeof CHAT_SCROLL_CONFIG

export type SendScrollGeometry = {
    viewportHeight: number
    trailingHeight: number
    userMessageTop: number
    userMessageBottom: number
    currentScrollTop: number
    streamingAnchorTopGapPx?: number
}

export type SendScrollPlan = {
    targetScrollTop: number
    reservedResponseSpacePx: number
    maxResponseAnchorScrollTop: number
    shouldScroll: boolean
}

export const getDesiredResponseSpacePx = (
    viewportHeight: number,
    config: ChatScrollConfig = CHAT_SCROLL_CONFIG
) =>
    Math.max(
        0,
        Math.min(
            config.desiredResponseSpaceMaxPx,
            viewportHeight * config.desiredResponseSpaceViewportFraction
        )
    )

/**
 * Computes whether sending a message needs to scroll the thread up (and how much temporary
 * response space is needed beneath the message so that scroll can happen).
 *
 * A new or short thread where the user's message already sits comfortably near the top with
 * open viewport space beneath it returns `shouldScroll: false` and `reservedResponseSpacePx: 0`.
 * Once the thread is long enough that the sent message would sit near/below the bottom of the
 * viewport, it opens room beneath the message without shoving the user's bubble above the top
 * anchor (unless the message itself is taller than the viewport).
 */
export const computeSendScrollPlan = (
    {
        viewportHeight,
        trailingHeight,
        userMessageTop,
        userMessageBottom,
        currentScrollTop,
        streamingAnchorTopGapPx = CHAT_SCROLL_CONFIG.streamingAnchorTopGapPx
    }: SendScrollGeometry,
    config: ChatScrollConfig = CHAT_SCROLL_CONFIG
): SendScrollPlan => {
    const resolvedStreamingTopGapPx = streamingAnchorTopGapPx ?? config.streamingAnchorTopGapPx
    const maxResponseAnchorScrollTop = Math.max(0, userMessageBottom - resolvedStreamingTopGapPx)
    if (viewportHeight <= 0) {
        return {
            targetScrollTop: 0,
            reservedResponseSpacePx: 0,
            maxResponseAnchorScrollTop,
            shouldScroll: false
        }
    }

    const desiredResponseSpacePx = getDesiredResponseSpacePx(viewportHeight, config)

    // Minimum scroll needed just to keep the bottom of the sent message + typing loader visible
    // above the composer (only positive when the message itself overflows or sits past the bottom).
    const minScrollToRevealMessageAndLoader = Math.max(
        0,
        userMessageBottom + config.minVisibleLoaderPx + trailingHeight - viewportHeight
    )

    // Highest scrollTop that keeps the user bubble at or below sendTopAnchorGapPx.
    // On message #1 of a new thread, userMessageTop === 72px so topAnchorCap === 0.
    const topAnchorCap = Math.max(0, userMessageTop - config.sendTopAnchorGapPx)

    // ScrollTop that would leave desiredResponseSpacePx beneath the user message above the composer.
    const desiredScrollTop = Math.max(
        0,
        userMessageBottom + desiredResponseSpacePx + trailingHeight - viewportHeight
    )

    const allowedSendMaxScrollTop = Math.min(
        maxResponseAnchorScrollTop,
        Math.max(topAnchorCap, minScrollToRevealMessageAndLoader)
    )

    const targetScrollTop = Math.max(0, Math.min(desiredScrollTop, allowedSendMaxScrollTop))

    // Only reserve response min-height when we actually need extra scrollable height below the
    // user message to reach targetScrollTop.
    const reservedResponseSpacePx =
        targetScrollTop > 0
            ? Math.max(
                  0,
                  Math.ceil(targetScrollTop + viewportHeight - userMessageBottom - trailingHeight)
              )
            : 0

    const shouldScroll =
        targetScrollTop > currentScrollTop + SEND_SCROLL_CONFIG.minAnimatedDistancePx

    return {
        targetScrollTop,
        reservedResponseSpacePx,
        maxResponseAnchorScrollTop,
        shouldScroll
    }
}

/**
 * Computes the minimum response-slot height needed to keep a user message visually pinned at
 * its current viewport offset when its existing assistant response (and any later messages)
 * are removed for a retry or edit-and-retry.
 */
export const computeRetryPinSpacePx = ({
    currentScrollTop,
    viewportHeight,
    trailingHeight,
    userMessageBottom
}: {
    currentScrollTop: number
    viewportHeight: number
    trailingHeight: number
    userMessageBottom: number
}) => {
    if (currentScrollTop <= 0 || viewportHeight <= 0) {
        return 0
    }

    return Math.max(
        0,
        Math.ceil(currentScrollTop + viewportHeight - userMessageBottom - trailingHeight)
    )
}

export type ResponseAutoScrollMode = "idle" | "armed" | "following" | "stopped"

export type ResponseAutoScrollSample = {
    currentScrollTop: number
    responseTop: number
    responseBottom: number
    viewportHeight: number
    trailingHeight: number
    streamingAnchorTopGapPx?: number
}

export type ResponseAutoScrollStep = {
    nextScrollTop: number | null
    reachedTopLimit: boolean
    mode: ResponseAutoScrollMode
}

/**
 * Separate state machine for auto-scrolling a streaming AI response:
 * - Does nothing while the response still fits within the available space beneath the user's
 *   most recent message at the current scroll position.
 * - Starts scrolling down if and only if the response begins exceeding that available space.
 * - Never scrolls backwards.
 * - Stops permanently for that response once the top of the response reaches the top of the
 *   viewport, or the moment the user interrupts.
 */
export const createResponseAutoScrollController = (
    config: ChatScrollConfig = CHAT_SCROLL_CONFIG
) => {
    let mode: ResponseAutoScrollMode = "idle"

    const getMode = () => mode

    const arm = () => {
        mode = "armed"
        return mode
    }

    const interrupt = () => {
        if (mode === "armed" || mode === "following") {
            mode = "stopped"
        }
        return mode
    }

    const stop = () => {
        mode = "stopped"
        return mode
    }

    const reset = () => {
        mode = "idle"
        return mode
    }

    const step = ({
        currentScrollTop,
        responseTop,
        responseBottom,
        viewportHeight,
        trailingHeight,
        streamingAnchorTopGapPx
    }: ResponseAutoScrollSample): ResponseAutoScrollStep => {
        if (mode !== "armed" && mode !== "following") {
            return { nextScrollTop: null, reachedTopLimit: false, mode }
        }
        if (viewportHeight <= 0) {
            return { nextScrollTop: null, reachedTopLimit: false, mode }
        }

        const topGapPx = streamingAnchorTopGapPx ?? config.streamingAnchorTopGapPx
        const maxResponseScrollTop = Math.max(0, responseTop - topGapPx)
        const requiredScrollTop = Math.max(0, responseBottom + trailingHeight - viewportHeight)

        // Already at or past the top-of-viewport anchor: stop and let the user continue on their own.
        if (currentScrollTop >= maxResponseScrollTop - config.scrollThresholdPx) {
            mode = "stopped"
            return { nextScrollTop: null, reachedTopLimit: true, mode }
        }

        // Response still fits in the space allowed beneath the user's message at currentScrollTop.
        if (requiredScrollTop <= currentScrollTop + config.scrollThresholdPx) {
            return { nextScrollTop: null, reachedTopLimit: false, mode }
        }

        mode = "following"

        if (requiredScrollTop >= maxResponseScrollTop - config.scrollThresholdPx) {
            mode = "stopped"
            return {
                nextScrollTop: maxResponseScrollTop,
                reachedTopLimit: true,
                mode
            }
        }

        return {
            nextScrollTop: requiredScrollTop,
            reachedTopLimit: false,
            mode
        }
    }

    return { getMode, arm, interrupt, stop, reset, step }
}

/**
 * Determines whether a non-send turn (retry, edit-and-retry, or remote tab stream) should arm
 * response auto-scroll based on whether the response area beneath the latest user message is
 * currently in view and above the top-of-viewport stop line.
 */
export const canArmForVisibleResponse = (
    {
        currentScrollTop,
        responseTop,
        viewportHeight,
        streamingAnchorTopGapPx
    }: {
        currentScrollTop: number
        responseTop: number
        viewportHeight: number
        streamingAnchorTopGapPx?: number
    },
    config: ChatScrollConfig = CHAT_SCROLL_CONFIG
) => {
    if (viewportHeight <= 0) return false
    const topGapPx = streamingAnchorTopGapPx ?? config.streamingAnchorTopGapPx
    const maxResponseScrollTop = Math.max(0, responseTop - topGapPx)
    if (currentScrollTop >= maxResponseScrollTop - config.scrollThresholdPx) {
        return false
    }
    // Response start must be within (or just below) the current viewport so we never yank a
    // reader who is scrolled far up reading earlier history.
    return responseTop <= currentScrollTop + viewportHeight + 64
}

const SCROLL_INTERRUPTION_KEYS = new Set([
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Home",
    "End",
    " "
])

export const isScrollInterruptionKey = (key: string) => SCROLL_INTERRUPTION_KEYS.has(key)

/**
 * Returns true when a thread key change is simply a brand-new draft thread adopting its newly
 * persisted ID after the first message was sent (so we must preserve in-flight send scroll,
 * reserved space, and response auto-scroll state instead of resetting and jumping to bottom).
 */
export const isAdoptedNewThreadTransition = ({
    previousThreadId,
    nextThreadId,
    lastSentUserMessageId,
    currentLastUserMessageId
}: {
    previousThreadId: string | undefined
    nextThreadId: string | undefined
    lastSentUserMessageId: string | undefined
    currentLastUserMessageId: string | undefined
}) =>
    previousThreadId === undefined &&
    Boolean(nextThreadId) &&
    Boolean(lastSentUserMessageId) &&
    lastSentUserMessageId === currentLastUserMessageId

const hasVisibleAssistantContent = (message: UIMessage | undefined) => {
    if (message?.role !== "assistant" || !message.parts?.length) {
        return false
    }

    const reasoning = getMessageReasoningDetails(message)

    return message.parts.some((part) => {
        switch (part.type) {
            case "text":
                return part.text.trim() !== ""
            case "reasoning":
                return Boolean(reasoning)
            case "file":
            case "dynamic-tool":
            case "data-context-error":
                return true
            default:
                return part.type.startsWith("tool-")
        }
    })
}

export type ProgrammaticScrollRange = {
    from: number
    target: number
    at: number
}

/**
 * Distinguishes browser scroll events produced by our own programmatic auto-scroll or by
 * layout shrinkage clamping scrollTop (e.g. a live tool card collapsing when its step finishes)
 * from genuine reader-initiated scrolling.
 */
export const classifyScrollEvent = ({
    offset,
    previousOffset,
    maxScrollTop,
    distanceFromBottom,
    previousDistanceFromBottom,
    now,
    programmatic,
    programmaticWindowMs,
    bottomThresholdPx,
    scrollThresholdPx = CHAT_SCROLL_CONFIG.scrollThresholdPx
}: {
    offset: number
    previousOffset: number | null
    maxScrollTop: number
    distanceFromBottom?: number
    previousDistanceFromBottom?: number | null
    now: number
    programmatic: ProgrammaticScrollRange | null
    programmaticWindowMs: number
    bottomThresholdPx: number
    scrollThresholdPx?: number
}) => {
    const withinProgrammaticWindow =
        programmatic !== null && now - programmatic.at <= programmaticWindowMs
    const isProgrammatic =
        withinProgrammaticWindow &&
        offset >= Math.min(programmatic.from, programmatic.target) - bottomThresholdPx &&
        offset <= Math.max(programmatic.from, programmatic.target) + bottomThresholdPx
    const reachedProgrammaticTarget =
        isProgrammatic && Math.abs(offset - programmatic.target) <= bottomThresholdPx

    const isLayoutShrinkClamp =
        previousOffset !== null &&
        offset < previousOffset &&
        Math.abs(offset - maxScrollTop) <= bottomThresholdPx &&
        previousOffset >= maxScrollTop - scrollThresholdPx

    // Virtua shifts scrollTop by the same delta as scrollHeight when an offscreen row above
    // the viewport resizes (e.g. a late-loading image), leaving distanceFromBottom unchanged.
    const isAnchorCompensation =
        previousOffset !== null &&
        offset !== previousOffset &&
        distanceFromBottom !== undefined &&
        previousDistanceFromBottom !== undefined &&
        previousDistanceFromBottom !== null &&
        Math.abs(distanceFromBottom - previousDistanceFromBottom) <= scrollThresholdPx

    const isUserScroll =
        !isProgrammatic &&
        !isLayoutShrinkClamp &&
        !isAnchorCompensation &&
        previousOffset !== null &&
        Math.abs(offset - previousOffset) > scrollThresholdPx

    return {
        isProgrammatic,
        reachedProgrammaticTarget,
        isLayoutShrinkClamp,
        isAnchorCompensation,
        isUserScroll
    }
}

export const shouldShowTypingLoader = ({
    messages,
    status
}: {
    messages: UIMessage[]
    status: string
}) => {
    const lastMessage = messages[messages.length - 1]

    if (lastMessage?.role !== "assistant") {
        return status === "submitted" || status === "streaming"
    }

    if (status !== "submitted" && status !== "streaming") {
        return false
    }

    return !hasVisibleAssistantContent(lastMessage)
}
