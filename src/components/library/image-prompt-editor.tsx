import { FloatingSelectionToolbar } from "@/components/selection-toolbar"
import { ScrollPill } from "@/components/stick-to-bottom-button"
import type {
    PromptHighlightCategory,
    PromptHighlightJumpTarget,
    PromptHighlightSpan
} from "@/convex/lib/image_prompt_highlights"
import type { ImagePromptIssue } from "@/convex/lib/image_prompt_issues"
import { getChangedRanges } from "@/convex/lib/image_prompt_remix"
import type { ImagePromptEdit, ImagePromptRange } from "@/convex/lib/image_prompt_spans"
import {
    SELECTION_TOOLBAR_HEIGHT_PX,
    type SelectionToolbarPosition,
    getSelectionToolbarPosition
} from "@/lib/selection-toolbar-position"
import { cn } from "@/lib/utils"
import { history, historyKeymap, invertedEffects, standardKeymap, undo } from "@codemirror/commands"
import {
    Annotation,
    type ChangeDesc,
    Compartment,
    EditorSelection,
    EditorState,
    type Range,
    StateEffect,
    StateField
} from "@codemirror/state"
import {
    Decoration,
    type DecorationSet,
    EditorView,
    keymap,
    placeholder as placeholderExtension
} from "@codemirror/view"
import {
    type CSSProperties,
    type ReactNode,
    forwardRef,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState
} from "react"

// A text change in current-document positions. With `expected`, the edit is refused unless the
// document still has that text at the range. With `category`, the new text is highlighted as
// that category straight away.
export type ImagePromptEditorEdit = ImagePromptEdit & {
    expected?: string
    category?: PromptHighlightCategory
}

export type ImagePromptEditOptions = {
    // Drops one issue (by id) or all of them in the same undo step, so Undo brings them back.
    resolveIssues?: number | "all"
    // For a rewrite of the whole prompt: its old highlights no longer apply.
    clearHighlights?: boolean
    // Lights up the new text. It never scrolls there: a pill leads to changes out of view.
    showChanges?: boolean
}

export type ImagePromptEditorHandle = {
    getElement: () => HTMLElement | null
    getText: () => string
    getSelection: () => { from: number; to: number }
    getMappedSpans: () => PromptHighlightSpan[]
    jumpToRange: (from: number, to: number) => void
    // Applies every edit as one undo step, or none of them (returning false) when any is out
    // of range, overlaps another, or no longer matches its expected text.
    applyEdits: (
        edits: readonly ImagePromptEditorEdit[],
        options?: ImagePromptEditOptions
    ) => boolean
    // Keeps a range visibly marked while focus is elsewhere (the instruction field).
    setScope: (range: ImagePromptRange | null) => void
    // The scope as it sits now, moved along with any edits since it was set.
    getScope: () => ImagePromptRange | null
    // Conflict and duplicate groups from the on-demand check. Nothing re-checks them.
    setIssues: (issues: readonly ImagePromptIssue[]) => void
    getIssues: () => ImagePromptEditorIssue[]
    removeIssue: (id: number) => void
    undo: () => boolean
    focus: () => void
    // Collapses the selection to its end, which closes the selection toolbar.
    clearSelection: () => void
}

// What the selection toolbar acts on: the selection with stray spaces at either end trimmed,
// and the highlighted phrase it matches exactly, if any.
export type ImagePromptSelectionTarget = ImagePromptRange & {
    text: string
    span: PromptHighlightSpan | null
}

export type ImagePromptEditorProps = {
    value: string
    onChange: (value: string) => void
    spans: readonly PromptHighlightSpan[]
    // The chip target whose phrases are lit. Clearing it fades them out (see globals.css).
    flashTarget?: PromptHighlightJumpTarget | null
    placeholder?: string
    disabled?: boolean
    // A prompt tool is rewriting the text: typing is held off and the text dims, so an edit
    // made meanwhile does not throw the result away. Tool edits still land.
    locked?: boolean
    height?: number | null
    className?: string
    onPaste?: (event: ClipboardEvent) => void
    // Fires with the spans as they sit in the document now, mapped through edits.
    onSpansChange?: (spans: PromptHighlightSpan[]) => void
    // Fires when the conflict/duplicate groups change: set, resolved, or edited away.
    onIssuesChange?: (issues: ImagePromptEditorIssue[]) => void
    // Floats above (or below) a non-empty selection while the editor has focus.
    renderSelectionToolbar?: (
        target: ImagePromptSelectionTarget,
        placement: SelectionToolbarPosition["placement"]
    ) => ReactNode
    // Docks the toolbar instead (touch screens, where the system selection menu sits over the
    // text): reports the target, kept while a selection exists even after focus moves to the
    // docked controls. Nothing floats while this is set.
    onSelectionTargetChange?: (target: ImagePromptSelectionTarget | null) => void
}

