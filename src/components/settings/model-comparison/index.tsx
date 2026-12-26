import { getProviderSectionIcon } from "@/components/model-picker-icons"
import { ModelComparisonSkeleton } from "@/components/settings/settings-skeletons"
import { Button } from "@/components/ui/button"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList
} from "@/components/ui/command"
import {
    ResponsivePopover,
    ResponsivePopoverContent,
    ResponsivePopoverTrigger
} from "@/components/ui/responsive-popover"
import { isChatModel, type SharedModel } from "@/convex/lib/models"
import { useSession } from "@/hooks/auth-hooks"
import { useCurrentUserSettings } from "@/hooks/use-current-user-settings"
import { afterOverlayBack } from "@/hooks/use-overlay-back-dismiss"
import { DefaultSettings } from "@/lib/default-user-settings"
import {
    buildModelPickerSections,
    getModelSectionId,
    getProviderSectionLabel
} from "@/lib/model-picker-data"
import { useModelStore } from "@/lib/model-store"
import { type DisplayModel, useAvailableModels } from "@/lib/models-providers-shared"
import { useSharedModels } from "@/lib/shared-models"
import { cn } from "@/lib/utils"
import { useConvexAuth } from "@convex-dev/react-query"
import { ArrowLeftRight, Check, ChevronsUpDown, Plus, X } from "lucide-react"
import { useState } from "react"
import type { CurrentProviders } from "./facts"
import { SideBySide } from "./side-by-side"

export type ModelComparison = { a?: string; b?: string }

const SLOT_CLASS =
    "flex h-20 w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-[var(--radius-lg)] border px-2 text-center outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-16 sm:flex-row sm:justify-start sm:gap-3 sm:px-3 sm:text-left"

