import { ErrorHeading } from "@/components/error-heading"
import { CHIP_CLASS, CHIP_TINT_CLASS, FEATURE_COLORS } from "@/components/model-feature-chip"
import { getProviderSectionIcon } from "@/components/model-picker-icons"
import { SPOTLIGHT_CARD_CLASS } from "@/components/renderers/spotlight-frame"
import { SettingsFormActions } from "@/components/settings/settings-section"
import { AnimatedCollapsible } from "@/components/ui/animated-collapsible"
import { Select, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { sortReasoningEfforts } from "@/convex/lib/models/reasoning"
import type { ReasoningEffort } from "@/lib/model-store"
import { type CustomModelFormData, getReasoningEffortIcon } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import { BookOpen, type LucideIcon, MessageSquareText, Pencil, Server, Unplug } from "lucide-react"
import { LayoutGroup, motion } from "motion/react"
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import {
    AbilityChips,
    CatalogModelPicker,
    InlineTextField,
    OpenRouterHint,
    ProviderOptions,
    SourceFields,
    VisibilitySwitch
} from "./fields"
import {
    type CurrentProviders,
    type CustomModelFormState,
    useCustomModelForm
} from "./use-custom-model-form"

export { EMPTY_CUSTOM_MODEL } from "./use-custom-model-form"

// Text on the page that takes typing. The fill on hover and focus is what marks it as a field.
const INLINE_FIELD_CLASS =
    "-mx-2 w-[calc(100%+1rem)] rounded-[var(--radius-md)] bg-transparent px-2 outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted/50 focus:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"

const DETAIL_CHIP_STYLE = { "--feature-color": "var(--muted-foreground)" } as CSSProperties
const DETAIL_CHIP_CLASS = cn(
    CHIP_CLASS,
    CHIP_TINT_CLASS,
    "transition-shadow focus-within:ring-[3px] focus-within:ring-ring/50"
)

const REASONING_LEVEL_LABELS: Record<ReasoningEffort, string> = {
    off: "Off",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra High",
    max: "Max"
}
const REASONING_LEVELS = Object.keys(REASONING_LEVEL_LABELS) as ReasoningEffort[]

// How much of the ring each level fills, so the levels read as a scale.
const REASONING_FILL: Record<ReasoningEffort, number> = {
    off: 0,
    minimal: 0.1,
    low: 0.2,
    medium: 0.5,
    high: 0.8,
    xhigh: 0.95,
    max: 1
}
const DIAL_RADIUS = 26
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS

function Section({
    title,
    titleId,
    children
}: {
    title: string
    titleId?: string
    children: ReactNode
}) {
    return (
        <section>
            <h4 id={titleId} className="font-semibold text-base">
                {title}
            </h4>
            {children}
        </section>
    )
}

// The benchmark ring from the picker's model details, as a switch for one reasoning level.
function ReasoningDial({
    level,
    pressed,
    isDefault,
    disabled,
    onToggle
}: {
    level: ReasoningEffort
    pressed: boolean
    isDefault: boolean
    disabled: boolean
    onToggle: () => void
}) {
    const Icon = getReasoningEffortIcon(level)

    return (
        <button
            type="button"
            aria-pressed={pressed}
            disabled={disabled}
            onClick={onToggle}
            className={cn(
                "group flex flex-col items-center gap-2 rounded-[var(--radius-md)] py-1 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                pressed ? "text-foreground" : "text-muted-foreground enabled:hover:text-foreground"
            )}
        >
            <span
                className={cn(
                    "relative flex size-14 items-center justify-center transition-[color,opacity]",
                    pressed
                        ? "text-[var(--feature-color)]"
                        : "opacity-50 group-enabled:group-hover:opacity-80"
                )}
            >
                <svg
                    className="absolute inset-0 size-full -rotate-90"
                    viewBox="0 0 64 64"
                    aria-hidden="true"
                >
                    <circle
                        cx="32"
                        cy="32"
                        r={DIAL_RADIUS}
                        fill="currentColor"
                        fillOpacity={isDefault ? 0.2 : 0}
                        className="transition-[fill-opacity] duration-200"
                        stroke="currentColor"
                        strokeOpacity={pressed && REASONING_FILL[level] > 0 ? 0.2 : 0.4}
                        strokeWidth="5"
                    />
                    {pressed && REASONING_FILL[level] > 0 && (
                        <circle
                            cx="32"
                            cy="32"
                            r={DIAL_RADIUS}
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="5"
                            strokeDasharray={DIAL_CIRCUMFERENCE}
                            strokeDashoffset={DIAL_CIRCUMFERENCE * (1 - REASONING_FILL[level])}
                        />
                    )}
                </svg>
                <Icon className="size-5" />
            </span>
            <span className="whitespace-nowrap font-medium text-xs">
                {REASONING_LEVEL_LABELS[level]}
            </span>
        </button>
    )
}

// Under each level in use: a radio dot, or the Default marker, which slides to the level picked.
function DefaultLevelRadio({
    name,
    level,
    checked,
    onSelect
}: {
    name: string
    level: ReasoningEffort
    checked: boolean
    onSelect: () => void
}) {
    return (
        <label className="group/default relative flex h-7 w-full cursor-pointer items-center justify-center">
            <input
                type="radio"
                name={name}
                checked={checked}
                onChange={onSelect}
                aria-label={`Default to ${REASONING_LEVEL_LABELS[level]}`}
                className="peer sr-only"
            />
            {checked ? (
                <motion.span
                    layoutId="default-level"
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className={cn(
                        "rounded-full border px-2 py-0.5 font-medium text-xs peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
                        CHIP_TINT_CLASS
                    )}
                >
                    Default
                </motion.span>
            ) : (
                <span className="size-2.5 rounded-full border-[1.5px] border-muted-foreground/60 transition-colors group-hover/default:border-[var(--feature-color)] group-hover/default:bg-[var(--feature-color)]" />
            )}
        </label>
    )
}

// Levels fixed by the server only get dials when there are some to choose a default from. An
// on/off model would otherwise show a lone "Off" that reads as reasoning being off.
function ReasoningCard({ idPrefix, state }: { idPrefix: string; state: CustomModelFormState }) {
    const { update, hasFixedReasoningLevels: isFixed } = state
    const levels = state.reasoningEfforts ?? []
    // Chats start on the lowest level when no default is saved.
    const defaultLevel = state.defaultReasoningEffort ?? levels[0]
    const options = isFixed ? levels : REASONING_LEVELS
    const hasEffortLevels = levels.some((level) => level !== "off")

    const toggle = (level: ReasoningEffort) =>
        update({
            reasoningEfforts: sortReasoningEfforts(
                levels.includes(level)
                    ? levels.filter((item) => item !== level)
                    : [...levels, level]
            )
        })

    return (
        <div
            className={cn("space-y-4 p-4", SPOTLIGHT_CARD_CLASS)}
            style={{ "--feature-color": FEATURE_COLORS.reasoning } as CSSProperties}
        >
            {(!isFixed || hasEffortLevels) && (
                <LayoutGroup id={`${idPrefix}-reasoning`}>
                    <div
                        role="group"
                        aria-labelledby={`${idPrefix}-reasoning`}
                        className="grid grid-cols-4 gap-y-3 sm:grid-cols-7"
                    >
                        {options.map((level) => {
                            const pressed = levels.includes(level)
                            const isDefault = hasEffortLevels && level === defaultLevel
                            return (
                                <div key={level} className="flex flex-col items-center gap-1">
                                    <ReasoningDial
                                        level={level}
                                        pressed={pressed}
                                        isDefault={isDefault}
                                        disabled={isFixed}
                                        onToggle={() => toggle(level)}
                                    />
                                    {hasEffortLevels && pressed && (
                                        <DefaultLevelRadio
                                            name={`${idPrefix}-default-level`}
                                            level={level}
                                            checked={isDefault}
                                            onSelect={() =>
                                                update({ defaultReasoningEffort: level })
                                            }
                                        />
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </LayoutGroup>
            )}
            {!hasEffortLevels && (
                <p className="text-muted-foreground text-xs">
                    {levels.includes("off")
                        ? "Reasoning can be turned on or off."
                        : isFixed
                          ? "Reasoning is always on."
                          : "Reasoning is always on. Pick levels to choose between them in chat."}
                </p>
            )}
        </div>
    )
}

const compactTokens = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1
})

// Reads "128000", "128,000" and "128K", since the chips themselves say "128K".
const parseTokens = (text: string) => {
    const [, amount, unit] = text.replace(/[\s,]/g, "").match(/^(\d+(?:\.\d+)?)\.?([km]?)/i) ?? []
    if (!amount) return ""
    const scale = { k: 1000, m: 1_000_000 }[unit.toLowerCase()] ?? 1
    return String(Math.round(Number(amount) * scale))
}

// A token count that reads as "128K" until it's being edited.
function TokenChip({
    icon: Icon,
    label,
    id,
    value,
    onChange
}: {
    icon: LucideIcon
    label: string
    id: string
    value: string
    onChange: (value: string) => void
}) {
    // What's being typed, or null when the field isn't being edited.
    const [draft, setDraft] = useState<string | null>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const isEditing = draft !== null
    const text = draft ?? (value && compactTokens.format(Number(value)))

    // Swapping in the raw number drops the selection that tabbing in makes, so typing would
    // add to the old number instead of replacing it.
    useLayoutEffect(() => {
        if (isEditing) inputRef.current?.select()
    }, [isEditing])

    return (
        <label
            htmlFor={id}
            className={cn(DETAIL_CHIP_CLASS, "cursor-text hover:text-foreground")}
            style={DETAIL_CHIP_STYLE}
        >
            <Icon className="size-4" />
            <span>
                <span className="opacity-70">{label} </span>
                <input
                    ref={inputRef}
                    id={id}
                    type="text"
                    inputMode="numeric"
                    value={text}
                    onFocus={() => setDraft(value)}
                    onBlur={() => setDraft(null)}
                    onChange={(event) => {
                        setDraft(event.target.value)
                        onChange(parseTokens(event.target.value))
                    }}
                    // Browsers without field-sizing fall back to `size`.
                    size={Math.max(text.length, 1)}
                    className="field-sizing-content min-w-[2ch] tabular-nums outline-none"
                />
            </span>
        </label>
    )
}

// The page the model picker shows for a model, with every part of it editable.
export function CustomModelForm({
    idPrefix,
    initial,
    providerOptions,
    currentProviders,
    saveLabel,
    savingLabel,
    onSave,
    onCancel
}: {
    idPrefix: string
    initial: CustomModelFormData
    providerOptions: string[]
    currentProviders: CurrentProviders
    saveLabel?: string
    savingLabel?: string
    onSave: (data: CustomModelFormData) => Promise<void>
    onCancel: () => void
}) {
    const state = useCustomModelForm({ initial, providerOptions, currentProviders, onSave })
    const { form, update, catalog, showsDetails } = state

    return (
        <div className="space-y-6 rounded-[var(--radius-xl)] border border-[color-mix(in_oklab,var(--foreground)_14%,transparent)] bg-card p-4 shadow-md sm:p-5 dark:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--background))]">
            <div className="flex items-center gap-4">
                <div className="flex w-12 shrink-0 items-center justify-center">
                    {getProviderSectionIcon(form.providerId, undefined, "size-12")}
                </div>
                {showsDetails ? (
                    <>
                        <div className="min-w-0 flex-1">
                            <InlineTextField
                                id={`${idPrefix}-name`}
                                label="Name"
                                value={form.name}
                                onChange={(name) => update({ name })}
                                placeholder="GPT 9 Supernova"
                                className="font-semibold text-lg"
                            />
                            {state.isLoadingOllamaModels && !form.modelId ? (
                                <div className="flex h-7 items-center">
                                    <Skeleton className="h-4 w-48 max-w-full" />
                                </div>
                            ) : catalog ? (
                                <CatalogModelPicker
                                    id={`${idPrefix}-model-id`}
                                    value={form.modelId}
                                    catalog={catalog}
                                    variant="ghost"
                                    aria-label="Change Model"
                                    className="-mx-2 h-7 w-auto max-w-[calc(100%+1rem)] justify-start gap-1 px-2 text-muted-foreground has-[>svg]:px-2"
                                />
                            ) : (
                                <InlineTextField
                                    id={`${idPrefix}-model-id`}
                                    label="Model"
                                    value={form.modelId}
                                    onChange={(modelId) => update({ modelId })}
                                    placeholder="gpt-9-supernova"
                                    className="h-7 text-muted-foreground"
                                    inputClassName="font-mono text-sm"
                                />
                            )}
                        </div>
                        <div className="self-start pt-1">
                            <VisibilitySwitch idPrefix={idPrefix} state={state} />
                        </div>
                    </>
                ) : (
                    <h3 className="font-semibold text-lg">New Model</h3>
                )}
            </div>

            {showsDetails ? (
                <>
                    <section>
                        <label
                            htmlFor={`${idPrefix}-description`}
                            className="flex w-fit cursor-text items-center gap-1.5 font-semibold text-base"
                        >
                            Description
                            <Pencil aria-hidden="true" className="size-3.5 text-muted-foreground" />
                        </label>
                        <textarea
                            id={`${idPrefix}-description`}
                            value={form.description ?? ""}
                            onChange={(event) => update({ description: event.target.value })}
                            placeholder="What this model is good at"
                            maxLength={300}
                            rows={1}
                            className={cn(
                                INLINE_FIELD_CLASS,
                                "field-sizing-content mt-1 block resize-none py-1 text-muted-foreground text-sm leading-7 focus:text-foreground"
                            )}
                        />
                    </section>

                    <Section title="Features" titleId={`${idPrefix}-abilities`}>
                        <AbilityChips state={state} labelledBy={`${idPrefix}-abilities`} />
                    </Section>

                    <div>
                        <Section title="Details">
                            <div className="mt-3 flex flex-wrap gap-2">
                                <Select value={form.providerId} onValueChange={state.setProvider}>
                                    <SelectTrigger
                                        aria-label="Provider"
                                        className={cn(
                                            DETAIL_CHIP_CLASS,
                                            "shadow-none data-[size=default]:h-auto [&_svg:not([class*='text-'])]:text-current"
                                        )}
                                        style={DETAIL_CHIP_STYLE}
                                    >
                                        <Server className="size-4" />
                                        <SelectValue />
                                    </SelectTrigger>
                                    <ProviderOptions
                                        state={state}
                                        currentProviders={currentProviders}
                                    />
                                </Select>
                                <TokenChip
                                    icon={BookOpen}
                                    label="Context"
                                    id={`${idPrefix}-context`}
                                    value={state.contextLength}
                                    onChange={state.setContextLength}
                                />
                                <TokenChip
                                    icon={MessageSquareText}
                                    label="Max Output"
                                    id={`${idPrefix}-max-tokens`}
                                    value={state.maxTokens}
                                    onChange={state.setMaxTokens}
                                />
                            </div>
                            <div className="mt-3 empty:hidden">
                                <OpenRouterHint state={state} />
                            </div>
                        </Section>
                        {/* Stays mounted so the card opens smoothly when the request fails. */}
                        <AnimatedCollapsible
                            open={Boolean(state.ollamaError)}
                            contentClassName="pt-6"
                        >
                            {state.ollamaError && (
                                <div role="alert" className={cn(SPOTLIGHT_CARD_CLASS, "p-4")}>
                                    <ErrorHeading icon={Unplug} title={state.ollamaError} />
                                </div>
                            )}
                        </AnimatedCollapsible>
                    </div>

                    {state.showsReasoningLevels && (
                        <Section title="Reasoning Levels" titleId={`${idPrefix}-reasoning`}>
                            <div className="mt-3">
                                <ReasoningCard idPrefix={idPrefix} state={state} />
                            </div>
                        </Section>
                    )}
                </>
            ) : (
                <SourceFields
                    idPrefix={idPrefix}
                    state={state}
                    currentProviders={currentProviders}
                />
            )}

            <SettingsFormActions
                isSaving={state.isSaving}
                canSave={state.canSave}
                saveLabel={saveLabel}
                savingLabel={savingLabel}
                onSave={() => void state.save()}
                onCancel={onCancel}
            />
        </div>
    )
}
