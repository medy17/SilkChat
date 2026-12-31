import { cn } from "@/lib/utils"

/**
 * The panda in place of an icon, for notices and empty states with room for a picture. One drawing
 * serves both themes. See docs/ARTWORK.md for which states get one and how to add a scene.
 */
export function EmptyStateArtwork({
    scene,
    className
}: {
    scene: "usage-reset" | "no-images" | "no-matches" | "no-files" | "no-memories" | "no-models"
    className?: string
}) {
    return (
        <img
            src={`/artwork/${scene}.webp`}
            alt=""
            width={960}
            height={880}
            draggable={false}
            className={cn("mx-auto h-auto w-56 select-none", className)}
        />
    )
}
