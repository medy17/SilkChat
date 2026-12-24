import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { api } from "@/convex/_generated/api"
import type { PromptHighlightSpan } from "@/convex/lib/image_prompt_highlights"
import { appendPromptTurn, type PromptTurn } from "@/convex/lib/image_prompt_history"
import {
    buildKeepIssueInstruction,
    buildResolveIssuesInstruction
} from "@/convex/lib/image_prompt_issues"
import {
    IMAGE_PROMPT_INSTRUCTION_MAX_CHARS,
    IMAGE_PROMPT_TYPED_INSTRUCTION_MAX_CHARS,
    type ImagePromptRemixOp,
    type ImagePromptRemixResult
} from "@/convex/lib/image_prompt_remix"
import type { ImagePromptRange, ImagePromptSpanInput } from "@/convex/lib/image_prompt_spans"
import { primeImagePromptHighlightCache } from "@/hooks/use-image-prompt-highlights"
import { createPersistedLru } from "@/lib/persisted-lru"
import type { SelectionToolbarPosition } from "@/lib/selection-toolbar-position"
import { cn } from "@/lib/utils"
import { useAction } from "convex/react"
import { ConvexError } from "convex/values"
import {
    ArrowUp,
    Check,
    Expand,
    Highlighter,
    ListChecks,
    Loader2,
    type LucideIcon,
    PencilLine,
    RefreshCw,
    Scale,
    ShieldCheck,
    Shrink,
    Shuffle,
    WandSparkles,
    X,
    ZoomIn
} from "lucide-react"
import {
    type ReactNode,
    type RefObject,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState
} from "react"
import { toast } from "sonner"
import { create } from "zustand"
import type {
    ImagePromptEditOptions,
    ImagePromptEditorEdit,
    ImagePromptEditorHandle,
    ImagePromptEditorIssue,
    ImagePromptSelectionTarget
} from "./image-prompt-editor"

const REMIX_FAILED = "Couldn't remix the prompt. Try again."
const CHECK_FAILED = "Couldn't check the prompt. Try again."
const PROMPT_CHANGED = "The prompt changed while remixing. Try again."

type EditorRef = RefObject<ImagePromptEditorHandle | null>

// One prompt tool runs at a time across the span toolbar, the wand menu, and the change field,
// so two results never race to rewrite the same prompt. `owner` names the control that shows
// the spinner; every other control is just disabled.
type PromptToolPending = { op: string | null; owner: string | null; run: number }
const IDLE: PromptToolPending = { op: null, owner: null, run: 0 }
const usePromptToolPending = create<PromptToolPending>(() => IDLE)
let lastRun = 0

const runExclusive = async (owner: string, op: string, task: () => Promise<void>) => {
    if (usePromptToolPending.getState().op) return
    const run = ++lastRun
    usePromptToolPending.setState({ op, owner, run })
    try {
        await task()
    } finally {
        // Unless the owner already let go (a cancelled change) and another tool started.
        if (usePromptToolPending.getState().run === run) usePromptToolPending.setState(IDLE)
    }
}

// For a control whose result will be dropped (closed while it ran): frees the other tools now
// instead of when the call returns.
const releasePromptTool = (owner: string) => {
    if (usePromptToolPending.getState().owner === owner) usePromptToolPending.setState(IDLE)
}

// The prompt tool running now, if any.
export const usePromptToolOp = () => usePromptToolPending((state) => state.op)

// The op this control is running, and whether any prompt tool is running.
const usePromptToolState = (owner: string) => {
    const pending = usePromptToolPending()
    return { pendingOp: pending.owner === owner ? pending.op : null, busy: pending.op !== null }
}

// Calls a prompt tool, turning a failure or an unusable result into a toast and null.
const callPromptTool = async <T,>(
    label: string,
    call: () => Promise<T | null>,
    failed: string
): Promise<T | null> => {
    try {
        const result = await call()
        if (result === null) toast.error(failed)
        return result
    } catch (error) {
        console.error(`[image-prompt-tools] ${label} failed:`, error)
        toast.error(
            error instanceof ConvexError && typeof error.data === "string" ? error.data : failed
        )
        return null
    }
}

const toSpanInput = (span: PromptHighlightSpan): ImagePromptSpanInput => ({
    from: span.from,
    to: span.to,
    category: span.category
})

