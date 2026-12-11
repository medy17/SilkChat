import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
    DETAIL_TOOLTIP_DELAY_MS,
    Tooltip,
    TooltipContent,
    TooltipTrigger
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { GripVertical, Star } from "lucide-react"
import { Reorder, useDragControls } from "motion/react"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"

export type ReorderableFavoriteItem = {
    id: string
    label: string
    leading?: ReactNode
    badges?: ReactNode
    subtitle?: string
    dimmed?: boolean
}

export const moveItemInList = <T,>(
    items: readonly T[],
    fromIndex: number,
    toIndex: number
): T[] => {
    if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= items.length ||
        toIndex >= items.length
    ) {
        return [...items]
    }
    const next = [...items]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    return next
}

function ReorderableFavoriteRow({
    item,
    index,
    canReorder,
    onDragStart,
    onDragEnd,
    onMove,
    onRemove
}: {
    item: ReorderableFavoriteItem
    index: number
    canReorder: boolean
    onDragStart: () => void
    onDragEnd: () => void
    onMove: (id: string, fromIndex: number, toIndex: number) => void
    onRemove: (id: string) => void
}) {
    const dragControls = useDragControls()
    const [isDragging, setIsDragging] = useState(false)

    return (
        <Reorder.Item
            value={item.id}
            dragListener={false}
            dragControls={dragControls}
            onDragStart={() => {
                setIsDragging(true)
                onDragStart()
            }}
            onDragEnd={() => {
                setIsDragging(false)
                onDragEnd()
            }}
            className={cn("relative select-none list-none", isDragging && "z-20")}
        >
            <Card
                className={cn(
                    "gap-0 rounded-[var(--radius-xl)] px-3 py-2.5 shadow-xs transition-shadow",
                    item.dimmed && "bg-muted/20 opacity-70",
                    isDragging && "border-primary/40 shadow-md ring-1 ring-primary/20"
                )}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {/* Drag with a pointer; with the keyboard, arrow keys move the row. */}
                        <button
                            type="button"
                            disabled={!canReorder}
                            data-favorite-handle={item.id}
                            onPointerDown={(event) => {
                                if (!canReorder) return
                                event.preventDefault()
                                dragControls.start(event)
                            }}
                            onKeyDown={(event) => {
                                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
                                event.preventDefault()
                                onMove(item.id, index, index + (event.key === "ArrowUp" ? -1 : 1))
                            }}
                            aria-label={`Reorder ${item.label}`}
                            aria-keyshortcuts="ArrowUp ArrowDown"
                            className={cn(
                                "flex size-7 shrink-0 touch-none items-center justify-center rounded-[var(--radius-md)] text-muted-foreground transition-colors",
                                canReorder
                                    ? "cursor-grab hover:bg-accent hover:text-foreground active:cursor-grabbing"
                                    : "cursor-default opacity-35"
                            )}
                        >
                            <GripVertical className="size-4" />
                        </button>
                        {item.leading && <div className="shrink-0">{item.leading}</div>}
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate font-medium text-sm">{item.label}</span>
                                {item.badges}
                            </div>
                            {item.subtitle && (
                                <p className="truncate text-muted-foreground text-xs">
                                    {item.subtitle}
                                </p>
                            )}
                        </div>
                    </div>

                    <Tooltip delayDuration={DETAIL_TOOLTIP_DELAY_MS}>
                        <TooltipTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => onRemove(item.id)}
                                aria-label={`Remove ${item.label} from favorites`}
                                aria-pressed={true}
                                className="size-7 shrink-0 rounded-[var(--radius-md)] bg-accent text-primary hover:bg-accent/80"
                            >
                                <Star className="size-4 fill-primary text-primary" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">Remove from Favorites</TooltipContent>
                    </Tooltip>
                </div>
            </Card>
        </Reorder.Item>
    )
}

