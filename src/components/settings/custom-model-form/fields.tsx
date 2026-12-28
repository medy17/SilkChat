import {
    CHIP_CLASS,
    CHIP_TINT_CLASS,
    FEATURE_COLORS,
    renderAbilityIcon
} from "@/components/model-feature-chip"
import { ModelExpiryBadge } from "@/components/model-expiry-badge"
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
import type { ModelAbility } from "@/convex/schema/settings"
import { getAbilityLabel, getProviderDisplayName } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import { Link } from "@tanstack/react-router"
import { Check, ChevronsUpDown, Pencil } from "lucide-react"
import { type CSSProperties, type ComponentProps, useState } from "react"
import type { CurrentProviders, CustomModelFormState } from "./use-custom-model-form"

type FieldProps = { idPrefix: string; state: CustomModelFormState }
type ProviderFieldProps = { state: CustomModelFormState; currentProviders: CurrentProviders }

export const MODEL_FORM_CARD_CLASS =
    "space-y-6 rounded-[var(--radius-xl)] border border-[color-mix(in_oklab,var(--foreground)_14%,transparent)] bg-card p-4 shadow-md sm:p-5 dark:bg-[color-mix(in_oklab,var(--foreground)_4%,var(--background))]"

const CUSTOM_MODEL_ABILITIES: ModelAbility[] = [
    "vision",
    "reasoning",
    "function_calling",
    "native_pdf"
]