// Riff alternatives, kept across reloads. Riff again for fresh ones.
const riffCache = createPersistedLru(
    "image-prompt-riffs:v2",
    200,
    (value): value is string[] =>
        Array.isArray(value) && value.every((item) => typeof item === "string")
)

// Luna's note on the last change, tied to the prompt it was left on, so typing or Undo puts it
// away. Kept outside the sidebar like the history below.
type PromptNote = { text: string; prompt: string }
const usePromptNoteStore = create<{ note: PromptNote | null }>(() => ({ note: null }))
const setPromptNote = (note: PromptNote | null) => usePromptNoteStore.setState({ note })

export function ImagePromptNote({ prompt }: { prompt: string }) {
    const note = usePromptNoteStore((state) => state.note)
    if (note?.prompt !== prompt) return null
    return (
        <div
            role="status"
            className="flex items-start gap-1 rounded-[var(--radius-md)] bg-black/8 py-1 pr-1 pl-3 text-sidebar-foreground/85 text-xs dark:bg-white/7"
        >
            <p className="min-w-0 flex-1 break-words py-1">{note.text}</p>
            <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setPromptNote(null)}
                className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
            >
                <X />
            </button>
        </div>
    )
}

// 32-bit FNV-1a, to keep the rest of the prompt out of the cache key at a fixed size.
const hashText = (text: string) => {
    let hash = 0x811c9dc5
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index)
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

// Alternatives fit the scene around the phrase, so the key covers the rest of the prompt too.
// Swapping an alternative in leaves the rest unchanged, so cycling through them still hits.
const riffKey = (
    span: Pick<PromptHighlightSpan, "from" | "to" | "category">,
    prompt: string,
    text: string
) =>
    `${span.category}\n${text}\n${hashText(`${prompt.slice(0, span.from)}\u0000${prompt.slice(span.to)}`)}`

// Applies span rewrites and records the result's spans so the new prompt is not re-tagged.
// Flags judge the prompt as a whole, so a prompt that had any is tagged again instead.
const applySpanEdits = (
    editorRef: EditorRef,
    edits: ImagePromptEditorEdit[],
    options?: ImagePromptEditOptions
) => {
    const editor = editorRef.current
    if (!editor) return false
    const hadFlags = editor.getMappedSpans().some((span) => span.risky)
    if (!editor.applyEdits(edits, options)) return false
    if (!hadFlags) primeImagePromptHighlightCache(editor.getText(), editor.getMappedSpans())
    return true
}

const toSpanEdit = (span: PromptHighlightSpan, text: string): ImagePromptEditorEdit => ({
    from: span.from,
    to: span.to,
    expected: span.text,
    text,
    category: span.category
})

// Undo only while the remix is still the latest change, so it never eats later typing.
const showUndoToast = (message: string, editorRef: EditorRef, remixedText: string) => {
    toast.success(message, {
        action: {
            label: "Undo",
            onClick: () => {
                const editor = editorRef.current
                if (editor && editor.getText() === remixedText) editor.undo()
            }
        }
    })
}

type RemixRequest = {
    history?: PromptTurn[]
    op: ImagePromptRemixOp
    prompt: string
    spans?: ImagePromptSpanInput[]
    instruction?: string
    selection?: ImagePromptRange
}

const useRemixImagePrompt = () => {
    const remix = useAction(api.image_prompt_tools_node.remixImagePrompt)
    return (request: RemixRequest): Promise<ImagePromptRemixResult | null> =>
        callPromptTool(request.op, () => remix(request), REMIX_FAILED)
}

// "asked": nothing changed, and Luna's note says why.
type RecomposeOutcome = "applied" | "unchanged" | "asked" | "failed"

// Kept for the life of the page, not the sidebar: visiting Settings remounts the sidebar with the
// same prompt still in the box.
let promptHistory: PromptTurn[] = []