type HighlightState = {
    spans: PromptHighlightSpan[]
    decorations: DecorationSet
}

type FloatingToolbarState = SelectionToolbarPosition & { target: ImagePromptSelectionTarget }

// A category's highlight color, from the --prompt-hl-* tokens in globals.css.
export const getPromptHighlightColor = (category: PromptHighlightCategory) =>
    `var(--prompt-hl-${category.replaceAll("_", "-")})`

// Starting size for clamping the toolbar inside the viewport, until its real size is measured.
const SPAN_TOOLBAR_WIDTH_PX = 288

// How long highlights and changes stay lit before they fade out.
export const PROMPT_FLASH_HOLD_MS = 10_000

const externalChange = Annotation.define<boolean>()

// While locked, only tool edits and outside replacements change the text.
const lockedExtension = EditorState.transactionFilter.of((tr) =>
    tr.docChanged && !tr.isUserEvent("input.remix") && !tr.annotation(externalChange) ? [] : tr
)
const setHighlightsEffect = StateEffect.define<readonly PromptHighlightSpan[]>()
// Adds spans in new-document positions, replacing any they overlap.
const upsertHighlightsEffect = StateEffect.define<readonly PromptHighlightSpan[]>()
const setScopeEffect = StateEffect.define<ImagePromptRange | null>()

const scopeMark = Decoration.mark({ class: "cm-prompt-scope" })

// The range an instruction is limited to, drawn like a selection while focus is in the field.
const scopeField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(current, tr) {
        for (const effect of tr.effects) {
            if (effect.is(setScopeEffect)) {
                const range = effect.value
                const docLength = tr.state.doc.length
                if (!range || range.to <= range.from || range.to > docLength) return Decoration.none
                return Decoration.set([scopeMark.range(range.from, range.to)])
            }
        }
        return tr.docChanged ? current.map(tr.changes) : current
    },
    provide: (field) => EditorView.decorations.from(field)
})

// In new-document positions.
const setChangesEffect = StateEffect.define<readonly ImagePromptRange[]>()

const changeMark = Decoration.mark({ class: "cm-prompt-change" })

// The text the last prompt tool wrote. The marks stay after they fade, so the fade has something
// to run on; the next tool edit replaces them.
const changesField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(current, tr) {
        for (const effect of tr.effects) {
            if (effect.is(setChangesEffect)) {
                return Decoration.set(
                    effect.value.map((range) => changeMark.range(range.from, range.to))
                )
            }
        }
        return tr.docChanged ? current.map(tr.changes) : current
    },
    // Outer marks wrap the highlights, so re-tagging a change never cuts it into pieces.
    provide: (field) => EditorView.outerDecorations.from(field)
})

type VerticalBounds = { top: number; bottom: number }

// The part of the prompt box on screen: the sidebar around it scrolls too.
const readVisibleBounds = (view: EditorView): VerticalBounds => {
    let { top, bottom } = view.scrollDOM.getBoundingClientRect()
    top = Math.max(top, 0)
    bottom = Math.min(bottom, window.innerHeight)
    for (let parent = view.dom.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY === "visible") continue
        const clip = parent.getBoundingClientRect()
        top = Math.max(top, clip.top)
        bottom = Math.min(bottom, clip.bottom)
    }
    return { top, bottom }
}

type ChangePosition = "above" | "visible" | "below"

// Where a change sits against what is on screen. Any part showing counts as visible.
const readChangePosition = (
    view: EditorView,
    range: ImagePromptRange,
    bounds: VerticalBounds
): ChangePosition => {
    // Text far from view has no coordinates; the drawn viewport says which way it is.
    const start = view.coordsAtPos(range.from, 1)
    const end = view.coordsAtPos(range.to, -1)
    const middle = (box: VerticalBounds) => (box.top + box.bottom) / 2
    if (end ? middle(end) < bounds.top : range.to < view.viewport.from) return "above"
    if (start ? middle(start) > bounds.bottom : range.from >= view.viewport.to) return "below"
    return "visible"
}

// A conflict or duplicate group from the on-demand check, moved along with edits.
export type ImagePromptEditorIssue = ImagePromptIssue & { id: number }

