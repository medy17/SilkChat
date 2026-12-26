// @vitest-environment jsdom

import { PandaMascot } from "@/components/panda-mascot"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { type ComponentProps, createElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

// Each layer loads through its own Image, finishing when the test says so.
let pendingDecodes: (() => void)[] = []

const renderPanda = (props: ComponentProps<typeof PandaMascot> = {}) => {
    const { container, rerender } = render(createElement(PandaMascot, props))
    const svg = container.querySelector("svg") as SVGSVGElement
    return {
        svg,
        update: (next: ComponentProps<typeof PandaMascot>) =>
            rerender(createElement(PandaMascot, next)),
        isIn: (state: string) => svg.classList.contains(`panda-mascot-${state}`),
        isLoaded: () => svg.querySelector(".panda-mascot-loaded") !== null,
        loadLayers: () =>
            act(async () => {
                for (const finish of pendingDecodes.splice(0)) finish()
            })
    }
}

describe("PandaMascot", () => {
    let blinkTimes: number[] = []

    beforeEach(() => {
        vi.useFakeTimers()
        vi.stubGlobal("matchMedia", () => ({ matches: false }))
        pendingDecodes = []
        vi.stubGlobal(
            "Image",
            class {
                src = ""
                decode = () => new Promise<void>((resolve) => pendingDecodes.push(resolve))
            }
        )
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

    it("stays awake while incognito, listening, or taking a photo", () => {
        const panda = renderPanda({ isIncognito: true })
        for (const pose of [
            { isIncognito: true },
            { isListening: true },
            { isPhotographing: true }
        ]) {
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

        // It has to wear off; more poking neither cheers her up nor prolongs it.
        wait(2_000)
        fireEvent.pointerDown(panda.svg)
        expect(panda.isIn("dizzy")).toBe(true)
        wait(700)
        expect(panda.isIn("dizzy")).toBe(false)
    })

    it("sleeps in on New Year's Day until a click or a key, then dozes as usual", () => {
        const panda = renderPanda({ look: "hungover" })
        fireEvent.pointerMove(window)
        expect(panda.isIn("dozing")).toBe(true)

        fireEvent.keyDown(window)
        expect(panda.isIn("dozing")).toBe(false)

        wait(60_100)
        expect(panda.isIn("dozing")).toBe(true)
        fireEvent.pointerMove(window)
        expect(panda.isIn("dozing")).toBe(false)
    })

    it("takes a second to notice a poke on 4/20", () => {
        const panda = renderPanda({ look: "high" })
        fireEvent.pointerDown(panda.svg)
        wait(900)
        expect(panda.isIn("happy")).toBe(false)
        wait(200)
        expect(panda.isIn("happy")).toBe(true)
    })

    it("still gets dizzy on 4/20 when the pokes don't stop", () => {
        const panda = renderPanda({ look: "high" })
        for (let i = 0; i < 8; i++) {
            fireEvent.pointerDown(panda.svg)
            wait(200)
        }
        wait(600)
        expect(panda.isIn("dizzy")).toBe(true)
    })

    it("puts a costume on once it has loaded, and keeps only hats on in other poses", async () => {
        const panda = renderPanda({ costume: "hood" })
        expect(panda.isIn("dressed")).toBe(false)
        await panda.loadLayers()
        expect(panda.isIn("dressed")).toBe(true)

        panda.update({ costume: "hood", isListening: true })
        expect(panda.isIn("dressed")).toBe(false)
        expect(panda.isIn("in-hood")).toBe(false)

        panda.update({ costume: "santa-hat", isListening: true })
        expect(panda.isIn("in-santa-hat")).toBe(false)
        await panda.loadLayers()
        expect(panda.isIn("in-santa-hat")).toBe(true)

        panda.update({ costume: "santa-hat", isIncognito: true })
        expect(panda.isIn("in-santa-hat")).toBe(false)
    })

    it("stays awake and calm on a day of remembrance", () => {
        const panda = renderPanda({ look: "solemn" })
        fireEvent.pointerDown(panda.svg)
        expect(panda.isIn("happy")).toBe(false)
        for (let i = 0; i < 600; i++) {
            wait(200)
            expect(panda.isIn("glance-left") || panda.isIn("glance-right")).toBe(false)
        }
        expect(panda.isIn("dozing")).toBe(false)
    })

    it("appears and changes pose only once its layers have loaded, one pose at a time", async () => {
        const poses = ["photo", "listening", "incognito"]
        const shown = () => poses.filter((pose) => panda.isIn(pose))
        const panda = renderPanda({ isPhotographing: true })
        expect(shown()).toEqual([])
        expect(panda.isLoaded()).toBe(false)

        await panda.loadLayers()
        expect(panda.isLoaded()).toBe(true)
        expect(shown()).toEqual(["photo"])

        panda.update({ isPhotographing: true, isListening: true })
        expect(shown()).toEqual(["listening"])

        panda.update({ isPhotographing: true, isListening: true, isIncognito: true })
        expect(shown()).toEqual(["incognito"])
    })
})