// Runs an instruction against the prompt as it is now and applies the result as one undo step.
// Every path that changes the prompt by instruction (Keep this, Resolve, Describe a change)
// goes through here.
const useRecompose = (editorRef: EditorRef) => {
    const runRemix = useRemixImagePrompt()
    return async (
        request: { prompt: string; instruction: string; selection?: ImagePromptRange | null },
        finish: {
            done: string
            resolveIssues?: ImagePromptEditOptions["resolveIssues"]
            // False drops the result, e.g. when its field was closed while it ran.
            shouldApply?: () => boolean
        }
    ): Promise<RecomposeOutcome> => {
        const history = promptHistory
        const current = {
            prompt: request.prompt,
            instruction: request.instruction,
            ...(request.selection ? { selection: request.selection } : {})
        }
        const result = await runRemix({ op: "recompose", ...current, history })
        if (result?.op !== "recompose") return "failed"
        if (finish.shouldApply && !finish.shouldApply()) return "failed"
        const editor = editorRef.current
        if (!editor || editor.getText() !== request.prompt) {
            toast.error(PROMPT_CHANGED)
            return "failed"
        }
        const { edits, note } = result
        const previous = result.resetHistory ? [] : history
        if (edits.length === 0 && !note) {
            promptHistory = previous
            setPromptNote(null)
            return "unchanged"
        }
        if (
            edits.length > 0 &&
            !editor.applyEdits(edits, {
                resolveIssues: finish.resolveIssues,
                showChanges: true
            })
        ) {
            toast.error(PROMPT_CHANGED)
            return "failed"
        }
        const text = editor.getText()
        // A question is a turn too, or the answer to it would mean nothing.
        promptHistory = appendPromptTurn(previous, {
            ...current,
            result: text,
            ...(note ? { note } : {})
        })
        setPromptNote(note ? { text: note, prompt: text } : null)
        if (edits.length === 0) return "asked"
        showUndoToast(finish.done, editorRef, text)
        return "applied"
    }
}

const useMountedRef = () => {
    const mountedRef = useRef(true)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])
    return mountedRef
}

const SPAN_ACTIONS: { op: "detail" | "soften"; label: string; icon: LucideIcon }[] = [
    { op: "detail", label: "Detail", icon: ZoomIn },
    { op: "soften", label: "Soften", icon: ShieldCheck }
]

const SELECTION_TOOLBAR_BUTTON_CLASS =
    "h-6.5 gap-1 rounded-[var(--radius-sm)] px-2 text-xs hover:bg-accent aria-expanded:bg-accent"

