// @vitest-environment jsdom

import { PandaMascot } from "@/components/panda-mascot"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { type ComponentProps, createElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

const renderPanda = (props: ComponentProps<typeof PandaMascot> = {}) => {
    const { container, rerender } = render(createElement(PandaMascot, props))
    const svg = container.querySelector("svg") as SVGSVGElement
    return {
        svg,
        update: (next: ComponentProps<typeof PandaMascot>) =>
            rerender(createElement(PandaMascot, next)),
        isIn: (state: string) => svg.classList.contains(`panda-mascot-${state}`),
        loadLayers: () => {
            for (const image of svg.querySelectorAll("image")) fireEvent.load(image)
        }
    }
}

describe("PandaMascot", () => {
    let blinkTimes: number[] = []

    beforeEach(() => {
        vi.useFakeTimers()
        vi.stubGlobal("matchMedia", () => ({ matches: false }))
        blinkTimes = []
        // jsdom has no Web Animations.
        Object.assign(Element.prototype, {
            animate: () => {
                if (blinkTimes.at(-1) !== performance.now()) blinkTimes.push(performance.now())
            },
            getAnimations: () => []
        })
    })

    afterEach(() => {
        cleanup()
        Reflect.deleteProperty(Element.prototype, "animate")
        Reflect.deleteProperty(Element.prototype, "getAnimations")
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })

    it("neither twitches nor stares, however often typing starts and stops", () => {
        const panda = renderPanda()
        for (let i = 0; i < 1_000; i++) {
            wait(400)
            panda.update({ isCurious: i % 2 === 0 })
        }

        const gaps = blinkTimes.slice(1).map((time, i) => time - blinkTimes[i])
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2_499)
        expect(Math.max(...gaps)).toBeLessThanOrEqual(6_001)
    })

    it("dozes off once the page is left alone and wakes on activity", () => {
        const panda = renderPanda()
        wait(59_000)
        fireEvent.pointerMove(window)
        wait(59_000)
        expect(panda.isIn("dozing")).toBe(false)

        wait(1_100)
        expect(panda.isIn("dozing")).toBe(true)

        fireEvent.keyDown(window)
        expect(panda.isIn("dozing")).toBe(false)
    })

    it("stays awake while hiding, listening, or taking a photo", () => {
        const panda = renderPanda({ isHiding: true })
        for (const pose of [{ isHiding: true }, { isListening: true }, { isPhotographing: true }]) {
            panda.update(pose)
            wait(120_000)
            expect(panda.isIn("dozing")).toBe(false)
        }
    })

    it("smiles when poked or cheered, and gets dizzy only from quick pokes", () => {
        const panda = renderPanda()
        panda.update({ cheerCount: 1 })
        expect(panda.isIn("happy")).toBe(true)
        wait(1_100)
        expect(panda.isIn("happy")).toBe(false)

        for (let i = 0; i < 8; i++) {
            fireEvent.pointerDown(panda.svg)
            wait(700)
        }
        expect(panda.isIn("dizzy")).toBe(false)

        wait(3_000)
        for (let i = 0; i < 5; i++) {
            fireEvent.pointerDown(panda.svg)
            wait(200)
        }
        expect(panda.isIn("dizzy")).toBe(true)

        // It has to wear off; more poking neither cheers him up nor prolongs it.
        wait(2_000)
        fireEvent.pointerDown(panda.svg)
        expect(panda.isIn("dizzy")).toBe(true)
        wait(700)
        expect(panda.isIn("dizzy")).toBe(false)
    })

    it("changes pose only once its layers have loaded, and takes one pose at a time", () => {
        const poses = ["photo", "listening", "hiding"]
        const shown = () => poses.filter((pose) => panda.isIn(pose))
        const panda = renderPanda({ isPhotographing: true })
        expect(shown()).toEqual([])

        panda.loadLayers()
        expect(shown()).toEqual(["photo"])

        panda.update({ isPhotographing: true, isListening: true })
        expect(shown()).toEqual(["listening"])

        panda.update({ isPhotographing: true, isListening: true, isHiding: true })
        expect(shown()).toEqual(["hiding"])
    })
})
