import type { UIMessage } from "ai"
import { describe, expect, it } from "vitest"
import {
    CHAT_SCROLL_CONFIG,
    canArmForVisibleResponse,
    classifyScrollEvent,
    computeRetryPinSpacePx,
    computeSendScrollPlan,
    createResponseAutoScrollController,
    isAdoptedNewThreadTransition,
    isScrollInterruptionKey,
    shouldShowTypingLoader
} from "../../src/lib/chat-scroll"

const createMessage = (
    id: string,
    role: "user" | "assistant",
    parts: UIMessage["parts"] = []
): UIMessage => ({ id, role, parts })

describe("computeSendScrollPlan", () => {
    it("does not scroll or reserve extra space on a new thread with a normal message", () => {
        // Laptop viewport (700px) where an unconditional 50dvh spacer previously overflowed.
        const plan = computeSendScrollPlan({
            viewportHeight: 700,
            trailingHeight: 188,
            userMessageTop: 72,
            userMessageBottom: 176,
            currentScrollTop: 0
        })

        expect(plan.shouldScroll).toBe(false)
        expect(plan.targetScrollTop).toBe(0)
        expect(plan.reservedResponseSpacePx).toBe(0)
    })

    it("does not scroll a multi-line first message that still fits comfortably on screen", () => {
        const plan = computeSendScrollPlan({
            viewportHeight: 700,
            trailingHeight: 188,
            userMessageTop: 72,
            userMessageBottom: 320,
            currentScrollTop: 0
        })

        expect(plan.shouldScroll).toBe(false)
        expect(plan.targetScrollTop).toBe(0)
        expect(plan.reservedResponseSpacePx).toBe(0)
    })

    it("scrolls a very tall first message just enough to reveal its bottom and loader", () => {
        const plan = computeSendScrollPlan({
            viewportHeight: 700,
            trailingHeight: 188,
            userMessageTop: 72,
            userMessageBottom: 832,
            currentScrollTop: 0
        })

        expect(plan.shouldScroll).toBe(true)
        expect(plan.targetScrollTop).toBe(368)
        expect(plan.reservedResponseSpacePx).toBe(CHAT_SCROLL_CONFIG.minVisibleLoaderPx)
    })

    it("does not scroll a short multi-message thread that still has full response space beneath it", () => {
        const plan = computeSendScrollPlan({
            viewportHeight: 900,
            trailingHeight: 188,
            userMessageTop: 220,
            userMessageBottom: 300,
            currentScrollTop: 0
        })

        expect(plan.shouldScroll).toBe(false)
        expect(plan.targetScrollTop).toBe(0)
        expect(plan.reservedResponseSpacePx).toBe(0)
    })

    it("scrolls up and reserves response space once the thread gets long enough to need it", () => {
        const plan = computeSendScrollPlan({
            viewportHeight: 800,
            trailingHeight: 188,
            userMessageTop: 2548,
            userMessageBottom: 2660,
            currentScrollTop: 1800
        })

        expect(plan.shouldScroll).toBe(true)
        expect(plan.targetScrollTop).toBe(2432)
        expect(plan.reservedResponseSpacePx).toBe(384)
        // Sent bubble stays below the top anchor (2548 - 2432 = 116 >= 72).
        expect(2548 - plan.targetScrollTop).toBeGreaterThanOrEqual(
            CHAT_SCROLL_CONFIG.sendTopAnchorGapPx
        )
    })

    it("caps send scroll on short viewports so the sent user bubble stays below the top anchor", () => {
        const plan = computeSendScrollPlan({
            viewportHeight: 520,
            trailingHeight: 140,
            userMessageTop: 2000,
            userMessageBottom: 2200,
            currentScrollTop: 1600
        })

        expect(plan.shouldScroll).toBe(true)
        expect(plan.targetScrollTop).toBe(2000 - CHAT_SCROLL_CONFIG.sendTopAnchorGapPx)
        expect(plan.reservedResponseSpacePx).toBe(108)
    })
})