// Actions for the selected text: the full set on a highlighted phrase, Change (and Keep this
// on an issue) on any other selection. Floats over the selection, or docks in the prompt card's
// bottom row on touch screens. Keyed by target, so a new selection starts fresh.
export function ImagePromptSelectionToolbar({
    target,
    placement,
    editorRef,
    onDescribeChange,
    onClose,
    issue
}: {
    target: ImagePromptSelectionTarget
    placement: SelectionToolbarPosition["placement"] | "docked"
    editorRef: EditorRef
    // Opens the instruction field limited to the selection.
    onDescribeChange?: () => void
    // Docked only: dismisses the toolbar.
    onClose?: () => void
    // The conflict or repeat group the selection belongs to, if the check found one.
    issue?: ImagePromptEditorIssue
}) {
    const runRemix = useRemixImagePrompt()
    const recompose = useRecompose(editorRef)
    const span = target.span
    // Reselecting the text while its action runs shows the spinner again.
    const owner = `selection:${target.from}:${target.to}`
    const { pendingOp, busy } = usePromptToolState(owner)
    // Cached alternatives open straight away, so cycling through them after a swap is instant.
    const [riffOptions, setRiffOptions] = useState<string[] | null>(() =>
        span
            ? (riffCache.get(riffKey(span, editorRef.current?.getText() ?? "", span.text)) ?? null)
            : null
    )
    const [riffOpen, setRiffOpen] = useState(riffOptions !== null)
    const mountedRef = useMountedRef()
    const docked = placement === "docked"

    const applyReplacement = (phrase: PromptHighlightSpan, text: string) => {
        const applied = applySpanEdits(editorRef, [toSpanEdit(phrase, text)])
        if (!applied) toast.error(PROMPT_CHANGED)
        return applied
    }

    const applyRiffOption = (option: string) => {
        if (!span) return
        // The swapped-in phrase's alternatives are the original plus the other options, so
        // cycling through them needs no new request. Written first: the swap selects the new
        // phrase, and its toolbar reads the cache when it mounts.
        riffCache.set(riffKey(span, editorRef.current?.getText() ?? "", option), [
            span.text,
            ...(riffOptions ?? []).filter((other) => other !== option)
        ])
        applyReplacement(span, option)
    }

    const handleAction = (op: "riff" | "detail" | "soften") =>
        runExclusive(owner, op, async () => {
            const editor = editorRef.current
            if (!editor || !span) return
            const prompt = editor.getText()
            const result = await runRemix({ op, prompt, spans: [toSpanInput(span)] })
            if (!result) return
            // Rewrites land even if the toolbar closed meanwhile (the editor lost focus); the
            // edit is refused if the phrase changed. Riffs wait in the cache instead.
            if (result.op === "riff") {
                riffCache.set(riffKey(span, prompt, span.text), result.options)
                if (mountedRef.current) {
                    setRiffOptions(result.options)
                    setRiffOpen(true)
                }
                return
            }
            const text =
                result.op === "detail"
                    ? result.text
                    : result.op === "soften"
                      ? result.replacements[0]
                      : undefined
            // Undo in the toast too, for touch screens without a keyboard shortcut.
            if (text && applyReplacement(span, text)) {
                showUndoToast(
                    op === "detail" ? "Phrase detailed" : "Phrase softened",
                    editorRef,
                    editorRef.current?.getText() ?? ""
                )
            }
        })

    // Riff shows or hides the alternatives, fetching them the first time; New ideas fetches more.
    const toggleRiff = () => {
        if (riffOpen) setRiffOpen(false)
        else if (riffOptions) setRiffOpen(true)
        else void handleAction("riff")
    }

    // Keeps the selection and has recompose rework the others in its group, so a partial repeat
    // ("Redhead woman" next to "red hair") loses only the repeated part.
    const handleKeep = () =>
        runExclusive(owner, "keep", async () => {
            const editor = editorRef.current
            if (!editor || !issue) return
            const prompt = editor.getText()
            // The issue can match a phrase by overlap rather than exact bounds, so its own
            // range is the one that overlaps the selection.
            const others = issue.ranges
                .filter((range) => range.to <= target.from || range.from >= target.to)
                .map((range) => prompt.slice(range.from, range.to))
            if (others.length === 0) return
            const outcome = await recompose(
                {
                    prompt,
                    instruction: buildKeepIssueInstruction(issue.kind, target.text, others)
                },
                {
                    done: issue.kind === "duplicate" ? "Repeat removed" : "Conflict resolved",
                    resolveIssues: issue.id
                }
            )
            if (outcome === "unchanged") editorRef.current?.removeIssue(issue.id)
        })

    // Docked, the row stays one line: labels show while they fit, and the buttons drop to
    // icons when a phone is too narrow for all of them.
    const rowRef = useRef<HTMLDivElement>(null)
    const [iconsOnly, setIconsOnly] = useState(false)
    // biome-ignore lint/correctness/useExhaustiveDependencies: the buttons shown change with the issue and the phrase
    useLayoutEffect(() => {
        const row = rowRef.current
        if (docked && !iconsOnly && row && row.scrollWidth > row.clientWidth) setIconsOnly(true)
    }, [docked, iconsOnly, issue, span])
    // A wider row (rotating the phone) tries the labels again.
    useEffect(() => {
        const row = rowRef.current
        if (!docked || !row) return
        let width = row.clientWidth
        const observer = new ResizeObserver(() => {
            if (row.clientWidth === width) return
            width = row.clientWidth
            setIconsOnly(false)
        })
        observer.observe(row)
        return () => observer.disconnect()
    }, [docked])

    const showRiffs = riffOpen && riffOptions !== null
    const actionButton = (
        key: string,
        label: string,
        icon: ReactNode,
        onClick: () => void,
        extra?: { "aria-expanded"?: boolean }
    ) => (
        <Button
            key={key}
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClick}
            className={cn(SELECTION_TOOLBAR_BUTTON_CLASS, docked && "h-8 px-1.5")}
            {...extra}
        >
            {pendingOp === key ? <Loader2 className="animate-spin" /> : icon}
            {iconsOnly ? <span className="sr-only">{label}</span> : label}
        </Button>
    )

    return (
        <div
            className={cn(
                "flex gap-1",
                // The action row sits nearest the text: over the extras when the toolbar is
                // below the selection or docked under the prompt, under them when it is above.
                placement === "above" ? "flex-col-reverse" : "flex-col",
                docked
                    ? "w-full min-w-0"
                    : cn(
                          "glass-raised glass-sidebar pointer-events-auto w-min max-w-[calc(100vw-1rem)] rounded-[var(--radius-md)] border p-0.5 text-foreground",
                          (showRiffs || issue?.reason) && "min-w-72"
                      )
            )}
        >
            <div
                ref={rowRef}
                role="toolbar"
                aria-label="Rewrite the Selection"
                className={cn(
                    "flex shrink-0 items-center gap-0.5 whitespace-nowrap",
                    docked ? "min-w-0 overflow-hidden" : "h-7"
                )}
            >
                {docked && onClose && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Close"
                        onClick={onClose}
                        className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                        <X />
                    </Button>
                )}
                {issue && actionButton("keep", "Keep This", <Check />, () => void handleKeep())}
                {span &&
                    actionButton("riff", "Riff", <Shuffle />, toggleRiff, {
                        "aria-expanded": showRiffs
                    })}
                {span &&
                    SPAN_ACTIONS.filter(({ op }) => op !== "soften" || span.risky).map(
                        ({ op, label, icon: Icon }) =>
                            actionButton(op, label, <Icon />, () => void handleAction(op))
                    )}
                {onDescribeChange &&
                    actionButton("change", "Change", <PencilLine />, onDescribeChange)}
            </div>
            {issue?.reason && (
                <p className="px-2 py-1 text-muted-foreground text-xs">{issue.reason}</p>
            )}
            {showRiffs && (
                <div className="flex flex-col gap-0.5">
                    <div role="group" aria-label="Alternatives" className="flex flex-col gap-0.5">
                        {riffOptions.map((option) => (
                            <button
                                key={option}
                                type="button"
                                disabled={busy}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => applyRiffOption(option)}
                                className="rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-xs outline-none transition-colors hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                    <button
                        type="button"
                        disabled={busy}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => void handleAction("riff")}
                        className="flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-muted-foreground text-xs outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent disabled:opacity-50 [&_svg]:size-3.5"
                    >
                        {pendingOp === "riff" ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <RefreshCw />
                        )}
                        New Ideas
                    </button>
                </div>
            )}
        </div>
    )
}

