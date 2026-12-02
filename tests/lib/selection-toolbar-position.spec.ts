import { describe, expect, it } from "vitest"

import { getSelectionToolbarPosition } from "@/lib/selection-toolbar-position"

const viewport = { width: 400, height: 800 }
const nearTop = { top: 100, bottom: 120, left: 50, width: 100 }

describe("getSelectionToolbarPosition", () => {
    it("keeps a toolbar above the selection when it fits", () => {
        expect(getSelectionToolbarPosition(nearTop, 288, viewport).placement).toBe("above")
    })

    it("moves a grown toolbar below when its full height no longer fits above", () => {
        const position = getSelectionToolbarPosition(nearTop, 288, viewport, 180)
        expect(position).toMatchObject({ placement: "below", y: 132 })
    })

    it("centers a toolbar wider than the viewport instead of pushing it off the left", () => {
        expect(getSelectionToolbarPosition(nearTop, 420, viewport).x).toBe(200)
    })

    it("uses the roomier side when the toolbar fits on neither", () => {
        const nearBottom = { top: 500, bottom: 520, left: 50, width: 100 }
        expect(
            getSelectionToolbarPosition(nearBottom, 288, { width: 400, height: 600 }, 560).placement
        ).toBe("above")
    })
})
