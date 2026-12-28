import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Button } from "@/components/ui/button"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList
} from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import {
    ResponsivePopover,
    ResponsivePopoverContent,
    ResponsivePopoverTrigger
} from "@/components/ui/responsive-popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type {
    ComfyChoiceControl,
    ComfyControl,
    ComfyNumberControl,
    ComfyValue,
    ComfyWorkflow
} from "@/convex/lib/comfyui_proxy"
import {
    type ComfyModel,
    createComfySeed,
    formatComfyName,
    getComfySectionSummary,
    getComfyValue,
    getVisibleComfyControls,
    isComfySettingsChanged,
    parseComfySeed,
    useComfyModelSettings,
    useComfyUIStore,
    useComfyWorkflow
} from "@/lib/comfyui"
import { cn } from "@/lib/utils"
import { Check, ChevronRight, ChevronsUpDown, Dices, RotateCcw } from "lucide-react"
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react"
import {
    ModelPageHeader,
    ModelSettingTabs,
    PAGE_TRANSITION_CLASS,
    SECTION_LABEL_CLASS,
    SIDEBAR_TRACK_CLASS
} from "./image-sidebar-parts"

// Stands in until a workflow has been read once.
const NO_CONTROLS: ComfyWorkflow = { id: "", maxReferenceImages: 0, controls: [], sections: [] }
const SEED_OPTIONS = ["random", "fixed"] as const
const FIELD_CLASS = "h-8 rounded-[var(--radius-md)]"