type IssueState = { issues: ImagePromptEditorIssue[]; decorations: DecorationSet }

// Moves issue ranges through a change. A range edited away drops out; a group left with one
// range is resolved.
const mapIssues = <T extends ImagePromptIssue>(issues: readonly T[], changes: ChangeDesc): T[] =>
    issues
        .map((issue) => ({
            ...issue,
            ranges: issue.ranges
                .map((range) => ({
                    from: changes.mapPos(range.from, 1),
                    to: changes.mapPos(range.to, -1)
                }))
                .filter((range) => range.to > range.from)
        }))
        .filter((issue) => issue.ranges.length >= 2)

// Mapped so Undo can restore issues that a later edit has moved.
const setIssuesEffect = StateEffect.define<readonly ImagePromptIssue[]>({
    map: (issues, changes) => mapIssues(issues, changes)
})
const removeIssueEffect = StateEffect.define<number>()
let nextIssueId = 1

// An edit that also resolves issues (Keep this, Resolve, a whole-prompt rewrite) brings them
// back when it is undone. Effects-only changes, such as a new check, are not undo steps.
const restoreIssuesOnUndo = invertedEffects.of((tr) => {
    if (!tr.docChanged) return []
    const touched = tr.effects.some(
        (effect) => effect.is(setIssuesEffect) || effect.is(removeIssueEffect)
    )
    return touched ? [setIssuesEffect.of(tr.startState.field(issueStateField).issues)] : []
})

// Marks every range; the group around the selection is drawn stronger so its partners show.
const buildIssueDecorations = (
    issues: readonly ImagePromptEditorIssue[],
    selection: { from: number; to: number }
): DecorationSet => {
    const ranges: Range<Decoration>[] = []
    for (const issue of issues) {
        const active = issue.ranges.some(
            // A caret at either edge counts, like a caret inside.
            (range) => selection.from <= range.to && selection.to >= range.from
        )
        for (const range of issue.ranges) {
            ranges.push(
                Decoration.mark({
                    class: cn(
                        "cm-prompt-issue",
                        `cm-prompt-issue-${issue.kind}`,
                        active && "cm-prompt-issue-active"
                    )
                }).range(range.from, range.to)
            )
        }
    }
    return Decoration.set(ranges, true)
}

const issueStateField = StateField.define<IssueState>({
    create: () => ({ issues: [], decorations: Decoration.none }),
    update(current, tr) {
        // Existing ranges move first; effects in the same change are in new positions.
        let issues =
            tr.docChanged && current.issues.length > 0
                ? mapIssues(current.issues, tr.changes)
                : current.issues
        for (const effect of tr.effects) {
            if (effect.is(setIssuesEffect)) {
                const docLength = tr.state.doc.length
                issues = effect.value
                    .map((issue) => ({
                        ...issue,
                        id: nextIssueId++,
                        ranges: issue.ranges.filter(
                            (range) => range.from < range.to && range.to <= docLength
                        )
                    }))
                    .filter((issue) => issue.ranges.length >= 2)
            } else if (effect.is(removeIssueEffect)) {
                issues = issues.filter((issue) => issue.id !== effect.value)
            }
        }
        if (issues.length === 0 && current.issues.length === 0) return current
        if (issues === current.issues && !tr.selection) return current
        const main = tr.state.selection.main
        return { issues, decorations: buildIssueDecorations(issues, main) }
    },
    provide: (field) => EditorView.decorations.from(field, (state) => state.decorations)
})

const buildHighlightDecorations = (
    spans: readonly PromptHighlightSpan[],
    docLength: number
): HighlightState => {
    const clampedSpans: PromptHighlightSpan[] = []
    const ranges: Range<Decoration>[] = []

    for (const span of spans) {
        const from = Math.max(0, Math.min(span.from, docLength))
        const to = Math.max(from, Math.min(span.to, docLength))
        if (to <= from) continue

        clampedSpans.push({ ...span, from, to })
        ranges.push(
            Decoration.mark({
                class: cn(
                    "cm-prompt-hl",
                    `cm-prompt-hl-${span.category}`,
                    span.risky && "cm-prompt-hl-risky"
                ),
                attributes: { "data-hl-category": span.category }
            }).range(from, to)
        )
    }

    return {
        spans: clampedSpans,
        decorations: Decoration.set(ranges, true)
    }
}

