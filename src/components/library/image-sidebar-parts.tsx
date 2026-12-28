import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { ArrowLeft, X } from "lucide-react"
import type { Ref } from "react"

// Same label as the thread list's group labels, which this panel replaces.
export const SECTION_LABEL_CLASS = "font-medium text-sidebar-foreground/70 text-xs"
// The stock segmented track and thumb take their colors from --background and
// --input, so here their contrast would depend on how far a theme puts those from
// --sidebar, and several themes put them almost on top of it. Each layer tints
// the one under it with black or white instead, so the step from sidebar to track
// to thumb is the same in every theme.
export const SIDEBAR_TRACK_CLASS = "bg-black/8 dark:bg-white/7"
// Tabs draws its thumb itself, so the list restyles it from outside.
export const SIDEBAR_TABS_CLASS = cn(
    SIDEBAR_TRACK_CLASS,
    "**:data-[slot=tabs-selection-indicator]:bg-white/90 dark:**:data-[slot=tabs-selection-indicator]:border-white/4 dark:**:data-[slot=tabs-selection-indicator]:bg-white/6"
)
// Same motion as the sidebar swapping between threads and the library.
export const PAGE_TRANSITION_CLASS =
    "transition-[opacity,translate] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"

export function ModelPageHeader({
    title,
    backLabel,
    backButtonRef,
    onBack,
    onRemove
}: {
    title: string
    backLabel: string
    backButtonRef: Ref<HTMLButtonElement>
    onBack: () => void
    // Missing while the model is the only one in the run, which needs one.
    onRemove?: () => void
}) {
    return (
        <div className="flex items-center gap-1 px-2">
            <Button
                ref={backButtonRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={backLabel}
                onClick={onBack}
                className="size-8 text-muted-foreground hover:text-foreground"
            >
                <ArrowLeft />
            </Button>
            <h2 className="min-w-0 flex-1 truncate font-medium">{title}</h2>
            {onRemove && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${title} from the selection`}
                    onClick={onRemove}
                    className="size-8 text-muted-foreground hover:text-foreground"
                >
                    <X />
                </Button>
            )}
        </div>
    )
}

// One setting on a model's page: the same label-over-segments shape as the
// run's aspect ratio and resolution.
export function ModelSettingTabs<Option extends string>({
    label,
    value,
    options,
    onChange
}: {
    label: string
    value: Option | undefined
    options: readonly Option[]
    onChange: (option: Option) => void
}) {
    return (
        <section className="flex flex-col gap-2">
            <h3 className={SECTION_LABEL_CLASS}>{label}</h3>
            <Tabs
                value={value}
                onValueChange={(nextValue) => {
                    const option = options.find((candidate) => candidate === nextValue)
                    if (option) onChange(option)
                }}
            >
                <TabsList className={cn("h-8 w-full", SIDEBAR_TABS_CLASS)} aria-label={label}>
                    {options.map((option) => (
                        <TabsTrigger
                            key={option}
                            value={option}
                            className="px-2 text-xs capitalize"
                        >
                            {option}
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
        </section>
    )
}