export function ReorderableFavoritesList({
    items,
    emptyMessage,
    onReorder,
    onRemove
}: {
    items: readonly ReorderableFavoriteItem[]
    emptyMessage: string
    onReorder: (nextIds: string[]) => void
    onRemove: (id: string) => void
}) {
    const [dragOrder, setDragOrder] = useState<string[] | null>(null)
    const dragOrderRef = useRef<string[] | null>(null)
    const groupRef = useRef<HTMLUListElement>(null)
    // The handle a keyboard move came from; moving its row in the DOM can drop focus.
    const pendingFocusIdRef = useRef<string | null>(null)

    const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
    const committedIds = useMemo(() => items.map((item) => item.id), [items])

    const visibleItems = useMemo(() => {
        if (!dragOrder) return items
        const ordered: ReorderableFavoriteItem[] = []
        const seen = new Set<string>()
        for (const id of dragOrder) {
            const item = itemById.get(id)
            if (item && !seen.has(id)) {
                seen.add(id)
                ordered.push(item)
            }
        }
        for (const item of items) {
            if (!seen.has(item.id)) ordered.push(item)
        }
        return ordered
    }, [dragOrder, itemById, items])

    const visibleIds = useMemo(() => visibleItems.map((item) => item.id), [visibleItems])

    // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the moved row re-renders.
    useEffect(() => {
        const id = pendingFocusIdRef.current
        if (!id) return
        pendingFocusIdRef.current = null
        const handle = [
            ...(groupRef.current?.querySelectorAll<HTMLButtonElement>("[data-favorite-handle]") ??
                [])
        ].find((element) => element.dataset.favoriteHandle === id)
        if (handle && document.activeElement !== handle) handle.focus()
    }, [visibleIds])

    const handleDragStart = useCallback(() => {
        dragOrderRef.current = committedIds
        setDragOrder(committedIds)
    }, [committedIds])

    const handleReorder = useCallback((nextIds: string[]) => {
        dragOrderRef.current = nextIds
        setDragOrder(nextIds)
    }, [])

    const handleDragEnd = useCallback(() => {
        const finalIds = dragOrderRef.current
        dragOrderRef.current = null
        setDragOrder(null)
        if (!finalIds) return
        const changed =
            finalIds.length !== committedIds.length ||
            finalIds.some((id, index) => id !== committedIds[index])
        if (changed) onReorder(finalIds)
    }, [committedIds, onReorder])

    const handleMove = useCallback(
        (id: string, fromIndex: number, toIndex: number) => {
            const nextIds = moveItemInList(committedIds, fromIndex, toIndex)
            const changed = nextIds.some((nextId, index) => nextId !== committedIds[index])
            if (!changed) return
            pendingFocusIdRef.current = id
            onReorder(nextIds)
        },
        [committedIds, onReorder]
    )

    if (items.length === 0) {
        return (
            <Card className="rounded-[var(--radius-xl)] border-dashed px-4 py-5 text-center text-muted-foreground text-sm shadow-none">
                {emptyMessage}
            </Card>
        )
    }

    const canReorder = visibleItems.length > 1

    return (
        <Reorder.Group
            ref={groupRef}
            axis="y"
            values={visibleIds}
            onReorder={handleReorder}
            className="m-0 space-y-2 p-0"
        >
            {visibleItems.map((item, index) => (
                <ReorderableFavoriteRow
                    key={item.id}
                    item={item}
                    index={index}
                    canReorder={canReorder}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onMove={handleMove}
                    onRemove={onRemove}
                />
            ))}
        </Reorder.Group>
    )
}

export function SettingsFavoriteStarButton({
    name,
    isFavorite,
    canAddFavorite,
    maxFavorites,
    onToggle
}: {
    name: string
    isFavorite: boolean
    canAddFavorite: boolean
    maxFavorites: number
    onToggle: () => void
}) {
    const disabled = !isFavorite && !canAddFavorite
    const label = isFavorite
        ? `Remove ${name} from favorites`
        : disabled
          ? `Favorite limit reached (${maxFavorites})`
          : `Add ${name} to favorites`

    return (
        <Tooltip delayDuration={DETAIL_TOOLTIP_DELAY_MS}>
            <TooltipTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    aria-label={label}
                    aria-pressed={isFavorite}
                    onClick={onToggle}
                    className={cn(
                        "size-8 rounded-[var(--radius-md)] text-muted-foreground",
                        isFavorite && "bg-accent text-primary hover:bg-accent/80"
                    )}
                >
                    <Star className={cn("size-4", isFavorite && "fill-primary text-primary")} />
                </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
                {isFavorite
                    ? "Remove from Favorites"
                    : disabled
                      ? `Up to ${maxFavorites} favorites`
                      : "Add to Favorites"}
            </TooltipContent>
        </Tooltip>
    )
}