// The prompt card's bottom row while describing a change. With a scope, only that text changes;
// its pill drops the scope, and it drops by itself when the text is edited or replaced away.
export function ImagePromptRecomposeRow({
    editorRef,
    scope,
    prompt,
    onClose
}: {
    editorRef: EditorRef
    scope: ImagePromptRange | null
    // The prompt as it is now, to notice the scoped text disappearing.
    prompt: string
    onClose: () => void
}) {
    const recompose = useRecompose(editorRef)
    // Per field: a reopened field is not the one a cancelled change was running in.
    const owner = `recompose:${useId()}`
    const { pendingOp, busy } = usePromptToolState(owner)
    const pending = pendingOp !== null
    const [instruction, setInstruction] = useState("")
    const [scoped, setScoped] = useState(scope !== null)
    const initialScopeRef = useRef(scope)
    const inputRef = useRef<HTMLInputElement>(null)
    const mountedRef = useMountedRef()

    useEffect(() => {
        inputRef.current?.focus()
    }, [])

    // Closing the field while its change runs cancels it: the result is dropped, so the other
    // tools are free straight away.
    useEffect(() => () => releasePromptTool(owner), [owner])

    // Keep the scope visible while focus is in the field.
    useEffect(() => {
        if (!scoped) return
        const editor = editorRef.current
        editor?.setScope(initialScopeRef.current)
        return () => editor?.setScope(null)
    }, [editorRef, scoped])

    // Deleting the scoped text, or replacing the prompt, leaves the whole prompt as the scope.
    // biome-ignore lint/correctness/useExhaustiveDependencies: prompt re-checks the scope after every edit
    useEffect(() => {
        if (scoped && !editorRef.current?.getScope()) setScoped(false)
    }, [editorRef, prompt, scoped])

    const submit = () =>
        runExclusive(owner, "recompose", async () => {
            const editor = editorRef.current
            const text = instruction.trim()
            if (!editor || !text) return
            const selection = scoped ? editor.getScope() : null
            if (scoped && !selection) {
                setScoped(false)
                toast.error(PROMPT_CHANGED)
                return
            }
            const outcome = await recompose(
                { prompt: editor.getText(), instruction: text, selection },
                // Closing the field while it ran cancels the change.
                { done: "Prompt updated", shouldApply: () => mountedRef.current }
            )
            if (outcome === "unchanged") toast("Nothing to change")
            else if (outcome === "applied") onClose()
            else if (outcome === "asked") {
                // The field stays open for the answer.
                setInstruction("")
                inputRef.current?.focus()
            }
        })

    return (
        <div className="flex min-w-0 flex-1 items-center gap-1">
            <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Cancel"
                onClick={onClose}
                className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
            >
                <X />
            </Button>
            {scoped && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-sm)] bg-accent py-0.5 pr-0.5 pl-2 text-xs">
                    Selection
                    <button
                        type="button"
                        aria-label="Change the Whole Prompt Instead"
                        disabled={pending}
                        onClick={() => {
                            setScoped(false)
                            inputRef.current?.focus()
                        }}
                        className="flex size-4 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3"
                    >
                        <X />
                    </button>
                </span>
            )}
            <input
                ref={inputRef}
                value={instruction}
                readOnly={pending}
                maxLength={IMAGE_PROMPT_TYPED_INSTRUCTION_MAX_CHARS}
                aria-label="Describe a Change"
                placeholder={scoped ? "Change the selection…" : "Describe a change…"}
                onChange={(event) => setInstruction(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.preventDefault()
                        onClose()
                    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        void submit()
                    }
                }}
                className="h-8 min-w-0 flex-1 bg-transparent px-1 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm"
            />
            <Button
                type="button"
                size="icon"
                aria-label="Apply Change"
                disabled={!instruction.trim() || busy}
                onClick={() => void submit()}
                className="size-8 shrink-0"
            >
                {pending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
        </div>
    )
}