const highlightStateField = StateField.define<HighlightState>({
    create() {
        return { spans: [], decorations: Decoration.none }
    },
    update(current, tr) {
        for (const effect of tr.effects) {
            if (effect.is(setHighlightsEffect)) {
                return buildHighlightDecorations(effect.value, tr.state.doc.length)
            }
        }

        const upserts = tr.effects.flatMap((effect) =>
            effect.is(upsertHighlightsEffect) ? effect.value : []
        )
        if (upserts.length === 0 && (!tr.docChanged || current.spans.length === 0)) {
            return current
        }

        let spans = current.spans
        if (tr.docChanged) {
            spans = []
            for (const span of current.spans) {
                const from = tr.changes.mapPos(span.from, 1)
                const to = tr.changes.mapPos(span.to, -1)
                if (to <= from) continue
                spans.push({ ...span, from, to, text: tr.newDoc.sliceString(from, to) })
            }
        }
        if (upserts.length > 0) {
            spans = [
                ...spans.filter((span) =>
                    upserts.every((added) => span.to <= added.from || span.from >= added.to)
                ),
                ...upserts
            ].sort((left, right) => left.from - right.from)
        }

        return buildHighlightDecorations(spans, tr.state.doc.length)
    },
    provide: (field) => EditorView.decorations.from(field, (state) => state.decorations)
})

const readSelectionTarget = (
    view: EditorView,
    requireFocus: boolean
): ImagePromptSelectionTarget | null => {
    const range = view.state.selection.main
    if (range.empty || view.state.readOnly || (requireFocus && !view.hasFocus)) return null
    // Spaces caught at either end of a drag still pick the phrase.
    const selected = view.state.sliceDoc(range.from, range.to)
    const from = range.from + (selected.length - selected.trimStart().length)
    const to = range.to - (selected.length - selected.trimEnd().length)
    if (to <= from) return null
    const span =
        view.state
            .field(highlightStateField)
            .spans.find((candidate) => candidate.from === from && candidate.to === to) ?? null
    return { from, to, text: view.state.sliceDoc(from, to), span }
}

const placeToolbar = (
    view: EditorView,
    target: ImagePromptRange,
    size: { width: number; height: number }
): SelectionToolbarPosition | null => {
    const start = view.coordsAtPos(target.from, 1)
    const end = view.coordsAtPos(target.to, -1)
    if (!start || !end) return null
    const scroller = view.scrollDOM.getBoundingClientRect()
    const top = Math.max(start.top, scroller.top)
    const bottom = Math.min(end.bottom, scroller.bottom)
    if (bottom < scroller.top || top > scroller.bottom) return null
    const singleLine = Math.abs(start.top - end.top) < 1
    const content = view.contentDOM.getBoundingClientRect()
    const left = singleLine ? start.left : content.left
    const right = singleLine ? end.right : content.right
    return getSelectionToolbarPosition(
        { top, bottom, left, width: right - left },
        size.width,
        { width: window.innerWidth, height: window.innerHeight },
        size.height
    )
}

const sameTarget = (
    left: ImagePromptSelectionTarget | null,
    right: ImagePromptSelectionTarget | null
) =>
    left === right ||
    (left !== null &&
        right !== null &&
        left.from === right.from &&
        left.to === right.to &&
        left.text === right.text &&
        left.span?.category === right.span?.category &&
        left.span?.risky === right.span?.risky)

const sameToolbar = (left: FloatingToolbarState | null, right: FloatingToolbarState | null) =>
    left === right ||
    (left !== null &&
        right !== null &&
        left.x === right.x &&
        left.y === right.y &&
        left.placement === right.placement &&
        sameTarget(left.target, right.target))

const imagePromptEditorTheme = EditorView.theme({
    "&": {
        color: "inherit",
        backgroundColor: "transparent",
        fontSize: "inherit",
        height: "var(--image-prompt-height, auto)",
        maxHeight: "40dvh"
    },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
        fontFamily: "inherit",
        lineHeight: "1.5",
        overflowY: "auto"
    },
    ".cm-content": {
        minHeight: "7rem",
        padding: "0.75rem",
        caretColor: "currentColor"
    },
    ".cm-line": {
        padding: "0"
    },
    ".cm-placeholder": {
        color: "var(--muted-foreground)"
    }
})