// One side of the comparison. It lists every chat model, including ones the plan can't chat
// with, and never touches the model chosen in the composer.
function ModelSlot({
    model,
    models,
    currentProviders,
    onSelect,
    onClear
}: {
    model?: DisplayModel
    models: DisplayModel[]
    currentProviders: CurrentProviders
    onSelect: (modelId: string) => void
    onClear?: () => void
}) {
    const [open, setOpen] = useState(false)
    const sections = open ? buildModelPickerSections(models, currentProviders, []).slice(1) : []
    const sectionId = model && getModelSectionId(model)

    return (
        <div className="relative min-w-0">
            <ResponsivePopover open={open} onOpenChange={setOpen}>
                <ResponsivePopoverTrigger asChild>
                    {model && sectionId ? (
                        <button
                            type="button"
                            aria-label={`Change ${model.name}`}
                            className={cn(SLOT_CLASS, "bg-card hover:bg-muted/40")}
                        >
                            <span className="flex shrink-0 [&_svg]:size-6 sm:[&_svg]:size-8">
                                {getProviderSectionIcon(sectionId, [model], "size-8")}
                            </span>
                            <span className="min-w-0 max-w-full sm:flex-1">
                                <span className="block truncate font-semibold text-sm sm:text-base">
                                    {model.name}
                                </span>
                                <span className="hidden truncate text-muted-foreground text-xs sm:block">
                                    {getProviderSectionLabel(sectionId, currentProviders, [model])}
                                </span>
                            </span>
                            <ChevronsUpDown
                                className={cn(
                                    "hidden size-4 shrink-0 text-muted-foreground sm:block",
                                    onClear && "mr-7"
                                )}
                            />
                        </button>
                    ) : (
                        <button
                            type="button"
                            className={cn(
                                SLOT_CLASS,
                                "border-[color-mix(in_oklab,var(--muted-foreground)_40%,transparent)] border-dashed text-muted-foreground hover:border-solid hover:text-foreground sm:justify-center"
                            )}
                        >
                            <Plus className="size-4 shrink-0" />
                            <span className="font-medium text-sm">Add Model</span>
                        </button>
                    )}
                </ResponsivePopoverTrigger>
                <ResponsivePopoverContent
                    title="Choose Model"
                    align="start"
                    className="w-(--radix-popover-trigger-width) min-w-72 p-0 max-md:w-full"
                >
                    <Command className="bg-transparent">
                        <CommandInput placeholder="Search models..." />
                        <CommandList className="max-md:max-h-[60dvh]">
                            <CommandEmpty>No models match your search</CommandEmpty>
                            {sections.map((section) => (
                                <CommandGroup key={section.id} heading={section.label}>
                                    {section.models.map((entry) => (
                                        <CommandItem
                                            key={entry.id}
                                            value={`${section.label} ${entry.name} ${entry.id}`}
                                            onSelect={() => {
                                                setOpen(false)
                                                afterOverlayBack(() => onSelect(entry.id))
                                            }}
                                        >
                                            {getProviderSectionIcon(section.id, section.models)}
                                            <span className="min-w-0 flex-1 truncate">
                                                {entry.name}
                                            </span>
                                            {entry.id === model?.id && (
                                                <Check className="size-4 shrink-0" />
                                            )}
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ))}
                        </CommandList>
                    </Command>
                </ResponsivePopoverContent>
            </ResponsivePopover>
            {model && onClear && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${model.name}`}
                    onClick={onClear}
                    className="absolute top-1 right-1 size-7 rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground sm:top-1/2 sm:right-2 sm:-translate-y-1/2"
                >
                    <X className="size-4" />
                </Button>
            )}
        </div>
    )
}

// Two models side by side. A single model has its own page in the Models tab.
export function ModelComparisonContent({
    comparison,
    onChange
}: {
    comparison: ModelComparison
    onChange: (comparison: ModelComparison) => void
}) {
    const session = useSession()
    const auth = useConvexAuth()
    const settings = useCurrentUserSettings(session.user?.id, auth.isLoading)
    const { pickerModels, currentProviders } = useAvailableModels(
        "error" in settings ? DefaultSettings(session.user?.id ?? "") : settings
    )
    const { isPending } = useSharedModels()
    const chatModelId = useModelStore((state) => state.selectedModel)

    const models = pickerModels.filter((model) => isChatModel(model as SharedModel))
    const find = (id: string | null | undefined) => models.find((model) => model.id === id)
    // Starts on the model you chat with. A linked model that's gone falls back to it too.
    const first = find(comparison.a) ?? find(chatModelId) ?? models[0]
    const second = comparison.b === first?.id ? undefined : find(comparison.b)

    if (isPending || !first) {
        return <ModelComparisonSkeleton />
    }

    return (
        <div>
            {/* Pinned, it reaches past the content on every side so nothing shows around it, and keeps
                the cards off the top edge. The margins take that back at rest. */}
            <div className="sticky -top-1 z-10 -mx-1 -mt-5 bg-background px-1 pt-5 pb-6">
                <div className="relative grid grid-cols-2 gap-3 sm:gap-14">
                    <ModelSlot
                        model={first}
                        models={models.filter((model) => model.id !== second?.id)}
                        currentProviders={currentProviders}
                        onSelect={(a) => onChange({ a, b: second?.id })}
                        onClear={second && (() => onChange({ a: second.id }))}
                    />
                    <ModelSlot
                        model={second}
                        models={models.filter((model) => model.id !== first.id)}
                        currentProviders={currentProviders}
                        onSelect={(b) => onChange({ a: first.id, b })}
                        onClear={() => onChange({ a: first.id })}
                    />
                    {second && (
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label="Swap Sides"
                            onClick={() => onChange({ a: second.id, b: first.id })}
                            className="absolute top-1/2 left-1/2 hidden size-8 -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-md)] bg-background sm:inline-flex dark:bg-background"
                        >
                            <ArrowLeftRight className="size-4" />
                        </Button>
                    )}
                </div>
            </div>
            {second ? (
                <SideBySide models={[first, second]} currentProviders={currentProviders} />
            ) : (
                <p className="py-10 text-center text-muted-foreground text-sm">
                    Add a second model to compare
                </p>
            )}
        </div>
    )
}