type PromptRemixOp = "shorten" | "lengthen" | "soften"

const PROMPT_ACTIONS: { op: PromptRemixOp; label: string; icon: LucideIcon; done: string }[] = [
    { op: "shorten", label: "Shorten", icon: Shrink, done: "Prompt shortened" },
    { op: "lengthen", label: "Lengthen", icon: Expand, done: "Prompt lengthened" },
    { op: "soften", label: "Soften Flagged", icon: ShieldCheck, done: "Flagged phrases softened" }
]

const MENU_OWNER = "menu"

// Whole-prompt rewrites. "Soften Flagged" rewrites only the flagged spans. Also holds the
// highlights switch.
export function ImagePromptRemixMenu({
    editorRef,
    disabled = false,
    promptReady,
    canShorten,
    highlightsOn,
    onHighlightsChange,
    onIssuesFound
}: {
    editorRef: EditorRef
    disabled?: boolean
    // False while the prompt is too short or too long to rewrite.
    promptReady: boolean
    // Shorten also takes prompts over the other tools' limit.
    canShorten: boolean
    highlightsOn: boolean
    onHighlightsChange: (on: boolean) => void
    // A check found issues and marked them.
    onIssuesFound?: () => void
}) {
    const runRemix = useRemixImagePrompt()
    const recompose = useRecompose(editorRef)
    const checkIssues = useAction(api.image_prompt_tools_node.checkImagePromptIssues)
    const { pendingOp, busy } = usePromptToolState(MENU_OWNER)
    const [hasFlagged, setHasFlagged] = useState(false)
    const [canCheck, setCanCheck] = useState(false)
    const [hasIssues, setHasIssues] = useState(false)

    // Resolves every issue from the last check in one recompose call, then clears the marks.
    // It never re-checks; Undo restores the prompt and the marks, and Keep this still decides
    // one at a time.
    const handleResolve = () =>
        runExclusive(MENU_OWNER, "resolve", async () => {
            const editor = editorRef.current
            if (!editor) return
            const prompt = editor.getText()
            const issues = editor.getIssues()
            if (issues.length === 0) return
            const instruction = buildResolveIssuesInstruction(
                issues.map((issue) => ({
                    kind: issue.kind,
                    texts: issue.ranges.map((range) => prompt.slice(range.from, range.to))
                }))
            )
            if (instruction.length > IMAGE_PROMPT_INSTRUCTION_MAX_CHARS) {
                toast.error("Too many issues to resolve at once. Use Keep this on a few first.")
                return
            }
            const outcome = await recompose(
                { prompt, instruction },
                { done: "Issues resolved", resolveIssues: "all" }
            )
            if (outcome === "unchanged") toast("Nothing to change")
        })

    // On demand only: the result is marked in the editor and never re-checked automatically.
    const handleCheck = () =>
        runExclusive(MENU_OWNER, "check", async () => {
            const editor = editorRef.current
            if (!editor) return
            const prompt = editor.getText()
            // Spans edited down to whitespace are not phrases any more.
            const spans = editor
                .getMappedSpans()
                .filter((span) => span.text.trim())
                .map(toSpanInput)
            if (spans.length < 2) return
            const issues = await callPromptTool(
                "check",
                () => checkIssues({ prompt, spans }),
                CHECK_FAILED
            )
            if (!issues) return
            const current = editorRef.current
            if (!current || current.getText() !== prompt) {
                toast.error(PROMPT_CHANGED)
                return
            }
            current.setIssues(issues)
            if (issues.length === 0) toast("No conflicts or repeats")
            else onIssuesFound?.()
        })

    const handleAction = ({ op, done }: (typeof PROMPT_ACTIONS)[number]) =>
        runExclusive(MENU_OWNER, op, async () => {
            const editor = editorRef.current
            if (!editor) return
            const prompt = editor.getText()
            const flagged = editor.getMappedSpans().filter((span) => span.risky && span.text.trim())
            if (op === "soften" && flagged.length === 0) return
            const result = await runRemix({
                op,
                prompt,
                ...(op === "soften" ? { spans: flagged.map(toSpanInput) } : {})
            })
            if (!result) return

            // Each edit carries the text it was made for, so a prompt edited meanwhile is
            // refused instead of overwritten.
            let applied = false
            if (result.op === "shorten" && result.prompt === prompt) {
                toast("Nothing to shorten")
                return
            }
            if (result.op === "shorten" || result.op === "lengthen") {
                applied =
                    editorRef.current?.applyEdits(
                        [{ from: 0, to: prompt.length, expected: prompt, text: result.prompt }],
                        { clearHighlights: true, resolveIssues: "all" }
                    ) ?? false
            } else if (result.op === "soften") {
                applied = applySpanEdits(
                    editorRef,
                    flagged.map((span, index) =>
                        toSpanEdit(span, result.replacements[index] ?? "")
                    ),
                    { showChanges: true }
                )
            }
            const current = editorRef.current
            if (!applied || !current) {
                toast.error(PROMPT_CHANGED)
                return
            }
            showUndoToast(done, editorRef, current.getText())
        })

    return (
        <DropdownMenu
            onOpenChange={(open) => {
                if (!open) return
                // Spans edited down to whitespace are not phrases any more.
                const spans = (editorRef.current?.getMappedSpans() ?? []).filter((span) =>
                    span.text.trim()
                )
                setHasFlagged(spans.some((span) => span.risky))
                setCanCheck(spans.length >= 2)
                setHasIssues((editorRef.current?.getIssues().length ?? 0) > 0)
            }}
        >
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remix Prompt"
                    disabled={disabled || busy}
                    className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                >
                    {pendingOp ? <Loader2 className="animate-spin" /> : <WandSparkles />}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {PROMPT_ACTIONS.filter(({ op }) => op !== "soften" || hasFlagged).map((action) => {
                    const Icon = action.icon
                    return (
                        <DropdownMenuItem
                            key={action.op}
                            disabled={!(action.op === "shorten" ? canShorten : promptReady)}
                            onSelect={() => void handleAction(action)}
                        >
                            <Icon />
                            {action.label}
                        </DropdownMenuItem>
                    )
                })}
                {canCheck && (
                    <DropdownMenuItem disabled={!promptReady} onSelect={() => void handleCheck()}>
                        <Scale />
                        Check for Issues
                    </DropdownMenuItem>
                )}
                {hasIssues && (
                    <DropdownMenuItem disabled={!promptReady} onSelect={() => void handleResolve()}>
                        <ListChecks />
                        Resolve Issues
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {/* Icon first and the tick on the right, like the reasoning effort picker. */}
                <DropdownMenuItem
                    role="menuitemcheckbox"
                    aria-checked={highlightsOn}
                    onSelect={() => onHighlightsChange(!highlightsOn)}
                >
                    <Highlighter />
                    <span className="flex-1">Highlights</span>
                    {highlightsOn && <Check />}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