describe("createResponseAutoScrollController", () => {
    it("waits until the AI response exceeds the available space beneath the user message", () => {
        const controller = createResponseAutoScrollController()
        controller.arm()

        // New thread at scrollTop = 0, user message ends at 200, viewport = 800, trailing = 188.
        // Available response space before overflow = 800 - 188 - 200 = 412px (bottom <= 612).
        expect(
            controller.step({
                currentScrollTop: 0,
                responseTop: 200,
                responseBottom: 320,
                viewportHeight: 800,
                trailingHeight: 188
            })
        ).toEqual({ nextScrollTop: null, reachedTopLimit: false, mode: "armed" })

        expect(
            controller.step({
                currentScrollTop: 0,
                responseTop: 200,
                responseBottom: 612,
                viewportHeight: 800,
                trailingHeight: 188
            })
        ).toEqual({ nextScrollTop: null, reachedTopLimit: false, mode: "armed" })

        // Response exceeds available space by 28px -> begins auto-scrolling.
        expect(
            controller.step({
                currentScrollTop: 0,
                responseTop: 200,
                responseBottom: 640,
                viewportHeight: 800,
                trailingHeight: 188
            })
        ).toEqual({ nextScrollTop: 28, reachedTopLimit: false, mode: "following" })
    })

    it("stops once the top of the AI response clears the floating header at the top of the viewport", () => {
        const controller = createResponseAutoScrollController()
        controller.arm()

        // Clears --app-header-height (64px) + 16px breathing room = 80px.
        const maxResponseScrollTop = 200 - CHAT_SCROLL_CONFIG.streamingAnchorTopGapPx // 120
        expect(maxResponseScrollTop).toBe(120)

        // Mid-stream scroll
        const mid = controller.step({
            currentScrollTop: 28,
            responseTop: 200,
            responseBottom: 700,
            viewportHeight: 800,
            trailingHeight: 188
        })
        expect(mid).toEqual({ nextScrollTop: 88, reachedTopLimit: false, mode: "following" })

        // Exceeds top-of-viewport anchor -> clamps to maxResponseScrollTop and stops permanently.
        const capped = controller.step({
            currentScrollTop: 88,
            responseTop: 200,
            responseBottom: 950,
            viewportHeight: 800,
            trailingHeight: 188
        })
        expect(capped).toEqual({
            nextScrollTop: maxResponseScrollTop,
            reachedTopLimit: true,
            mode: "stopped"
        })

        // Further streaming tokens do not scroll at all.
        expect(
            controller.step({
                currentScrollTop: maxResponseScrollTop,
                responseTop: 200,
                responseBottom: 1400,
                viewportHeight: 800,
                trailingHeight: 188
            })
        ).toEqual({ nextScrollTop: null, reachedTopLimit: false, mode: "stopped" })
    })

    it("stops permanently for that response on user interruption and resumes only on a new arm", () => {
        const controller = createResponseAutoScrollController()
        controller.arm()

        // Following begins.
        expect(
            controller.step({
                currentScrollTop: 2432,
                responseTop: 2660,
                responseBottom: 3100,
                viewportHeight: 800,
                trailingHeight: 188
            }).nextScrollTop
        ).toBe(2488)

        // User interrupts (e.g. wheel/touch/scrollbar).
        controller.interrupt()

        // Even as the response grows further, auto-scroll stays off for this response.
        expect(
            controller.step({
                currentScrollTop: 2400,
                responseTop: 2660,
                responseBottom: 3400,
                viewportHeight: 800,
                trailingHeight: 188
            })
        ).toEqual({ nextScrollTop: null, reachedTopLimit: false, mode: "stopped" })

        // Next response re-arms cleanly.
        controller.arm()
        expect(
            controller.step({
                currentScrollTop: 3200,
                responseTop: 3500,
                responseBottom: 3900,
                viewportHeight: 800,
                trailingHeight: 188
            }).nextScrollTop
        ).toBe(3288)
    })

    it("never scrolls backwards when currentScrollTop is already past requiredScrollTop", () => {
        const controller = createResponseAutoScrollController()
        controller.arm()

        const step = controller.step({
            currentScrollTop: 2432,
            responseTop: 2660,
            responseBottom: 2700,
            viewportHeight: 800,
            trailingHeight: 188
        })
        expect(step).toEqual({ nextScrollTop: null, reachedTopLimit: false, mode: "armed" })
    })

    it("does not move from idle to stopped when interrupted between turns", () => {
        const controller = createResponseAutoScrollController()
        expect(controller.getMode()).toBe("idle")
        expect(controller.interrupt()).toBe("idle")
    })
})