function ChoiceField({
    control,
    value,
    onChange
}: {
    control: ComfyChoiceControl
    value: string
    onChange: (value: string) => void
}) {
    const id = useId()
    const [open, setOpen] = useState(false)

    return (
        <section className="flex flex-col gap-2">
            <h3 id={id} className={SECTION_LABEL_CLASS}>
                {control.label}
            </h3>
            <ResponsivePopover open={open} onOpenChange={setOpen}>
                <ResponsivePopoverTrigger asChild>
                    <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        aria-labelledby={id}
                        className={cn(FIELD_CLASS, "w-full justify-between px-3 font-normal")}
                    >
                        <span className="truncate">{formatComfyName(value)}</span>
                        <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
                    </Button>
                </ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    title={control.label}
                    align="start"
                    collisionPadding={16}
                    className="z-[91] p-0 md:w-(--radix-popover-trigger-width) md:min-w-72"
                    overlayClassName="z-[90]"
                >
                    <Command className="bg-transparent">
                        <CommandInput placeholder={`Search ${control.options.length} options`} />
                        <CommandList>
                            <CommandEmpty>No matches</CommandEmpty>
                            <CommandGroup>
                                {control.options.map((option) => (
                                    <CommandItem
                                        key={option}
                                        value={`${formatComfyName(option)} ${option}`}
                                        onSelect={() => {
                                            onChange(option)
                                            setOpen(false)
                                        }}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm">
                                                {formatComfyName(option)}
                                            </div>
                                            <div className="truncate font-mono text-muted-foreground text-xs">
                                                {option}
                                            </div>
                                        </div>
                                        {option === value && <Check className="size-4 shrink-0" />}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        </CommandList>
                    </Command>
                </ResponsivePopoverContent>
            </ResponsivePopover>
        </section>
    )
}

// Drag for a rough value, or type an exact one over the number.
function NumberField({
    control,
    value,
    onChange
}: {
    control: ComfyNumberControl
    value: number
    onChange: (value: number) => void
}) {
    const id = useId()
    // What's being typed, or null when the number isn't being edited.
    const [draft, setDraft] = useState<string | null>(null)
    const [sliderMin, sliderMax] = control.slider
    const text = draft ?? String(value)

    const commit = () => {
        const parsed = draft === null || !draft.trim() ? Number.NaN : Number(draft)
        setDraft(null)
        if (!Number.isFinite(parsed)) return
        const rounded = Number.isInteger(control.step) ? Math.round(parsed) : parsed
        onChange(Math.min(control.max, Math.max(control.min, rounded)))
    }

    return (
        <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
                <label htmlFor={id} className={SECTION_LABEL_CLASS}>
                    {control.label}
                </label>
                <input
                    id={id}
                    type="text"
                    inputMode="decimal"
                    value={text}
                    // Browsers without field-sizing fall back to `size`.
                    size={Math.max(text.length, 3)}
                    onFocus={(event) => {
                        setDraft(String(value))
                        event.currentTarget.select()
                    }}
                    onChange={(event) => setDraft(event.target.value)}
                    onBlur={commit}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur()
                    }}
                    className={cn(
                        "field-sizing-content min-w-10 rounded-[var(--radius-sm)] px-2 py-1 text-center font-medium text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                        SIDEBAR_TRACK_CLASS
                    )}
                />
            </div>
            <Slider
                aria-label={control.label}
                value={[Math.min(sliderMax, Math.max(sliderMin, value))]}
                min={sliderMin}
                max={sliderMax}
                step={control.step}
                onValueChange={([next]) => {
                    if (typeof next === "number") onChange(Number(next.toFixed(4)))
                }}
                className="**:data-[slot=slider-track]:bg-black/12 dark:**:data-[slot=slider-track]:bg-white/12"
            />
        </section>
    )
}

function SwitchField({
    label,
    checked,
    onChange
}: {
    label: string
    checked: boolean
    onChange: (checked: boolean) => void
}) {
    const id = useId()
    return (
        <label htmlFor={id} className="flex items-center justify-between gap-3">
            <span className={SECTION_LABEL_CLASS}>{label}</span>
            <Switch id={id} checked={checked} onCheckedChange={onChange} />
        </label>
    )
}

function TextField({
    label,
    value,
    onChange
}: {
    label: string
    value: string
    onChange: (value: string) => void
}) {
    const id = useId()
    return (
        <section className="flex flex-col gap-2">
            <label htmlFor={id} className={SECTION_LABEL_CLASS}>
                {label}
            </label>
            <Textarea
                id={id}
                rows={1}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="max-h-40 min-h-8 resize-none rounded-[var(--radius-md)] py-1.5 md:text-sm"
            />
        </section>
    )
}

function ControlField({
    control,
    value,
    onChange
}: {
    control: ComfyControl
    value: ComfyValue
    onChange: (value: ComfyValue) => void
}) {
    switch (control.type) {
        case "choice":
            return <ChoiceField control={control} value={String(value)} onChange={onChange} />
        case "number":
            return <NumberField control={control} value={Number(value)} onChange={onChange} />
        case "switch":
            return (
                <SwitchField label={control.label} checked={value === true} onChange={onChange} />
            )
        case "text":
            return <TextField label={control.label} value={String(value)} onChange={onChange} />
    }
}

function SeedField({
    seed,
    variants,
    onChange
}: {
    seed: string | null
    variants: number
    onChange: (seed: string | null) => void
}) {
    const isFixed = seed !== null
    // Kept while the seed is random, so switching back finds the same one.
    const [lastSeed, setLastSeed] = useState(seed ?? "")

    const pick = (next: string) => {
        setLastSeed(next)
        onChange(next)
    }

    return (
        <div>
            <ModelSettingTabs
                label="Seed"
                value={isFixed ? "fixed" : "random"}
                options={SEED_OPTIONS}
                onChange={(option) =>
                    option === "random" ? onChange(null) : pick(lastSeed || createComfySeed())
                }
            />
            <AnimatedCollapsible open={isFixed} contentClassName="-mx-1 px-1 pb-1">
                <div inert={!isFixed} className="flex flex-col gap-2 pt-2">
                    <div className="flex items-center gap-1">
                        <Input
                            aria-label="Seed"
                            inputMode="numeric"
                            value={seed ?? lastSeed}
                            onChange={(event) => pick(parseComfySeed(event.target.value))}
                            onBlur={() => {
                                if (isFixed && !seed) pick(createComfySeed())
                            }}
                            className={cn(FIELD_CLASS, "tabular-nums md:text-sm")}
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="New Seed"
                            onClick={() => pick(createComfySeed())}
                            className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                        >
                            <Dices />
                        </Button>
                    </div>
                    {variants > 1 && (
                        <p className="text-muted-foreground text-xs">
                            Each extra variant adds 1 to the seed.
                        </p>
                    )}
                </div>
            </AnimatedCollapsible>
        </div>
    )
}

// A ComfyUI model's settings, in place of a hosted model's page. The controls come from its
// workflow, with the ones people rarely touch one level further down.
export function ComfyModelPage({
    model,
    variants,
    variantsControl,
    backButtonRef,
    onBack,
    onRemove
}: {
    model: ComfyModel
    variants: number
    variantsControl: ReactNode
    backButtonRef: Ref<HTMLButtonElement>
    onBack: () => void
    onRemove?: () => void
}) {
    const settings = useComfyModelSettings(model.id)
    const setSeed = useComfyUIStore((state) => state.setSeed)
    const setValue = useComfyUIStore((state) => state.setValue)
    const resetSettings = useComfyUIStore((state) => state.resetSettings)
    const [sectionId, setSectionId] = useState<string | null>(null)
    const previousSectionIdRef = useRef<string | null>(null)
    const mainPageRef = useRef<HTMLDivElement>(null)
    const sectionBackButtonRef = useRef<HTMLButtonElement>(null)

    // Same focus handoff as the model list and this page.
    useEffect(() => {
        const previousSectionId = previousSectionIdRef.current
        previousSectionIdRef.current = sectionId
        if (sectionId) {
            sectionBackButtonRef.current?.focus({ preventScroll: true })
        } else if (previousSectionId) {
            mainPageRef.current
                ?.querySelector<HTMLElement>(`[data-section-row="${previousSectionId}"]`)
                ?.focus({ preventScroll: true })
        }
    }, [sectionId])

    const { workflow: known, error, retry } = useComfyWorkflow(model.workflowId)
    const workflow = known ?? NO_CONTROLS
    // Controls from last time stay usable while the server is off. Its own complaint about the
    // workflow always shows, since a run would fail with it.
    const problem = known ? known.problem : error

    const { values } = settings
    const openSection = workflow.sections.find((section) => section.id === sectionId)
    const isSectionOpen = openSection !== undefined
    const isChanged = isComfySettingsChanged(workflow, settings)
    // A section whose controls all belong to something switched off has nothing to open.
    const sections = workflow.sections.filter(
        (section) => getVisibleComfyControls(workflow, section.controls, values).length > 0
    )

    const renderControls = (controls: readonly ComfyControl[]) =>
        getVisibleComfyControls(workflow, controls, values).map((control) => (
            <ControlField
                key={control.id}
                control={control}
                value={getComfyValue(control, values)}
                onChange={(value) => setValue(model.id, control.id, value)}
            />
        ))

    return (
        <div className="relative h-full">
            <div
                className={cn("absolute inset-0", isSectionOpen && "pointer-events-none invisible")}
            >
                <div
                    ref={mainPageRef}
                    className={cn(
                        "scrollbar-hide h-full overflow-y-auto overscroll-contain",
                        PAGE_TRANSITION_CLASS,
                        isSectionOpen ? "-translate-x-4 opacity-0" : "translate-x-0 opacity-100"
                    )}
                >
                    <div className="flex flex-col gap-6 pt-1 pb-24">
                        <ModelPageHeader
                            title={model.name}
                            backLabel="Back to Models"
                            backButtonRef={backButtonRef}
                            onBack={onBack}
                            onRemove={onRemove}
                        />
                        <div className="flex flex-col gap-6 px-4">
                            {variantsControl}
                            <SeedField
                                key={model.id}
                                seed={settings.seed}
                                variants={variants}
                                onChange={(seed) => setSeed(model.id, seed)}
                            />
                            {problem ? (
                                <div role="alert" className="flex flex-col items-start gap-2">
                                    <p className="text-muted-foreground text-sm">{problem}</p>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => void retry()}
                                    >
                                        Try Again
                                    </Button>
                                </div>
                            ) : (
                                !known && (
                                    <div className="flex flex-col gap-6" aria-hidden="true">
                                        <Skeleton className="h-10 w-full" />
                                        <Skeleton className="h-10 w-full" />
                                        <Skeleton className="h-10 w-full" />
                                    </div>
                                )
                            )}
                            {renderControls(workflow.controls)}
                            <div className="-mx-2 flex flex-col">
                                {sections.map((section) => {
                                    const summary = getComfySectionSummary(
                                        workflow,
                                        section,
                                        values
                                    )
                                    return (
                                        <button
                                            key={section.id}
                                            type="button"
                                            data-section-row={section.id}
                                            onClick={() => setSectionId(section.id)}
                                            className="flex min-h-11 items-center gap-2 rounded-[var(--radius-lg)] py-2 pr-1.5 pl-2 text-left outline-none transition-colors hover:bg-sidebar-accent/50 focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                                        >
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span className="font-medium">{section.title}</span>
                                                {summary && (
                                                    <span className="truncate text-muted-foreground text-xs">
                                                        {summary}
                                                    </span>
                                                )}
                                            </span>
                                            <ChevronRight className="size-4 shrink-0 opacity-60" />
                                        </button>
                                    )
                                })}
                            </div>
                            {isChanged && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => resetSettings(model.id)}
                                    className="-mx-2 self-start text-muted-foreground hover:text-foreground"
                                >
                                    <RotateCcw />
                                    Reset to Defaults
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <div
                className={cn(
                    "absolute inset-0",
                    !isSectionOpen && "pointer-events-none invisible"
                )}
            >
                <div
                    className={cn(
                        "scrollbar-hide h-full overflow-y-auto overscroll-contain",
                        PAGE_TRANSITION_CLASS,
                        isSectionOpen ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0"
                    )}
                >
                    {openSection && (
                        <div className="flex flex-col gap-6 pt-1 pb-24">
                            <ModelPageHeader
                                title={openSection.title}
                                backLabel={`Back to ${model.name}`}
                                backButtonRef={sectionBackButtonRef}
                                onBack={() => setSectionId(null)}
                            />
                            <div className="flex flex-col gap-6 px-4">
                                {renderControls(openSection.controls)}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
