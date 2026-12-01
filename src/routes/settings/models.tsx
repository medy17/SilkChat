import { OllamaIcon, OpenRouterIcon } from "@/components/brand-icons"
import { ModelCostIndicator } from "@/components/model-cost-indicator"
import { ModelExpiryBadge } from "@/components/model-expiry-badge"
import { getProviderIcon } from "@/components/model-picker-icons"
import {
    type ReorderableFavoriteItem,
    ReorderableFavoritesList,
    SettingsFavoriteStarButton
} from "@/components/settings/reorderable-favorites-list"
import {
    SettingsFormActions,
    SettingsSectionHeader,
    StatusDot
} from "@/components/settings/settings-section"
import { ModelListSkeleton } from "@/components/settings/settings-skeletons"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList
} from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/convex/_generated/api"
import { type SharedModel, isChatModel } from "@/convex/lib/models"
import {
    DEFAULT_OLLAMA_CONTEXT_LENGTH,
    OLLAMA_PROVIDER_ID,
    type OllamaModelEntry
} from "@/convex/lib/ollama"
import type { ModelAbility, StoredModelAbility } from "@/convex/schema/settings"
import { useSession } from "@/hooks/auth-hooks"
import { useCapAlignedIcon } from "@/hooks/use-cap-aligned-icon"
import { useModelFavorites } from "@/hooks/use-model-favorites"
import { getFavoriteModelIdsByRecentlyAdded } from "@/lib/model-favorites"
import {
    type CustomModelFormData,
    type DisplayModel,
    getAbilityIcon,
    getAbilityLabel,
    getModelRoutingDisabledReason,
    getProviderDisplayName,
    isCustomModelProviderAvailable,
    isImageGenerationCapableModel,
    isSupportedCustomModelCoreProvider,
    useAvailableModels
} from "@/lib/models-providers-shared"
import type { ReasoningEffort } from "@/lib/model-store"
import { useSharedModels } from "@/lib/shared-models"
import { MAX_FAVORITES } from "@/lib/synced-favorites"
import { cn } from "@/lib/utils"
import { sortReasoningEfforts } from "@/convex/lib/models/reasoning"
import { useConvexQuery } from "@convex-dev/react-query"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { useAction, useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { ConvexError } from "convex/values"
import {
    ArrowLeft,
    Boxes,
    Check,
    ChevronRight,
    ChevronsUpDown,
    CircleOff,
    Image,
    type LucideIcon,
    Pencil,
    Plus,
    Puzzle,
    Star,
    Trash2
} from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

export const Route = createFileRoute("/settings/models")({
    component: LegacyModelsRedirect
})

export const MODEL_SETTINGS_SECTIONS = ["favorites", "custom", "built-in", "unavailable"] as const
export type ModelSettingsSection = (typeof MODEL_SETTINGS_SECTIONS)[number]

export const isModelSettingsSection = (value: unknown): value is ModelSettingsSection =>
    MODEL_SETTINGS_SECTIONS.includes(value as ModelSettingsSection)

// How many favorite names the overview row spells out before summarizing the rest.
const FAVORITE_PREVIEW_NAMES = 3

const CUSTOM_MODEL_ABILITIES = [
    "vision",
    "reasoning",
    "function_calling",
    "native_pdf"
] as ModelAbility[]

// Defaults for new custom models; OpenRouter picks replace them with catalog values.
const DEFAULT_CONTEXT_LENGTH = 128_000
const DEFAULT_MAX_TOKENS = 8192

const EMPTY_CUSTOM_MODEL: CustomModelFormData = {
    name: "",
    modelId: "",
    providerId: "",
    contextLength: DEFAULT_CONTEXT_LENGTH,
    maxTokens: DEFAULT_MAX_TOKENS,
    abilities: [],
    enabled: true
}

type OpenRouterCatalogEntry = FunctionReturnType<
    typeof api.model_provider_metadata.listOpenRouterCatalog
>[number]

type CurrentProviders = ReturnType<typeof useAvailableModels>["currentProviders"]

// Stored custom models may still carry the legacy "pdf" ability.
const normalizeAbilities = (abilities: readonly (StoredModelAbility | ModelAbility)[]) => [
    ...new Set(
        abilities
            .map((ability) => (ability === "pdf" ? "native_pdf" : ability))
            .filter((ability) => ability !== "effort_control")
    )
]

const isCustomDisplayModel = (model: DisplayModel) => "isCustom" in model && model.isCustom

function LegacyModelsRedirect() {
    const navigate = useNavigate()

    useEffect(() => {
        navigate({
            to: "/settings/ai-setup",
            search: { tab: "models" },
            replace: true
        })
    }, [navigate])

    return null
}

function ModelRow({
    name,
    badges,
    abilities,
    imageGeneration = false,
    meta,
    actions,
    dimmed = false
}: {
    name: string
    badges?: ReactNode
    abilities: ModelAbility[]
    imageGeneration?: boolean
    meta?: ReactNode
    actions?: ReactNode
    dimmed?: boolean
}) {
    return (
        <Card className={cn("gap-0 px-4 py-3 shadow-xs", dimmed && "bg-muted/20 opacity-60")}>
            <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm">{name}</h4>
                        {badges}
                    </div>
                    {(imageGeneration || abilities.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-0.75">
                            {imageGeneration && (
                                <Badge variant="secondary" className="gap-1.5 px-1.5 text-xs">
                                    <Image className="size-3" />
                                    Image generation
                                </Badge>
                            )}
                            {abilities.map((ability) => {
                                const Icon = getAbilityIcon(ability)
                                return (
                                    <Badge
                                        key={ability}
                                        variant="secondary"
                                        className="gap-1.5 px-1.5 text-xs"
                                    >
                                        <Icon className="size-3" />
                                        {getAbilityLabel(ability)}
                                    </Badge>
                                )
                            })}
                        </div>
                    )}
                </div>
                {(meta || actions) && (
                    <div className="flex shrink-0 items-center gap-1">
                        {meta && <span className="mr-2">{meta}</span>}
                        {actions}
                    </div>
                )}
            </div>
        </Card>
    )
}

function SharedModelRow({
    model,
    meta,
    actions,
    dimmed = false
}: {
    model: DisplayModel
    meta?: ReactNode
    actions?: ReactNode
    dimmed?: boolean
}) {
    return (
        <ModelRow
            name={model.name}
            abilities={normalizeAbilities(model.abilities)}
            imageGeneration={isImageGenerationCapableModel(model)}
            meta={meta}
            actions={actions}
            dimmed={dimmed}
        />
    )
}

// One line per section on the overview: what it holds, then the section takes the tab.
function SectionNavRow({
    icon: Icon,
    title,
    meta,
    onOpen
}: {
    icon: LucideIcon
    title: string
    meta: ReactNode
    onOpen: () => void
}) {
    const { iconRef, textRef, marginTop } = useCapAlignedIcon<HTMLParagraphElement>(Icon)

    return (
        <li className="border-t first:border-t-0">
            <button
                type="button"
                onClick={onOpen}
                className="flex w-full items-start gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
            >
                <Icon
                    ref={iconRef}
                    className="size-4 shrink-0 text-muted-foreground"
                    style={{ marginTop }}
                />
                <div className="min-w-0 flex-1">
                    <p ref={textRef} className="truncate font-medium text-sm leading-5">
                        {title}
                    </p>
                    <p className="truncate text-muted-foreground text-xs">{meta}</p>
                </div>
                <ChevronRight className="size-4 shrink-0 self-center text-muted-foreground" />
            </button>
        </li>
    )
}

function SectionView({
    title,
    description,
    action,
    onBack,
    children
}: {
    title: string
    description?: ReactNode
    action?: ReactNode
    onBack: () => void
    children: ReactNode
}) {
    return (
        <section className="space-y-3">
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-2 text-muted-foreground hover:text-foreground"
                onClick={onBack}
            >
                <ArrowLeft className="size-4" />
                Models
            </Button>
            <SettingsSectionHeader title={title} description={description} action={action} />
            {children}
        </section>
    )
}

const countModels = (count: number) => `${count} ${count === 1 ? "model" : "models"}`

const formatTokens = (value: number) =>
    new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value)

