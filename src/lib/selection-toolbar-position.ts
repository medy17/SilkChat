export const SELECTION_TOOLBAR_HEIGHT_PX = 32
const SELECTION_TOOLBAR_MARGIN_PX = 8
const SELECTION_TOOLBAR_GAP_PX = 12

export type SelectionToolbarPosition = {
    x: number
    y: number
    placement: "above" | "below"
}

type Rect = Pick<DOMRect, "top" | "bottom" | "left" | "width">

// Centers a floating control on a selection, clamped inside the viewport. It goes above the
// selection when its full height fits there, else below when it fits there, else on the
// roomier side. Controls that grow (a list under a toolbar) pass their measured height.
export const getSelectionToolbarPosition = (
    rect: Rect,
    width: number,
    viewport: { width: number; height: number },
    height = SELECTION_TOOLBAR_HEIGHT_PX
): SelectionToolbarPosition => {
    const clearance = height + SELECTION_TOOLBAR_MARGIN_PX + SELECTION_TOOLBAR_GAP_PX
    const half = width / 2
    // Wider than the viewport allows: center it rather than pushing its start off-screen.
    const x =
        width > viewport.width - SELECTION_TOOLBAR_MARGIN_PX * 2
            ? viewport.width / 2
            : Math.min(
                  Math.max(rect.left + rect.width / 2, SELECTION_TOOLBAR_MARGIN_PX + half),
                  viewport.width - SELECTION_TOOLBAR_MARGIN_PX - half
              )
    const roomAbove = rect.top
    const roomBelow = viewport.height - rect.bottom
    const placement =
        roomAbove >= clearance
            ? "above"
            : roomBelow >= clearance
              ? "below"
              : roomAbove >= roomBelow
                ? "above"
                : "below"
    return {
        x,
        y:
            placement === "above"
                ? rect.top - SELECTION_TOOLBAR_GAP_PX
                : rect.bottom + SELECTION_TOOLBAR_GAP_PX,
        placement
    }
}