export function CatalogModelPicker({
    id,
    value,
    catalog,
    searchPlaceholder = "Model name or ID",
    loadingMessage = "Loading models...",
    emptyMessage = "No models found",
    onOpen,
    className,
    ...buttonProps
}: {
    id: string
    value: string
    catalog: {
        // Missing while loading.
        entries?: readonly {
            id: string
            name: string
            expirationDate?: string | null
            // Why it can't be picked.
            problem?: string
        }[]
        placeholder: string
        select: (id: string) => void
    }
    searchPlaceholder?: string
    loadingMessage?: string
    emptyMessage?: string
    onOpen?: () => void
} & Pick<ComponentProps<typeof Button>, "className" | "variant" | "aria-label">) {
    const [open, setOpen] = useState(false)

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next)
                if (next) onOpen?.()
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    id={id}
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className={cn("w-full justify-between font-normal", className)}
                    {...buttonProps}
                >
                    <span className={cn("truncate", value ? "font-mono" : "text-muted-foreground")}>
                        {value || catalog.placeholder}
                    </span>
                    <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                collisionPadding={16}
                className="w-(--radix-popover-trigger-width) min-w-[min(28rem,var(--radix-popover-content-available-width))] p-0"
            >
                <Command className="bg-transparent">
                    <CommandInput autoFocus placeholder={searchPlaceholder} />
                    <CommandList>
                        <CommandEmpty>
                            {catalog.entries === undefined ? loadingMessage : emptyMessage}
                        </CommandEmpty>
                        <CommandGroup>
                            {catalog.entries?.map((entry) => (
                                <CommandItem
                                    key={entry.id}
                                    value={`${entry.name} ${entry.id}`}
                                    disabled={Boolean(entry.problem)}
                                    onSelect={() => {
                                        catalog.select(entry.id)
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
                                        <div
                                            className={cn(
                                                "truncate text-muted-foreground text-xs",
                                                !entry.problem && "font-mono"
                                            )}
                                        >
                                            {entry.problem ?? entry.id}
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

export function ProviderOptions({ state, currentProviders }: ProviderFieldProps) {
    return (
        <SelectContent>
            {state.providerOptions.map((providerId) => (
                <SelectItem key={providerId} value={providerId}>
                    {getProviderDisplayName(providerId, currentProviders)}
                </SelectItem>
            ))}
        </SelectContent>
    )
}

export function OpenRouterHint({ state }: Pick<FieldProps, "state">) {
    return (
        state.showsOpenRouterHint && (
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
        )
    )
}

// Where the model comes from: the first thing to choose, since a catalog fills in the rest.
export function SourceFields({
    idPrefix,
    state,
    currentProviders
}: FieldProps & ProviderFieldProps) {
    const { form, update, setProvider, catalog } = state

    return (
        <div className="space-y-3">
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-provider`}>Provider</Label>
                    <Select value={form.providerId} onValueChange={setProvider}>
                        <SelectTrigger id={`${idPrefix}-provider`} className="w-full">
                            <SelectValue placeholder="Select a provider" />
                        </SelectTrigger>
                        <ProviderOptions state={state} currentProviders={currentProviders} />
                    </Select>
                </div>
                <div className="min-w-0 space-y-2">
                    <Label htmlFor={`${idPrefix}-model-id`}>Model</Label>
                    {catalog ? (
                        <CatalogModelPicker
                            id={`${idPrefix}-model-id`}
                            value={form.modelId}
                            catalog={catalog}
                        />
                    ) : (
                        <Input
                            id={`${idPrefix}-model-id`}
                            value={form.modelId}
                            onChange={(event) => update({ modelId: event.target.value })}
                            placeholder="gpt-9-supernova"
                            className="font-mono"
                        />
                    )}
                </div>
            </div>
            <OpenRouterHint state={state} />
        </div>
    )
}

export function VisibilitySwitch({ idPrefix, state }: FieldProps) {
    const { form, update } = state

    return (
        <div className="flex shrink-0 items-center gap-2">
            <span aria-hidden="true" className="text-muted-foreground text-xs">
                {form.enabled ? "Visible" : "Hidden"}
            </span>
            <Switch
                id={`${idPrefix}-enabled`}
                checked={form.enabled}
                onCheckedChange={(enabled) => update({ enabled })}
                aria-label="Show in Model Picker"
            />
        </div>
    )
}

// Text on the page that can be typed over. The pencil marks it as a field.
export function InlineTextField({
    id,
    label,
    value,
    onChange,
    placeholder,
    className,
    inputClassName
}: {
    id: string
    label: string
    value: string
    onChange: (value: string) => void
    placeholder: string
    className?: string
    inputClassName?: string
}) {
    return (
        <div className={cn("flex min-w-0 items-center gap-1.5", className)}>
            <input
                id={id}
                aria-label={label}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
                className={cn(
                    "field-sizing-content min-w-0 max-w-full truncate bg-transparent outline-none placeholder:text-muted-foreground",
                    inputClassName
                )}
            />
            <label htmlFor={id} className="shrink-0 cursor-text">
                <Pencil aria-hidden="true" className="size-3.5 text-muted-foreground" />
            </label>
        </div>
    )
}

// The feature chips from the picker's model details, switched on and off. The outline comes from
// the text color because some themes set --border to match the page.
export function AbilityChips({
    state,
    labelledBy
}: Pick<FieldProps, "state"> & { labelledBy: string }) {
    return (
        <div role="group" aria-labelledby={labelledBy} className="mt-3 flex flex-wrap gap-2">
            {CUSTOM_MODEL_ABILITIES.map((ability) => {
                const pressed = state.form.abilities.includes(ability)
                return (
                    <button
                        key={ability}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => state.toggleAbility(ability)}
                        className={cn(
                            CHIP_CLASS,
                            "outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                            pressed
                                ? CHIP_TINT_CLASS
                                : "border-[color-mix(in_oklab,var(--muted-foreground)_40%,transparent)] border-dashed text-muted-foreground hover:border-solid hover:text-foreground"
                        )}
                        style={{ "--feature-color": FEATURE_COLORS[ability] } as CSSProperties}
                    >
                        {renderAbilityIcon(ability, "size-4")}
                        {getAbilityLabel(ability)}
                    </button>
                )
            })}
        </div>
    )
}
