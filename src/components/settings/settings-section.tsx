import { Button } from "@/components/ui/button"
import { useCapAlignedIcon } from "@/hooks/use-cap-aligned-icon"
import { cn } from "@/lib/utils"
import { ArrowLeft, ChevronRight, Save, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { type ComponentType, type ReactNode, type SVGProps, useLayoutEffect, useRef } from "react"

export function SettingsSectionHeader({
    title,
    description,
    action,
    stackAction = false
}: {
    title: string
    description?: ReactNode
    action?: ReactNode
    // Puts the action under the title on phones, for one too wide to share its row.
    stackAction?: boolean
}) {
    return (
        <div
            className={cn(
                "flex justify-between gap-3",
                stackAction ? "flex-col sm:flex-row sm:items-center" : "items-center"
            )}
        >
            <div>
                <h3 className="font-semibold text-foreground">{title}</h3>
                {description ? (
                    <p className="mt-1 text-muted-foreground text-sm">{description}</p>
                ) : null}
            </div>
            {action ? <div className="shrink-0">{action}</div> : null}
        </div>
    )
}

// One line per section on the overview: what it holds, then the section takes the page.
export function SectionNavRow({
    icon: Icon,
    title,
    meta,
    onOpen
}: {
    icon: ComponentType<SVGProps<SVGSVGElement>>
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

// The swap between views, shared with SettingsHop's swap between a guide and its page:
// the old view fades out, then the new one fades in.
export const SECTION_SWAP_TRANSITION = { duration: 0.15 }

// A long view leaves the page scrolled past the shorter one that replaces it, so bring the
// top of the swapped area back into view. Attach the ref to an element with `scroll-mt-4`.
export function useSwapScrollReset(view: string) {
    const rootRef = useRef<HTMLDivElement>(null)

    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes.
    useLayoutEffect(() => {
        const root = rootRef.current
        if (root && root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" })
    }, [view])

    return rootRef
}

// One view at a time, swapped in place like moderation's account steps.
export function SectionSwitcher({ view, children }: { view: string; children: ReactNode }) {
    const rootRef = useSwapScrollReset(view)

    return (
        <div ref={rootRef} className="scroll-mt-4">
            <AnimatePresence mode="wait" initial={false}>
                <motion.div
                    key={view}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={SECTION_SWAP_TRANSITION}
                >
                    {children}
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

export function SectionBackButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-2 text-muted-foreground hover:text-foreground"
            onClick={onClick}
        >
            <ArrowLeft className="size-4" />
            {label}
        </Button>
    )
}

export function SectionView({
    title,
    description,
    action,
    stackAction,
    backLabel,
    onBack,
    children
}: {
    title: string
    description?: ReactNode
    action?: ReactNode
    stackAction?: boolean
    backLabel: string
    onBack: () => void
    children: ReactNode
}) {
    return (
        <section className="space-y-3">
            <SectionBackButton label={backLabel} onClick={onBack} />
            <SettingsSectionHeader
                title={title}
                description={description}
                action={action}
                stackAction={stackAction}
            />
            {children}
        </section>
    )
}

// Save and Cancel for inline edits, matching Account's name editing.
export function SettingsFormActions({
    isSaving,
    canSave = true,
    saveLabel = "Save",
    savingLabel = "Saving...",
    onSave,
    onCancel,
    className
}: {
    isSaving: boolean
    canSave?: boolean
    saveLabel?: string
    savingLabel?: string
    onSave: () => void
    onCancel: () => void
    className?: string
}) {
    return (
        <div className={cn("flex gap-2", className)}>
            <Button onClick={onSave} disabled={isSaving || !canSave} size="sm">
                <Save className="h-4 w-4" />
                {isSaving ? savingLabel : saveLabel}
            </Button>
            <Button onClick={onCancel} disabled={isSaving} variant="outline" size="sm">
                <X className="h-4 w-4" />
                Cancel
            </Button>
        </div>
    )
}

export function StatusDot({ active, label }: { active: boolean; label: string }) {
    return (
        <span className="flex items-center gap-2 text-muted-foreground text-xs">
            <span
                className={cn(
                    "size-2 rounded-full",
                    active ? "bg-green-500" : "bg-muted-foreground/40"
                )}
            />
            {label}
        </span>
    )
}