describe("computeRetryPinSpacePx", () => {
    it("pins the retried user message in place when removing a tall response below it", () => {
        // User message ends at 2600, current scrollTop is 2400 (message sits near top),
        // viewport is 800, trailing is 188 -> needs 412px so scrollHeight stays >= 3200.
        const pinPx = computeRetryPinSpacePx({
            currentScrollTop: 2400,
            viewportHeight: 800,
            trailingHeight: 188,
            userMessageBottom: 2600
        })
        expect(pinPx).toBe(412)
        // New maxScrollTop = (2600 + 412 + 188) - 800 = 2400 -> zero downward shift.
        expect(2600 + pinPx + 188 - 800).toBe(2400)
    })

    it("returns 0 when already at the top of the thread", () => {
        expect(
            computeRetryPinSpacePx({
                currentScrollTop: 0,
                viewportHeight: 800,
                trailingHeight: 188,
                userMessageBottom: 200
            })
        ).toBe(0)
    })
})

describe("canArmForVisibleResponse", () => {
    it("arms only when the response start is in view and above the top-of-viewport stop line", () => {
        expect(
            canArmForVisibleResponse({
                currentScrollTop: 2400,
                responseTop: 2660,
                viewportHeight: 800
            })
        ).toBe(true)

        // Reader is scrolled way up reading older messages.
        expect(
            canArmForVisibleResponse({
                currentScrollTop: 200,
                responseTop: 2660,
                viewportHeight: 800
            })
        ).toBe(false)

        // Reader is already scrolled past the response top.
        expect(
            canArmForVisibleResponse({
                currentScrollTop: 2660,
                responseTop: 2660,
                viewportHeight: 800
            })
        ).toBe(false)
    })
})

describe("shouldShowTypingLoader", () => {
    it("keeps the typing loader mounted across submitted -> streaming before the assistant row arrives", () => {
        const messages = [createMessage("u1", "user", [{ type: "text", text: "Hello" }])]

        expect(shouldShowTypingLoader({ messages, status: "submitted" })).toBe(true)
        // Regression guard: status can flip to streaming before localOverride releases the
        // assistant placeholder; dropping the loader here collapsed reserved space and flung up.
        expect(shouldShowTypingLoader({ messages, status: "streaming" })).toBe(true)
        expect(shouldShowTypingLoader({ messages, status: "ready" })).toBe(false)
        expect(shouldShowTypingLoader({ messages, status: "error" })).toBe(false)
    })

    it("hides the typing loader once the assistant message has visible content", () => {
        const emptyAssistant = [
            createMessage("u1", "user", [{ type: "text", text: "Hello" }]),
            createMessage("a1", "assistant", [])
        ]
        const textAssistant = [
            createMessage("u1", "user", [{ type: "text", text: "Hello" }]),
            createMessage("a1", "assistant", [{ type: "text", text: "Hi there!" }])
        ]

        expect(shouldShowTypingLoader({ messages: emptyAssistant, status: "streaming" })).toBe(true)
        expect(shouldShowTypingLoader({ messages: textAssistant, status: "streaming" })).toBe(false)
    })

    it("hides the typing loader as soon as a tool call or reasoning arrives without regular text", () => {
        const toolFirstAssistant = [
            createMessage("u1", "user", [{ type: "text", text: "Search for this" }]),
            createMessage("a1", "assistant", [
                { type: "step-start" },
                {
                    type: "tool-web_search",
                    toolCallId: "call-1",
                    state: "input-streaming",
                    input: undefined
                } as unknown as UIMessage["parts"][number]
            ])
        ]
        const reasoningFirstAssistant = [
            createMessage("u1", "user", [{ type: "text", text: "Think first" }]),
            createMessage("a1", "assistant", [
                { type: "step-start" },
                { type: "reasoning", text: "Planning tool call...", state: "streaming" }
            ])
        ]
        const stepStartOnlyAssistant = [
            createMessage("u1", "user", [{ type: "text", text: "Wait" }]),
            createMessage("a1", "assistant", [{ type: "step-start" }])
        ]

        expect(
            shouldShowTypingLoader({ messages: stepStartOnlyAssistant, status: "streaming" })
        ).toBe(true)
        expect(shouldShowTypingLoader({ messages: toolFirstAssistant, status: "streaming" })).toBe(
            false
        )
        expect(
            shouldShowTypingLoader({ messages: reasoningFirstAssistant, status: "streaming" })
        ).toBe(false)
    })
})

