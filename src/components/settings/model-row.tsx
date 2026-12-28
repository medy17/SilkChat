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
import type { ModelAbility } from "@/convex/schema/settings"
import { getAbilityIcon, getAbilityLabel } from "@/lib/models-providers-shared"
import { cn } from "@/lib/utils"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Image, Pencil, Trash2 } from "lucide-react"
import type { ReactNode } from "react"

export function ModelRow({
    name,
    badges,
    abilities,
    imageGeneration = false,
    meta,
    actions,
    dimmed = false,
    openModelId
}: {
    name: string
    badges?: ReactNode
    abilities: ModelAbility[]
    imageGeneration?: boolean
    meta?: ReactNode
    actions?: ReactNode
    dimmed?: boolean
    // Makes the whole row open this built-in model's page.
    openModelId?: string
}) {
    return (
        <Card
            className={cn(
                "gap-0 px-4 py-3 shadow-xs",
                dimmed && "bg-muted/20 opacity-60",
                openModelId &&
                    "relative transition-colors hover:bg-muted/40 has-[a:focus-visible]:bg-muted/40"
            )}
        >
            <div
                className={cn(
                    "flex justify-between gap-2",
                    openModelId
                        ? "items-center"
                        : "flex-col items-start sm:flex-row sm:items-center"
                )}
            >
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm">
                            {openModelId ? (
                                <Link
                                    to="/settings/ai-setup"
                                    search={{
                                        tab: "models",
                                        section: "built-in",
                                        model: openModelId
                                    }}
                                    className="outline-none after:absolute after:inset-0"
                                >
                                    {name}
                                </Link>
                            ) : (
                                name
                            )}
                        </h4>
                        {badges}
                    </div>
                    {(imageGeneration || abilities.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-0.75">
                            {imageGeneration && (
                                <Badge variant="secondary" className="gap-1.5 px-1.5 text-xs">
                                    <Image className="size-3" />
                                    Image Generation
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
                {(meta || actions || openModelId) && (
                    <div className="flex shrink-0 items-center gap-1">
                        {meta && <span className="mr-2">{meta}</span>}
                        {openModelId ? <div className="relative z-10">{actions}</div> : actions}
                        {openModelId && <ChevronRight className="size-4 text-muted-foreground" />}
                    </div>
                )}
            </div>
        </Card>
    )
}

export function EditModelButtons({
    name,
    onEdit,
    onDelete
}: {
    name: string
    onEdit: () => void
    onDelete: () => void
}) {
    return (
        <>
            <Button variant="ghost" size="icon" aria-label={`Edit ${name}`} onClick={onEdit}>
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
                        <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={onDelete} variant="destructive">
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
