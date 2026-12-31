import { EmptyStateArtwork } from "@/components/empty-state-artwork"
import { Logo } from "@/components/logo"
import { NoticeDialog } from "@/components/notices/notice-dialog"
import {
    type ResetNotice,
    ResetNoticeArtwork,
    UsageResetNoticeContent,
    NOTICE_HEADING_CLASS,
    NOTICE_MESSAGE_CLASS,
    defaultResetHeading,
    resetDescription
} from "@/components/notices/usage-reset-notice"
import { Button } from "@/components/ui/button"
import {
    ResponsivePopover,
    ResponsivePopoverContent,
    ResponsivePopoverTrigger
} from "@/components/ui/responsive-popover"
import {
    RESET_ARTWORK,
    type ResetArtwork,
    USAGE_RESET_HEADING_MAX_LENGTH,
    USAGE_RESET_MESSAGE_MAX_LENGTH
} from "@/convex/lib/usage_resets"
import { cn } from "@/lib/utils"
import { Eye, Pencil } from "lucide-react"
import { useState } from "react"

const ARTWORK_LABELS: Record<ResetArtwork | "logo", string> = {
    logo: "SilkChat Logo",
    "usage-reset": "Golden Ticket",
    "no-images": "Instant Photo",
    "no-matches": "Binoculars",
    "no-files": "Cardboard Box",
    "no-memories": "Pencil",
    "no-models": "Cables"
}

function EditableText({
    label,
    value,
    onChange,
    onBlur,
    placeholder,
    maxLength,
    className
}: {
    label: string
    value: string
    onChange: (value: string) => void
    onBlur?: () => void
    placeholder: string
    maxLength: number
    className: string
}) {
    // The mirror sizes the field to its wrapped lines even without field-sizing support.
    return (
        <div className={cn("grid w-full", className)}>
            <span aria-hidden="true" dir="auto" className="invisible col-start-1 row-start-1">
                {value || placeholder}
                {"\u200b"}
            </span>
            <textarea
                dir="auto"
                rows={1}
                aria-label={label}
                maxLength={maxLength}
                value={value}
                onBlur={onBlur}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
                className="col-start-1 row-start-1 min-h-0 w-full resize-none overflow-hidden rounded-[var(--radius-sm)] bg-transparent text-center outline-none transition-colors [overflow-wrap:anywhere] [text-wrap:inherit] placeholder:text-muted-foreground hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-ring"
            />
        </div>
    )
}

export function ResetNoticeEditor({
    notice,
    artwork,
    onArtworkChange,
    heading,
    onHeadingChange,
    message,
    onMessageChange
}: {
    notice: ResetNotice
    artwork?: ResetArtwork
    onArtworkChange: (artwork: ResetArtwork | undefined) => void
    heading?: string
    onHeadingChange: (heading: string | undefined) => void
    message: string
    onMessageChange: (message: string) => void
}) {
    const [choosing, setChoosing] = useState(false)
    const [previewing, setPreviewing] = useState(false)
    return (
        <section className="space-y-2" aria-label="Reset Notice">
            <div className="flex items-center justify-between gap-2">
                <h4 className="font-medium text-sm">Reset Notice</h4>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPreviewing(true)}>
                    <Eye className="size-4" /> Preview Notice
                </Button>
            </div>
            <div className="flex flex-col items-center rounded-[var(--radius-xl)] border bg-card px-4 py-6 text-center text-card-foreground sm:px-6 sm:py-8">
                <ResponsivePopover open={choosing} onOpenChange={setChoosing}>
                    <ResponsivePopoverTrigger asChild>
                        <button
                            type="button"
                            aria-label="Change Artwork"
                            className="group relative cursor-pointer rounded-[var(--radius-lg)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <ResetNoticeArtwork kind={notice.kind} artwork={artwork} />
                            <span className="absolute -top-1 -right-2 grid size-7 place-items-center rounded-[var(--radius-md)] border bg-card text-muted-foreground transition-colors group-hover:text-foreground">
                                <Pencil className="size-3.5" />
                            </span>
                        </button>
                    </ResponsivePopoverTrigger>
                    <ResponsivePopoverContent title="Notice Artwork" className="p-0">
                        <div className="grid grid-cols-4 gap-2 p-4">
                            {(["logo", ...RESET_ARTWORK] as const).map((scene) => {
                                const option = scene === "logo" ? undefined : scene
                                return (
                                    <button
                                        type="button"
                                        key={scene}
                                        aria-label={ARTWORK_LABELS[scene]}
                                        title={ARTWORK_LABELS[scene]}
                                        aria-pressed={artwork === option}
                                        onClick={() => {
                                            onArtworkChange(option)
                                            setChoosing(false)
                                        }}
                                        className="grid aspect-square cursor-pointer place-items-center rounded-[var(--radius-lg)] border border-transparent outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/5"
                                    >
                                        {option ? (
                                            <EmptyStateArtwork scene={option} className="w-12" />
                                        ) : (
                                            <Logo className="size-7" />
                                        )}
                                    </button>
                                )
                            })}
                        </div>
                    </ResponsivePopoverContent>
                </ResponsivePopover>
                <div className="w-full max-w-md space-y-2">
                    <EditableText
                        label="Notice Heading"
                        value={heading ?? defaultResetHeading(notice)}
                        onChange={onHeadingChange}
                        onBlur={() => {
                            if (!heading?.trim() || heading.trim() === defaultResetHeading(notice))
                                onHeadingChange(undefined)
                        }}
                        placeholder={defaultResetHeading(notice)}
                        maxLength={USAGE_RESET_HEADING_MAX_LENGTH}
                        className={NOTICE_HEADING_CLASS}
                    />
                    <EditableText
                        label="Message to Users"
                        value={message}
                        onChange={onMessageChange}
                        placeholder="Add a message..."
                        maxLength={USAGE_RESET_MESSAGE_MAX_LENGTH}
                        className={NOTICE_MESSAGE_CLASS}
                    />
                    <p className="text-pretty text-muted-foreground text-sm leading-relaxed">
                        {resetDescription(notice)}
                    </p>
                </div>
            </div>
            {previewing && (
                <NoticeDialog
                    primary="Close Preview"
                    pending={false}
                    error={false}
                    onAcknowledge={() => setPreviewing(false)}
                >
                    <UsageResetNoticeContent notice={notice} />
                </NoticeDialog>
            )}
        </section>
    )
}