export const ImagePromptEditor = forwardRef<ImagePromptEditorHandle, ImagePromptEditorProps>(
    function ImagePromptEditor(
        {
            value,
            onChange,
            spans,
            flashTarget = null,
            placeholder = "Describe your image...",
            disabled = false,
            locked = false,
            height = null,
            className,
            onPaste,
            onSpansChange,
            onIssuesChange,
            renderSelectionToolbar,
            onSelectionTargetChange
        },
        ref
    ) {
        const containerRef = useRef<HTMLDivElement>(null)
        const viewRef = useRef<EditorView | null>(null)
        const editableCompartmentRef = useRef(new Compartment())
        const placeholderCompartmentRef = useRef(new Compartment())
        const lockedCompartmentRef = useRef(new Compartment())
        const callbacksRef = useRef({
            onChange,
            onPaste,
            onSpansChange,
            onIssuesChange,
            onSelectionTargetChange
        })
        const initialValueRef = useRef(value)
        const initialDisabledRef = useRef(disabled)
        const initialPlaceholderRef = useRef(placeholder)
        const [spanToolbar, setSpanToolbar] = useState<FloatingToolbarState | null>(null)
        // The last target reported to a docked toolbar.
        const dockedTargetRef = useRef<ImagePromptSelectionTarget | null>(null)
        // The toolbar's rendered size: it grows with alternatives and with extra buttons.
        const spanToolbarSizeRef = useRef({
            width: SPAN_TOOLBAR_WIDTH_PX,
            height: SELECTION_TOOLBAR_HEIGHT_PX
        })
        const spanToolbarContentRef = useRef<HTMLDivElement>(null)
        // The last tool edit's changes: lit until every one has been in view for a while, or
        // the text changes again.
        const [changesLit, setChangesLit] = useState(false)
        const [unseenDirection, setUnseenDirection] = useState<"up" | "down" | null>(null)
        const unseenChangesRef = useRef<ImagePromptRange[]>([])
        const changesTimerRef = useRef<number | undefined>(undefined)
        const measureChangesRef = useRef((view: EditorView) => {
            if (unseenChangesRef.current.length === 0) return
            view.requestMeasure({
                key: "image-prompt-changes",
                read: (current) => {
                    const bounds = readVisibleBounds(current)
                    return unseenChangesRef.current
                        .map((range) => ({
                            range,
                            position: readChangePosition(current, range, bounds)
                        }))
                        .filter(({ position }) => position !== "visible")
                },
                write: (unseen) => {
                    if (unseenChangesRef.current.length === 0) return
                    unseenChangesRef.current = unseen.map(({ range }) => range)
                    const next = unseen[0]
                    setUnseenDirection(next ? (next.position === "above" ? "up" : "down") : null)
                    if (next) return
                    changesTimerRef.current = window.setTimeout(
                        () => setChangesLit(false),
                        PROMPT_FLASH_HOLD_MS
                    )
                }
            })
        })
        const showChangesRef = useRef((ranges: ImagePromptRange[]) => {
            window.clearTimeout(changesTimerRef.current)
            unseenChangesRef.current = ranges
            setChangesLit(ranges.length > 0)
            setUnseenDirection(null)
            const view = viewRef.current
            if (view) measureChangesRef.current(view)
        })
        const measureSpanToolbarRef = useRef((view: EditorView) =>
            view.requestMeasure({
                key: "image-prompt-span-toolbar",
                read: (current) => {
                    const docked = Boolean(callbacksRef.current.onSelectionTargetChange)
                    // Focus moving into the floating toolbar (Tab) keeps it open.
                    const toolbarFocused = Boolean(
                        spanToolbarContentRef.current?.contains(document.activeElement)
                    )
                    const target = readSelectionTarget(current, !docked && !toolbarFocused)
                    if (docked || !target) return { docked, target, toolbar: null }
                    const position = placeToolbar(current, target, spanToolbarSizeRef.current)
                    return { docked, target, toolbar: position ? { ...position, target } : null }
                },
                write: ({ docked, target, toolbar }) => {
                    if (docked && !sameTarget(dockedTargetRef.current, target)) {
                        dockedTargetRef.current = target
                        callbacksRef.current.onSelectionTargetChange?.(target)
                    }
                    setSpanToolbar((previous) =>
                        sameToolbar(previous, toolbar) ? previous : toolbar
                    )
                }
            })
        )

        useLayoutEffect(() => {
            callbacksRef.current = {
                onChange,
                onPaste,
                onSpansChange,
                onIssuesChange,
                onSelectionTargetChange
            }
        })

        useImperativeHandle(
            ref,
            () => ({
                getElement: () => containerRef.current,
                getText: () => viewRef.current?.state.doc.toString() ?? "",
                getSelection: () => {
                    const view = viewRef.current
                    if (!view) return { from: 0, to: 0 }
                    const main = view.state.selection.main
                    return { from: main.from, to: main.to }
                },
                getMappedSpans: () => {
                    const view = viewRef.current
                    if (!view) return []
                    return view.state.field(highlightStateField).spans
                },
                jumpToRange: (from, to) => {
                    const view = viewRef.current
                    if (!view) return
                    const docLength = view.state.doc.length
                    const safeFrom = Math.max(0, Math.min(from, docLength))
                    const safeTo = Math.max(safeFrom, Math.min(to, docLength))
                    view.dispatch({
                        selection: EditorSelection.range(safeFrom, safeTo),
                        effects: EditorView.scrollIntoView(
                            EditorSelection.range(safeFrom, safeTo),
                            { y: "center" }
                        )
                    })
                    view.focus()
                },
                applyEdits: (edits, options) => {
                    const view = viewRef.current
                    if (!view || view.state.readOnly || edits.length === 0) return false
                    const docLength = view.state.doc.length
                    const sorted = [...edits].sort((left, right) => left.from - right.from)
                    for (const [index, edit] of sorted.entries()) {
                        if (edit.from < 0 || edit.to > docLength || edit.to < edit.from)
                            return false
                        if (index > 0 && sorted[index - 1].to > edit.from) return false
                        if (
                            edit.expected !== undefined &&
                            view.state.sliceDoc(edit.from, edit.to) !== edit.expected
                        )
                            return false
                    }

                    // New positions by walking the edits in order: mapping positions through
                    // the change set merges edits that touch each other.
                    let shift = 0
                    const tagged: PromptHighlightSpan[] = []
                    for (const edit of sorted) {
                        const from = edit.from + shift
                        shift += edit.text.length - (edit.to - edit.from)
                        if (edit.category && edit.text) {
                            tagged.push({
                                from,
                                to: from + edit.text.length,
                                text: edit.text,
                                category: edit.category
                            })
                        }
                    }

                    // A rewrite can hand a phrase back as it was, which is no change to show.
                    const changes = options?.showChanges
                        ? getChangedRanges(
                              sorted.filter(
                                  (edit) => view.state.sliceDoc(edit.from, edit.to) !== edit.text
                              )
                          )
                        : []
                    const effects: StateEffect<unknown>[] = [setChangesEffect.of(changes)]
                    if (options?.clearHighlights) effects.push(setHighlightsEffect.of([]))
                    else if (tagged.length > 0) effects.push(upsertHighlightsEffect.of(tagged))
                    const resolve = options?.resolveIssues
                    if (resolve === "all") effects.push(setIssuesEffect.of([]))
                    else if (resolve !== undefined) effects.push(removeIssueEffect.of(resolve))

                    const changeSet = view.state.changes(
                        sorted.map((edit) => ({
                            from: edit.from,
                            to: edit.to,
                            insert: edit.text
                        }))
                    )
                    // A selection left over a lit change would cover it.
                    const kept = view.state.selection.map(changeSet).main
                    const coversChange = changes.some(
                        (range) => range.from < kept.to && range.to > kept.from
                    )

                    // A single tagged rewrite stays selected so its toolbar can act on it again,
                    // unless it is lit instead (a selection would cover that); a whole-prompt
                    // rewrite leaves the cursor at the end.
                    const only =
                        sorted.length === 1 && tagged.length === 1 && !options?.showChanges
                            ? tagged[0]
                            : null
                    const selection = only
                        ? EditorSelection.range(only.from, only.to)
                        : options?.clearHighlights
                          ? EditorSelection.cursor(docLength + shift)
                          : coversChange
                            ? EditorSelection.cursor(kept.to)
                            : undefined
                    view.dispatch({
                        changes: changeSet,
                        effects,
                        ...(selection ? { selection } : {}),
                        ...(tagged.length > 0 && !options?.showChanges
                            ? { scrollIntoView: true }
                            : {}),
                        userEvent: "input.remix"
                    })
                    showChangesRef.current(changes)
                    return true
                },
                setScope: (range) => {
                    viewRef.current?.dispatch({ effects: setScopeEffect.of(range) })
                },
                getScope: () => {
                    const view = viewRef.current
                    if (!view) return null
                    const cursor = view.state.field(scopeField).iter()
                    return cursor.value ? { from: cursor.from, to: cursor.to } : null
                },
                setIssues: (issues) => {
                    viewRef.current?.dispatch({ effects: setIssuesEffect.of(issues) })
                },
                getIssues: () => viewRef.current?.state.field(issueStateField).issues ?? [],
                removeIssue: (id) => {
                    viewRef.current?.dispatch({ effects: removeIssueEffect.of(id) })
                },
                undo: () => {
                    const view = viewRef.current
                    return view ? undo(view) : false
                },
                focus: () => {
                    viewRef.current?.focus()
                },
                clearSelection: () => {
                    const view = viewRef.current
                    if (!view) return
                    view.dispatch({
                        selection: EditorSelection.cursor(view.state.selection.main.to)
                    })
                }
            }),
            []
        )

        useEffect(() => {
            const container = containerRef.current
            if (!container) return

            const measureSpanToolbar = measureSpanToolbarRef.current

            const state = EditorState.create({
                doc: initialValueRef.current,
                extensions: [
                    history(),
                    keymap.of([
                        // Tab moves into the floating toolbar and Escape closes it, so it works
                        // from the keyboard. Without one, both keep their usual behavior.
                        {
                            key: "Tab",
                            run: () => {
                                const first =
                                    spanToolbarContentRef.current?.querySelector<HTMLElement>(
                                        "button:not(:disabled)"
                                    )
                                if (!first) return false
                                first.focus()
                                return true
                            }
                        },
                        {
                            key: "Escape",
                            run: (view) => {
                                if (!spanToolbarContentRef.current) return false
                                view.dispatch({
                                    selection: EditorSelection.cursor(view.state.selection.main.to)
                                })
                                return true
                            }
                        },
                        ...historyKeymap,
                        ...standardKeymap
                    ]),
                    EditorView.lineWrapping,
                    imagePromptEditorTheme,
                    changesField,
                    highlightStateField,
                    scopeField,
                    issueStateField,
                    restoreIssuesOnUndo,
                    EditorView.contentAttributes.of({
                        "aria-label": "Prompt",
                        spellcheck: "true"
                    }),
                    editableCompartmentRef.current.of([
                        EditorState.readOnly.of(initialDisabledRef.current),
                        EditorView.editable.of(!initialDisabledRef.current)
                    ]),
                    placeholderCompartmentRef.current.of(
                        placeholderExtension(initialPlaceholderRef.current)
                    ),
                    lockedCompartmentRef.current.of([]),
                    EditorView.domEventHandlers({
                        paste: (event) => {
                            callbacksRef.current.onPaste?.(event)
                            return event.defaultPrevented
                        },
                        scroll: (_event, view) => measureChangesRef.current(view)
                    }),
                    EditorView.updateListener.of((update) => {
                        if (
                            update.docChanged &&
                            !update.transactions.some((tr) => tr.annotation(externalChange))
                        ) {
                            callbacksRef.current.onChange(update.state.doc.toString())
                        }
                        // Any other edit (typing, Undo) moves on from what the tool changed.
                        if (
                            update.docChanged &&
                            !update.transactions.some((tr) =>
                                tr.effects.some((effect) => effect.is(setChangesEffect))
                            )
                        ) {
                            showChangesRef.current([])
                        } else if (update.geometryChanged) {
                            measureChangesRef.current(update.view)
                        }
                        const highlights = update.state.field(highlightStateField)
                        const highlightsChanged =
                            highlights !== update.startState.field(highlightStateField)
                        if (highlightsChanged) {
                            callbacksRef.current.onSpansChange?.(highlights.spans)
                        }
                        const issues = update.state.field(issueStateField).issues
                        if (issues !== update.startState.field(issueStateField).issues) {
                            callbacksRef.current.onIssuesChange?.(issues)
                        }
                        if (
                            highlightsChanged ||
                            update.selectionSet ||
                            update.docChanged ||
                            update.focusChanged ||
                            update.geometryChanged ||
                            // Disabling the editor hides the toolbar.
                            update.state.readOnly !== update.startState.readOnly
                        ) {
                            measureSpanToolbar(update.view)
                        }
                    })
                ]
            })

            const view = new EditorView({ state, parent: container })
            viewRef.current = view

            return () => {
                window.clearTimeout(changesTimerRef.current)
                unseenChangesRef.current = []
                view.destroy()
                viewRef.current = null
                setSpanToolbar(null)
            }
        }, [])

        // Sync controlled external prompt updates (e.g. "Reuse Prompt" from image details).
        useEffect(() => {
            const view = viewRef.current
            if (!view) return
            const currentDoc = view.state.doc.toString()
            if (currentDoc === value) return

            view.dispatch({
                changes: { from: 0, to: currentDoc.length, insert: value },
                annotations: externalChange.of(true)
            })
        }, [value])

        useEffect(() => {
            const view = viewRef.current
            if (!view) return
            view.dispatch({
                effects: editableCompartmentRef.current.reconfigure([
                    EditorState.readOnly.of(disabled),
                    EditorView.editable.of(!disabled)
                ])
            })
        }, [disabled])

        useEffect(() => {
            viewRef.current?.dispatch({
                effects: lockedCompartmentRef.current.reconfigure(locked ? lockedExtension : [])
            })
        }, [locked])

        useEffect(() => {
            const view = viewRef.current
            if (!view) return
            view.dispatch({
                effects: placeholderCompartmentRef.current.reconfigure(
                    placeholderExtension(placeholder)
                )
            })
        }, [placeholder])

        useEffect(() => {
            const view = viewRef.current
            if (!view) return
            view.dispatch({
                effects: setHighlightsEffect.of(spans)
            })
        }, [spans])

        // Page scrolls and resizes only move a toolbar that is showing.
        const spanToolbarVisible = spanToolbar !== null
        useEffect(() => {
            const view = viewRef.current
            if (!spanToolbarVisible || !view) return
            const remeasure = () => measureSpanToolbarRef.current(view)
            // Re-place the toolbar when its size changes, e.g. alternatives arriving or extra
            // buttons widening the row.
            const content = spanToolbarContentRef.current
            const resizeObserver = content
                ? new ResizeObserver(() => {
                      const next = { width: content.offsetWidth, height: content.offsetHeight }
                      const current = spanToolbarSizeRef.current
                      if (next.width === current.width && next.height === current.height) return
                      spanToolbarSizeRef.current = next
                      remeasure()
                  })
                : null
            if (content) resizeObserver?.observe(content)
            window.addEventListener("resize", remeasure)
            window.addEventListener("scroll", remeasure, { capture: true, passive: true })
            return () => {
                resizeObserver?.disconnect()
                spanToolbarSizeRef.current = {
                    width: SPAN_TOOLBAR_WIDTH_PX,
                    height: SELECTION_TOOLBAR_HEIGHT_PX
                }
                window.removeEventListener("resize", remeasure)
                window.removeEventListener("scroll", remeasure, { capture: true })
            }
        }, [spanToolbarVisible])

        const seeChanges = () => {
            const view = viewRef.current
            const next = unseenChangesRef.current[0]
            if (!view || !next) return
            view.dispatch({
                effects: EditorView.scrollIntoView(EditorSelection.range(next.from, next.to), {
                    y: "center"
                })
            })
        }

        const containerStyle =
            height === null
                ? undefined
                : ({
                      "--image-prompt-height": `${height}px`
                  } as CSSProperties)

        return (
            <>
                <div className="relative">
                    <div
                        ref={containerRef}
                        data-slot="image-prompt-editor"
                        data-hl-flash={flashTarget ?? undefined}
                        data-changes-lit={changesLit || undefined}
                        aria-busy={locked || undefined}
                        style={containerStyle}
                        className={cn(
                            "w-full text-base text-foreground md:text-sm",
                            "[&_.cm-content]:transition-opacity",
                            locked && "[&_.cm-content]:opacity-60",
                            disabled && "cursor-not-allowed opacity-50",
                            className
                        )}
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                        <ScrollPill
                            isVisible={unseenDirection !== null}
                            label="See Changes"
                            direction={unseenDirection ?? "down"}
                            onClick={seeChanges}
                            keepsFocus
                            className="glass-sidebar pointer-events-auto"
                        />
                    </div>
                </div>
                {spanToolbar && renderSelectionToolbar && !onSelectionTargetChange && (
                    <FloatingSelectionToolbar position={spanToolbar}>
                        <div
                            ref={spanToolbarContentRef}
                            // Re-checks the toolbar when focus leaves it for somewhere else.
                            onBlur={() => {
                                const view = viewRef.current
                                if (view) measureSpanToolbarRef.current(view)
                            }}
                            onKeyDown={(event) => {
                                if (event.key !== "Escape") return
                                event.preventDefault()
                                viewRef.current?.focus()
                            }}
                        >
                            {renderSelectionToolbar(spanToolbar.target, spanToolbar.placement)}
                        </div>
                    </FloatingSelectionToolbar>
                )}
            </>
        )
    }
)