// OpenRouter names read "Vendor: Model"; the vendor is already in the model ID.
const cleanCatalogName = (name: string) => name.replace(/^[^:]+:\s*/, "")

type PickerEntry = { id: string; name: string; expirationDate?: string }

function CatalogModelPicker<TEntry extends PickerEntry>({
    id,
    value,
    catalog,
    placeholder,
    onSelectEntry
}: {
    id: string
    value: string
    catalog: TEntry[] | undefined
    placeholder: string
    onSelectEntry: (entry: TEntry) => void
}) {
    const [open, setOpen] = useState(false)

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    id={id}
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between font-normal"
                >
                    <span className={cn("truncate", value ? "font-mono" : "text-muted-foreground")}>
                        {value || placeholder}
                    </span>
                    <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
                <Command className="bg-transparent">
                    <CommandInput autoFocus placeholder="Model name or ID" />
                    <CommandList>
                        <CommandEmpty>
                            {catalog === undefined ? "Loading models..." : "No models found"}
                        </CommandEmpty>
                        <CommandGroup>
                            {catalog?.map((entry) => (
                                <CommandItem
                                    key={entry.id}
                                    value={`${entry.name} ${entry.id}`}
                                    onSelect={() => {
                                        onSelectEntry(entry)
                                        setOpen(false)
                                    }}
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <span className="truncate text-sm">{entry.name}</span>
                                            {entry.expirationDate && (
                                                <ModelExpiryBadge
                                                    expirationDate={entry.expirationDate}
                                                    className="shrink-0 px-1.5 text-[0.625rem]"
                                                />
                                            )}
                                        </div>
                                        <div className="truncate font-mono text-muted-foreground text-xs">
                                            {entry.id}
                                        </div>
                                    </div>
                                    {entry.id === value && <Check className="size-4 shrink-0" />}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}

const REASONING_LEVEL_LABELS: Record<ReasoningEffort, string> = {
    off: "Off",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra high",
    max: "Max"
}
const REASONING_LEVELS = Object.keys(REASONING_LEVEL_LABELS) as ReasoningEffort[]

// Levels the composer offers for this model, in a fixed order. OpenRouter's values are
// prefilled; "Off" lets reasoning be turned off. Fixed levels come from the model's own
// server (Ollama), so only the default stays editable.
function ReasoningLevelsEditor({
    idPrefix,
    levels,
    defaultLevel,
    fixedLevels = false,
    onChange
}: {
    idPrefix: string
    levels: ReasoningEffort[]
    defaultLevel?: ReasoningEffort
    fixedLevels?: boolean
    onChange: (levels: ReasoningEffort[], defaultLevel?: ReasoningEffort) => void
}) {
    const hasEffortLevels = levels.some((level) => level !== "off")

    const toggleLevel = (level: ReasoningEffort) => {
        const next = sortReasoningEfforts(
            levels.includes(level) ? levels.filter((item) => item !== level) : [...levels, level]
        )
        onChange(next, defaultLevel && next.includes(defaultLevel) ? defaultLevel : undefined)
    }

    return (
        <div className="space-y-2">
            <Label id={`${idPrefix}-reasoning-levels`}>Reasoning levels</Label>
            <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-labelledby={`${idPrefix}-reasoning-levels`}
            >
                {(fixedLevels ? levels : REASONING_LEVELS).map((level) => {
                    const isSelected = levels.includes(level)
                    return (
                        <Button
                            key={level}
                            variant={isSelected ? "default" : "outline"}
                            size="sm"
                            aria-pressed={isSelected}
                            // Fixed levels stay shown as selected but can't be toggled.
                            disabled={fixedLevels}
                            className={cn(fixedLevels && "disabled:opacity-100")}
                            onClick={() => toggleLevel(level)}
                        >
                            {REASONING_LEVEL_LABELS[level]}
                        </Button>
                    )
                })}
            </div>

            {hasEffortLevels ? (
                <div className="flex items-center gap-3">
                    <Label htmlFor={`${idPrefix}-default-level`} className="shrink-0">
                        Default
                    </Label>
                    <Select
                        value={defaultLevel ?? ""}
                        onValueChange={(value) => onChange(levels, value as ReasoningEffort)}
                    >
                        <SelectTrigger id={`${idPrefix}-default-level`} className="w-40">
                            <SelectValue placeholder="Lowest" />
                        </SelectTrigger>
                        <SelectContent>
                            {levels.map((level) => (
                                <SelectItem key={level} value={level}>
                                    {REASONING_LEVEL_LABELS[level]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            ) : (
                <p className="text-muted-foreground text-xs">
                    {levels.includes("off")
                        ? "Reasoning can be turned on or off."
                        : "Always reasons, with no level picker."}
                </p>
            )}
        </div>
    )
}

// The models on the user's Ollama server, loaded once per form. Picker entries need a
// display name, which for Ollama is the model's tag.
function useOllamaModels(enabled: boolean) {
    const listOllamaModels = useAction(api.model_provider_metadata.listOllamaModels)
    const [entries, setEntries] = useState<(OllamaModelEntry & { name: string })[]>()
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!enabled) return
        let cancelled = false
        setError(null)
        listOllamaModels({})
            .then((models) => {
                if (!cancelled) setEntries(models.map((model) => ({ ...model, name: model.id })))
            })
            .catch((caught: unknown) => {
                if (cancelled) return
                setError(
                    caught instanceof ConvexError && typeof caught.data === "string"
                        ? caught.data
                        : "Couldn't load models from your Ollama server"
                )
            })
        return () => {
            cancelled = true
        }
    }, [enabled, listOllamaModels])

    return { entries, error }
}

function CustomModelForm({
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
    const [form, setForm] = useState(() => ({
        ...initial,
        // A new model with only one provider to choose from starts on it.
        providerId: initial.providerId || (providerOptions.length === 1 ? providerOptions[0] : "")
    }))
    // Kept as text so the fields can be cleared while typing.
    const [contextLength, setContextLength] = useState(String(initial.contextLength))
    const [maxTokens, setMaxTokens] = useState(String(initial.maxTokens))
    const [showDetails, setShowDetails] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    // The last name filled from the catalog, so picking again replaces it but not a
    // name the user typed.
    const prefilledNameRef = useRef("")
    const prefilledDescriptionRef = useRef("")

    const isOpenRouter = form.providerId === "openrouter"
    const isOllama = currentProviders.custom[form.providerId]?.apiMode === "ollama"
    const catalog = useQuery(
        api.model_provider_metadata.listOpenRouterCatalog,
        isOpenRouter ? {} : "skip"
    )
    const ollamaModels = useOllamaModels(isOllama)
    // Levels the server reported are fixed. A model typed in by hand, or a server that
    // couldn't be reached, leaves them editable.
    const hasServerReasoningLevels = Boolean(
        ollamaModels.entries?.find((entry) => entry.id === form.modelId)?.reasoningEfforts
    )

    // An edited model keeps its provider as an option even if it's now off or removed.
    const options =
        form.providerId && !providerOptions.includes(form.providerId)
            ? [...providerOptions, form.providerId]
            : providerOptions
    const canSave = Boolean(form.name.trim() && form.modelId.trim() && form.providerId)
    const showOpenRouterHint = !providerOptions.includes("openrouter")
    const showNumberFields = !isOpenRouter || showDetails

    const toPositiveInt = (value: string, fallback: number) => {
        const parsed = Number.parseInt(value, 10)
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
    }

    const applyCatalogEntry = (entry: OpenRouterCatalogEntry) => {
        const name = cleanCatalogName(entry.name)
        const previousPrefilledName = prefilledNameRef.current
        const previousPrefilledDescription = prefilledDescriptionRef.current
        setForm((prev) => ({
            ...prev,
            modelId: entry.id,
            name: !prev.name.trim() || prev.name === previousPrefilledName ? name : prev.name,
            description:
                !prev.description?.trim() || prev.description === previousPrefilledDescription
                    ? (entry.description ?? "")
                    : prev.description,
            abilities: [
                ...(entry.supportsImages ? (["vision"] as const) : []),
                ...(entry.supportsReasoning ? (["reasoning"] as const) : []),
                ...(entry.supportsTools ? (["function_calling"] as const) : []),
                ...(entry.supportsFiles ? (["native_pdf"] as const) : [])
            ],
            reasoningEfforts: entry.reasoningEfforts,
            defaultReasoningEffort: entry.defaultReasoningEffort
        }))
        prefilledNameRef.current = name
        prefilledDescriptionRef.current = entry.description ?? ""
        const context = entry.contextLength ?? DEFAULT_CONTEXT_LENGTH
        setContextLength(String(context))
        setMaxTokens(String(entry.maxCompletionTokens ?? Math.min(DEFAULT_MAX_TOKENS, context)))
    }

    // Ollama models are filled in from what the server reports about them.
    const applyOllamaEntry = (entry: OllamaModelEntry) => {
        const previousPrefilledName = prefilledNameRef.current
        setForm((prev) => ({
            ...prev,
            modelId: entry.id,
            name: !prev.name.trim() || prev.name === previousPrefilledName ? entry.id : prev.name,
            abilities: entry.abilities,
            reasoningEfforts: entry.reasoningEfforts,
            defaultReasoningEffort: entry.defaultReasoningEffort
        }))
        prefilledNameRef.current = entry.id
        const context = Math.min(
            entry.maxContextLength ?? DEFAULT_OLLAMA_CONTEXT_LENGTH,
            DEFAULT_OLLAMA_CONTEXT_LENGTH
        )
        setContextLength(String(context))
        setMaxTokens(String(Math.min(DEFAULT_MAX_TOKENS, context)))
    }

    // Levels only reach OpenRouter and Ollama requests; drop them for other providers.
    const supportsReasoningLevels = isOpenRouter || isOllama

    const handleSave = async () => {
        const keepsReasoningLevels =
            supportsReasoningLevels && form.abilities.includes("reasoning") && form.reasoningEfforts
        setIsSaving(true)
        try {
            await onSave({
                ...form,
                reasoningEfforts: keepsReasoningLevels ? form.reasoningEfforts : undefined,
                defaultReasoningEffort: keepsReasoningLevels
                    ? form.defaultReasoningEffort
                    : undefined,
                name: form.name.trim(),
                modelId: form.modelId.trim(),
                description: form.description?.trim() || undefined,
                contextLength: toPositiveInt(contextLength, DEFAULT_CONTEXT_LENGTH),
                maxTokens: toPositiveInt(maxTokens, DEFAULT_MAX_TOKENS)
            })
        } catch {
            // The parent reports the error; keep the form open.
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <Switch
                    id={`${idPrefix}-enabled`}
                    checked={form.enabled}
                    onCheckedChange={(enabled) => setForm((prev) => ({ ...prev, enabled }))}
                />
                <Label htmlFor={`${idPrefix}-enabled`}>Show in model picker</Label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-provider`}>Provider</Label>
                    <Select
                        value={form.providerId}
                        onValueChange={(providerId) => setForm((prev) => ({ ...prev, providerId }))}
                    >
                        <SelectTrigger id={`${idPrefix}-provider`} className="w-full">
                            <SelectValue placeholder="Select a provider" />
                        </SelectTrigger>
                        <SelectContent>
                            {options.map((providerId) => (
                                <SelectItem key={providerId} value={providerId}>
                                    {getProviderDisplayName(providerId, currentProviders)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-model-id`}>Model</Label>
                    {isOpenRouter ? (
                        <CatalogModelPicker
                            id={`${idPrefix}-model-id`}
                            value={form.modelId}
                            catalog={catalog}
                            placeholder="Search OpenRouter models"
                            onSelectEntry={applyCatalogEntry}
                        />
                    ) : isOllama && !ollamaModels.error ? (
                        <CatalogModelPicker
                            id={`${idPrefix}-model-id`}
                            value={form.modelId}
                            catalog={ollamaModels.entries}
                            placeholder="Choose a model on your server"
                            onSelectEntry={applyOllamaEntry}
                        />
                    ) : (
                        <Input
                            id={`${idPrefix}-model-id`}
                            value={form.modelId}
                            onChange={(event) =>
                                setForm((prev) => ({ ...prev, modelId: event.target.value }))
                            }
                            placeholder="model-name"
                            className="font-mono"
                        />
                    )}
                </div>
            </div>

            {isOllama && ollamaModels.error && (
                <p className="text-muted-foreground text-xs">
                    {ollamaModels.error}. Enter the model name instead.
                </p>
            )}

            {showOpenRouterHint && (
                <p className="text-muted-foreground text-xs">
                    To add OpenRouter models,{" "}
                    <Link
                        to="/settings/ai-setup"
                        search={{ tab: "providers" }}
                        className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
                    >
                        set up BYOK
                    </Link>
                    .
                </p>
            )}

            <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-name`}>Name</Label>
                <Input
                    id={`${idPrefix}-name`}
                    value={form.name}
                    onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                    placeholder="My model"
                />
            </div>

            <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-description`}>Description</Label>
                <Textarea
                    id={`${idPrefix}-description`}
                    value={form.description ?? ""}
                    onChange={(event) =>
                        setForm((prev) => ({ ...prev, description: event.target.value }))
                    }
                    placeholder="What this model is good at"
                    maxLength={300}
                    className="max-h-40"
                />
            </div>

            {isOpenRouter && form.modelId && !showDetails && (
                <div className="flex items-center justify-between gap-3 text-muted-foreground text-sm">
                    <span>
                        {formatTokens(toPositiveInt(contextLength, DEFAULT_CONTEXT_LENGTH))} context
                        {" · "}
                        {formatTokens(toPositiveInt(maxTokens, DEFAULT_MAX_TOKENS))} max output
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => setShowDetails(true)}>
                        Edit details
                    </Button>
                </div>
            )}

            {showNumberFields && (
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor={`${idPrefix}-context`}>Context length</Label>
                        <Input
                            id={`${idPrefix}-context`}
                            type="number"
                            min={1}
                            value={contextLength}
                            onChange={(event) => setContextLength(event.target.value)}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor={`${idPrefix}-max-tokens`}>Max output tokens</Label>
                        <Input
                            id={`${idPrefix}-max-tokens`}
                            type="number"
                            min={1}
                            value={maxTokens}
                            onChange={(event) => setMaxTokens(event.target.value)}
                        />
                    </div>
                    {isOllama && (
                        <p className="text-muted-foreground text-xs sm:col-span-2">
                            Your server loads the model with this context length. Longer context
                            needs more memory.
                        </p>
                    )}
                </div>
            )}

            <div className="space-y-2">
                <Label>Abilities</Label>
                <div className="flex flex-wrap gap-2">
                    {CUSTOM_MODEL_ABILITIES.map((ability) => {
                        const Icon = getAbilityIcon(ability)
                        const isSelected = form.abilities.includes(ability)
                        return (
                            <Button
                                key={ability}
                                variant={isSelected ? "default" : "outline"}
                                size="sm"
                                aria-pressed={isSelected}
                                onClick={() =>
                                    setForm((prev) => ({
                                        ...prev,
                                        abilities: isSelected
                                            ? prev.abilities.filter((a) => a !== ability)
                                            : [...prev.abilities, ability]
                                    }))
                                }
                            >
                                <Icon className="h-4 w-4" />
                                {getAbilityLabel(ability)}
                            </Button>
                        )
                    })}
                </div>
            </div>

            {supportsReasoningLevels && form.abilities.includes("reasoning") && (
                <ReasoningLevelsEditor
                    idPrefix={idPrefix}
                    levels={form.reasoningEfforts ?? []}
                    defaultLevel={form.defaultReasoningEffort}
                    fixedLevels={isOllama && hasServerReasoningLevels}
                    onChange={(reasoningEfforts, defaultReasoningEffort) =>
                        setForm((prev) => ({ ...prev, reasoningEfforts, defaultReasoningEffort }))
                    }
                />
            )}

            <SettingsFormActions
                isSaving={isSaving}
                canSave={canSave}
                saveLabel={saveLabel}
                savingLabel={savingLabel}
                onSave={() => void handleSave()}
                onCancel={onCancel}
            />
        </div>
    )
}

export function ModelsSettingsContent({
    section,
    onSectionChange
}: {
    section: ModelSettingsSection | undefined
    onSectionChange: (section: ModelSettingsSection | undefined) => void
}) {
    const session = useSession()
    const rootRef = useRef<HTMLDivElement>(null)
    const userSettings = useConvexQuery(
        api.settings.getUserSettings,
        session.user?.id ? {} : "skip"
    )
    const updateSettings = useMutation(api.settings.updateUserSettingsPartial)
    // The provider a new model starts on, or null when not adding one.
    const [addingProviderId, setAddingProviderId] = useState<string | null>(null)
    const isAdding = addingProviderId !== null
    const [editingId, setEditingId] = useState<string | null>(null)

    const { availableModels, unavailableModels, pickerModels, currentProviders } =
        useAvailableModels(userSettings)
    const { models: sharedModels, isPending: sharedModelsPending } = useSharedModels()
    const { favoriteModelIds, canAddFavorite, toggleFavorite, reorderFavorites } =
        useModelFavorites(session.user?.id, pickerModels, sharedModels)

    const favoriteModelIdSet = useMemo(() => new Set(favoriteModelIds), [favoriteModelIds])
    const pickerChatModelsById = useMemo(
        () =>
            new Map(
                pickerModels.filter((model) => isChatModel(model)).map((model) => [model.id, model])
            ),
        [pickerModels]
    )
    const favoriteModelItems = useMemo<ReorderableFavoriteItem[]>(
        () =>
            getFavoriteModelIdsByRecentlyAdded(favoriteModelIds).flatMap((modelId) => {
                const model = pickerChatModelsById.get(modelId)
                if (!model) return []
                const isCustom = isCustomDisplayModel(model)
                const dimmed =
                    Boolean(getModelRoutingDisabledReason(model)) ||
                    (isCustom && Boolean(model.unavailableReason))

                return [
                    {
                        id: model.id,
                        label: model.name,
                        dimmed,
                        leading: (
                            <span
                                className="flex size-5 items-center justify-center text-muted-foreground"
                                aria-hidden="true"
                            >
                                {getProviderIcon(model, isCustom)}
                            </span>
                        ),
                        badges: (
                            <>
                                {!isCustom && <ModelCostIndicator model={model as SharedModel} />}
                                {isCustom && (
                                    <Badge
                                        variant="secondary"
                                        className="text-[0.625rem] uppercase tracking-wide"
                                    >
                                        Custom
                                    </Badge>
                                )}
                            </>
                        )
                    }
                ]
            }),
        [favoriteModelIds, pickerChatModelsById]
    )

    // Any section change, the browser's Back included, drops an open add or edit form, and a
    // long section leaves the page scrolled past the shorter view that replaces it.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the section changes.
    useLayoutEffect(() => {
        setAddingProviderId(null)
        setEditingId(null)
        const root = rootRef.current
        if (root && root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" })
    }, [section])

    // The favorites list resolves against the catalogue, so it waits for both.
    if (!userSettings || "error" in userSettings || sharedModelsPending) {
        return (
            <ModelListSkeleton
                view={!section ? "overview" : section === "favorites" ? "favorites" : "list"}
            />
        )
    }

    const builtInModels = availableModels.filter((model) => !isCustomDisplayModel(model))
    const unavailableBuiltIns = unavailableModels.filter((model) => !isCustomDisplayModel(model))
    // Every stored custom model, including ones switched off, so they can be turned back on.
    const customModels = Object.entries(userSettings.customModels ?? {})

    const providerOptions = [
        ...Object.entries(currentProviders.core)
            .filter(([id, provider]) => provider.enabled && isSupportedCustomModelCoreProvider(id))
            .map(([id]) => id),
        ...Object.entries(currentProviders.custom)
            .filter(([, provider]) => provider.enabled)
            .map(([id]) => id)
    ]

    const openRouter = currentProviders.core.openrouter
    const builtInDescription = openRouter?.enabled
        ? (openRouter.usageMode ?? "fallback") === "priority"
            ? "Using your OpenRouter key"
            : "Your OpenRouter key takes over when included usage runs out"
        : undefined

    // Show the unavailable reason once when every model shares it, per row otherwise.
    const getUnavailableReason = (model: DisplayModel) =>
        getModelRoutingDisabledReason(model) ?? "No provider configured"
    const unavailableReasons = new Set(unavailableBuiltIns.map(getUnavailableReason))
    const sharedUnavailableReason =
        unavailableReasons.size === 1 ? [...unavailableReasons][0] : undefined

    const getProviderLabel = (providerId: string) => {
        const isKnown =
            isSupportedCustomModelCoreProvider(providerId) || providerId in currentProviders.custom
        return isKnown ? getProviderDisplayName(providerId, currentProviders) : "Provider removed"
    }

    const saveCustomModel = async (modelId: string, data: CustomModelFormData, verb: string) => {
        try {
            await updateSettings({ customModelUpdates: { [modelId]: data } })
            toast.success(`${data.name} ${verb}`)
        } catch (error) {
            toast.error(`Failed to save ${data.name}`)
            console.error(error)
            throw error
        }
    }

    const handleDeleteCustomModel = async (modelId: string) => {
        try {
            await updateSettings({ customModelUpdates: { [modelId]: null } })
            toast.success("Custom model deleted")
        } catch (error) {
            toast.error("Failed to delete custom model")
            console.error(error)
        }
    }

    const hasOpenRouter = providerOptions.includes("openrouter")
    const hasOllama = providerOptions.includes(OLLAMA_PROVIDER_ID)
    const otherProviderIds = providerOptions.filter(
        (id) => id !== "openrouter" && id !== OLLAMA_PROVIDER_ID
    )
    const startAdding = (providerId: string) => {
        setEditingId(null)
        setAddingProviderId(providerId)
    }

    // OpenRouter gets its own button since most custom models come from its catalog.
    const customAction = isAdding ? null : (
        <div className="flex flex-wrap justify-end gap-2">
            {otherProviderIds.length > 0 && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => startAdding(otherProviderIds[0] ?? "")}
                >
                    <Plus className="size-4" />
                    Add model
                </Button>
            )}
            {hasOllama && (
                <Button variant="outline" size="sm" onClick={() => startAdding(OLLAMA_PROVIDER_ID)}>
                    <OllamaIcon className="size-4" />
                    Add Ollama model
                </Button>
            )}
            {hasOpenRouter ? (
                <Button size="sm" onClick={() => startAdding("openrouter")}>
                    <OpenRouterIcon className="size-4" />
                    Add OpenRouter model
                </Button>
            ) : (
                <Button variant="outline" size="sm" asChild>
                    <Link to="/settings/ai-setup" search={{ tab: "providers" }}>
                        <OpenRouterIcon className="size-4" />
                        Set up OpenRouter
                    </Link>
                </Button>
            )}
        </div>
    )

    // Unavailable only exists while something is; a stale link lands on the overview.
    const view = section === "unavailable" && unavailableBuiltIns.length === 0 ? undefined : section
    const openSection = onSectionChange
    const toOverview = () => onSectionChange(undefined)

    const favoriteNames = favoriteModelItems.map((item) => item.label)
    const favoritesMeta =
        favoriteNames.length === 0
            ? "Star models to pin them to the top of the model picker"
            : favoriteNames.length > FAVORITE_PREVIEW_NAMES
              ? `${favoriteNames.slice(0, FAVORITE_PREVIEW_NAMES).join(", ")} and ${
                    favoriteNames.length - FAVORITE_PREVIEW_NAMES
                } more`
              : favoriteNames.join(", ")
    const customMeta =
        customModels.length > 0
            ? countModels(customModels.length)
            : hasOpenRouter
              ? "Add any model from OpenRouter's catalog"
              : "Set up OpenRouter BYOK to add any model from its catalog"
    const builtInMeta = builtInDescription
        ? `${countModels(builtInModels.length)} · ${builtInDescription}`
        : countModels(builtInModels.length)
    const unavailableMeta = sharedUnavailableReason
        ? `${countModels(unavailableBuiltIns.length)} · ${sharedUnavailableReason}`
        : countModels(unavailableBuiltIns.length)

    const overview = (
        <Card className="gap-0 overflow-hidden py-0 shadow-none">
            <ul>
                <SectionNavRow
                    icon={Star}
                    title="Favorites"
                    meta={favoritesMeta}
                    onOpen={() => openSection("favorites")}
                />
                <SectionNavRow
                    icon={Puzzle}
                    title="Custom"
                    meta={customMeta}
                    onOpen={() => openSection("custom")}
                />
                <SectionNavRow
                    icon={Boxes}
                    title="Built-in"
                    meta={builtInMeta}
                    onOpen={() => openSection("built-in")}
                />
                {unavailableBuiltIns.length > 0 && (
                    <SectionNavRow
                        icon={CircleOff}
                        title="Unavailable"
                        meta={unavailableMeta}
                        onOpen={() => openSection("unavailable")}
                    />
                )}
            </ul>
        </Card>
    )

    const favoritesSection = (
        <SectionView
            title="Favorites"
            description="Drag to set the order models appear in the model picker."
            onBack={toOverview}
        >
            <ReorderableFavoritesList
                items={favoriteModelItems}
                emptyMessage="No favorite models yet. Star one in Built-in, Custom, or the model picker."
                onReorder={(nextDisplayIds) => reorderFavorites([...nextDisplayIds].reverse())}
                onRemove={toggleFavorite}
            />
        </SectionView>
    )

    const customSection = (
        <SectionView title="Custom" action={customAction} onBack={toOverview}>
            {customModels.length === 0 && !isAdding && (
                <p className="text-muted-foreground text-sm">
                    {hasOpenRouter
                        ? "Add any model from OpenRouter's catalog."
                        : "Set up OpenRouter BYOK to add any model from its catalog."}
                </p>
            )}

            {customModels.map(([id, model]) => {
                const name = model.name || model.modelId

                if (editingId === id) {
                    return (
                        <Card key={id} className="gap-4 p-4 shadow-xs">
                            <h4 className="font-semibold text-sm">{name}</h4>
                            <CustomModelForm
                                idPrefix={id}
                                initial={{
                                    name: model.name || "",
                                    modelId: model.modelId,
                                    providerId: model.providerId,
                                    contextLength: model.contextLength,
                                    maxTokens: model.maxTokens,
                                    abilities: normalizeAbilities(model.abilities),
                                    enabled: model.enabled,
                                    description: model.description,
                                    reasoningEfforts: model.reasoningEfforts,
                                    defaultReasoningEffort: model.defaultReasoningEffort
                                }}
                                providerOptions={providerOptions}
                                currentProviders={currentProviders}
                                onSave={async (data) => {
                                    await saveCustomModel(id, data, "updated")
                                    setEditingId(null)
                                }}
                                onCancel={() => setEditingId(null)}
                            />
                        </Card>
                    )
                }

                const providerAvailable = isCustomModelProviderAvailable(
                    model.providerId,
                    currentProviders
                )
                const catalogStatus = userSettings.customModelCatalog?.[id]

                return (
                    <ModelRow
                        key={id}
                        name={name}
                        badges={
                            catalogStatus?.expirationDate && !catalogStatus.unavailableReason ? (
                                <ModelExpiryBadge
                                    expirationDate={catalogStatus.expirationDate}
                                    className="px-1.5 text-xs"
                                />
                            ) : undefined
                        }
                        abilities={normalizeAbilities(model.abilities)}
                        dimmed={
                            !model.enabled ||
                            !providerAvailable ||
                            Boolean(catalogStatus?.unavailableReason)
                        }
                        meta={
                            catalogStatus?.unavailableReason ? (
                                <span className="text-muted-foreground text-xs">
                                    {catalogStatus.unavailableReason}
                                </span>
                            ) : model.enabled ? (
                                <span
                                    className={cn(
                                        "text-xs",
                                        providerAvailable
                                            ? "text-foreground"
                                            : "text-muted-foreground"
                                    )}
                                >
                                    {providerAvailable
                                        ? getProviderLabel(model.providerId)
                                        : `${getProviderLabel(model.providerId)} is off`}
                                </span>
                            ) : (
                                <StatusDot active={false} label="Hidden" />
                            )
                        }
                        actions={
                            <>
                                {(favoriteModelIdSet.has(id) ||
                                    (model.enabled &&
                                        providerAvailable &&
                                        !catalogStatus?.unavailableReason &&
                                        pickerChatModelsById.has(id))) && (
                                    <SettingsFavoriteStarButton
                                        name={name}
                                        isFavorite={favoriteModelIdSet.has(id)}
                                        canAddFavorite={canAddFavorite}
                                        maxFavorites={MAX_FAVORITES.model}
                                        onToggle={() => toggleFavorite(id)}
                                    />
                                )}
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Edit ${name}`}
                                    onClick={() => {
                                        setAddingProviderId(null)
                                        setEditingId(id)
                                    }}
                                >
                                    <Pencil className="size-4" />
                                </Button>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label={`Delete ${name}`}
                                            className="text-destructive hover:text-destructive"
                                        >
                                            <Trash2 className="size-4" />
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                This can't be undone.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction
                                                onClick={() => void handleDeleteCustomModel(id)}
                                                variant="destructive"
                                            >
                                                Delete
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </>
                        }
                    />
                )
            })}

            {isAdding && (
                <Card className="gap-4 p-4 shadow-xs">
                    <h4 className="font-semibold text-sm">New model</h4>
                    <CustomModelForm
                        idPrefix="new-custom-model"
                        initial={{ ...EMPTY_CUSTOM_MODEL, providerId: addingProviderId }}
                        providerOptions={providerOptions}
                        currentProviders={currentProviders}
                        saveLabel="Add model"
                        savingLabel="Adding..."
                        onSave={async (data) => {
                            await saveCustomModel(`custom-${Date.now()}`, data, "added")
                            setAddingProviderId(null)
                        }}
                        onCancel={() => setAddingProviderId(null)}
                    />
                </Card>
            )}
        </SectionView>
    )

    const builtInSection = (
        <SectionView title="Built-in" description={builtInDescription} onBack={toOverview}>
            {builtInModels.map((model) => (
                <SharedModelRow
                    key={model.id}
                    model={model}
                    actions={
                        isChatModel(model) ? (
                            <SettingsFavoriteStarButton
                                name={model.name}
                                isFavorite={favoriteModelIdSet.has(model.id)}
                                canAddFavorite={canAddFavorite}
                                maxFavorites={MAX_FAVORITES.model}
                                onToggle={() => toggleFavorite(model.id)}
                            />
                        ) : undefined
                    }
                />
            ))}
        </SectionView>
    )

    const unavailableSection = (
        <SectionView title="Unavailable" description={sharedUnavailableReason} onBack={toOverview}>
            {unavailableBuiltIns.map((model) => (
                <SharedModelRow
                    key={model.id}
                    model={model}
                    dimmed
                    meta={
                        sharedUnavailableReason ? undefined : (
                            <span className="text-muted-foreground text-xs">
                                {getUnavailableReason(model)}
                            </span>
                        )
                    }
                />
            ))}
        </SectionView>
    )

    return (
        // One section at a time, swapped in place like moderation's account steps.
        <div ref={rootRef} className="scroll-mt-4">
            <AnimatePresence mode="wait" initial={false}>
                <motion.div
                    key={view ?? "overview"}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                >
                    {view === "favorites"
                        ? favoritesSection
                        : view === "custom"
                          ? customSection
                          : view === "built-in"
                            ? builtInSection
                            : view === "unavailable"
                              ? unavailableSection
                              : overview}
                </motion.div>
            </AnimatePresence>
        </div>
    )
}