describe("classifyScrollEvent", () => {
    it("recognizes back-to-back programmatic auto-scroll frames without falsely interrupting", () => {
        // Two scrollTo calls moved scrollTop 100 -> 120 -> 150 before the first scroll event fired.
        const firstEvent = classifyScrollEvent({
            offset: 120,
            previousOffset: 150,
            maxScrollTop: 150,
            now: 120,
            programmatic: { from: 100, target: 150, at: 116 },
            programmaticWindowMs: 120,
            bottomThresholdPx: 4
        })
        expect(firstEvent.isProgrammatic).toBe(true)
        expect(firstEvent.reachedProgrammaticTarget).toBe(false)
        expect(firstEvent.isUserScroll).toBe(false)

        const secondEvent = classifyScrollEvent({
            offset: 150,
            previousOffset: 120,
            maxScrollTop: 150,
            now: 125,
            programmatic: { from: 100, target: 150, at: 116 },
            programmaticWindowMs: 120,
            bottomThresholdPx: 4
        })
        expect(secondEvent.isProgrammatic).toBe(true)
        expect(secondEvent.reachedProgrammaticTarget).toBe(true)
        expect(secondEvent.isUserScroll).toBe(false)
    })

    it("ignores small layout-shrink clamps when a tool card or spinner collapses", () => {
        const clamped = classifyScrollEvent({
            offset: 497,
            previousOffset: 500,
            maxScrollTop: 497,
            now: 500,
            programmatic: null,
            programmaticWindowMs: 120,
            bottomThresholdPx: 4
        })
        expect(clamped.isLayoutShrinkClamp).toBe(true)
        expect(clamped.isUserScroll).toBe(false)
    })

    it("detects genuine user scrolls away from the bottom", () => {
        const userUp = classifyScrollEvent({
            offset: 460,
            previousOffset: 500,
            maxScrollTop: 500,
            distanceFromBottom: 40,
            previousDistanceFromBottom: 0,
            now: 500,
            programmatic: null,
            programmaticWindowMs: 120,
            bottomThresholdPx: 4
        })
        expect(userUp.isLayoutShrinkClamp).toBe(false)
        expect(userUp.isAnchorCompensation).toBe(false)
        expect(userUp.isUserScroll).toBe(true)
    })

    it("ignores virtualizer anchor compensation when an older message above the viewport resizes", () => {
        // An image above the viewport expanded by 120px; Virtua shifted scrollTop and maxScrollTop
        // by +120px, leaving distanceFromBottom unchanged at 300px.
        const compensated = classifyScrollEvent({
            offset: 2120,
            previousOffset: 2000,
            maxScrollTop: 2420,
            distanceFromBottom: 300,
            previousDistanceFromBottom: 300,
            now: 500,
            programmatic: null,
            programmaticWindowMs: 120,
            bottomThresholdPx: 4
        })
        expect(compensated.isAnchorCompensation).toBe(true)
        expect(compensated.isUserScroll).toBe(false)
    })
})

describe("isAdoptedNewThreadTransition", () => {
    it("preserves scroll state when a newly sent draft thread adopts its persisted ID", () => {
        expect(
            isAdoptedNewThreadTransition({
                previousThreadId: undefined,
                nextThreadId: "thread_123",
                lastSentUserMessageId: "u1",
                currentLastUserMessageId: "u1"
            })
        ).toBe(true)
    })

    it("resets scroll state when navigating between threads or returning to New Chat", () => {
        expect(
            isAdoptedNewThreadTransition({
                previousThreadId: "thread_a",
                nextThreadId: "thread_b",
                lastSentUserMessageId: "u1",
                currentLastUserMessageId: "u1"
            })
        ).toBe(false)

        expect(
            isAdoptedNewThreadTransition({
                previousThreadId: "thread_a",
                nextThreadId: undefined,
                lastSentUserMessageId: "u1",
                currentLastUserMessageId: undefined
            })
        ).toBe(false)

        expect(
            isAdoptedNewThreadTransition({
                previousThreadId: undefined,
                nextThreadId: "thread_existing",
                lastSentUserMessageId: undefined,
                currentLastUserMessageId: "u9"
            })
        ).toBe(false)
    })
})

describe("isScrollInterruptionKey", () => {
    it("matches scroll navigation keys and ignores non-scroll keys", () => {
        expect(isScrollInterruptionKey("ArrowUp")).toBe(true)
        expect(isScrollInterruptionKey("PageDown")).toBe(true)
        expect(isScrollInterruptionKey(" ")).toBe(true)
        expect(isScrollInterruptionKey("c")).toBe(false)
        expect(isScrollInterruptionKey("Meta")).toBe(false)
    })
})
