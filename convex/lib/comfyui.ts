import { parseImageSizeInput } from "@/lib/image-aspect-ratios"
import type { ImageResolution } from "./models"

/** The address as it's saved. Only https, since the key goes along with every request. */
export const normalizeComfyEndpoint = (endpoint: string) => {
    const text = endpoint.trim()
    const url = URL.canParse(text) ? new URL(text) : null
    return url?.protocol === "https:" ? url.origin : null
}

const PIXELS: Record<ImageResolution, number> = {
    "1K": 1024 ** 2,
    "2K": 2048 ** 2,
    "4K": 4096 ** 2
}
// Every model takes sides that divide by this.
const SIDE_STEP = 32

export const getComfySize = (aspectRatio: string, resolution: ImageResolution) => {
    const shape = parseImageSizeInput(aspectRatio)
    if (!shape) return null
    const ratio = shape.width / shape.height
    if (ratio > 4 || ratio < 1 / 4) return null
    const toSide = (side: number) => Math.round(side / SIDE_STEP) * SIDE_STEP
    return {
        width: toSide(Math.sqrt(PIXELS[resolution] * ratio)),
        height: toSide(Math.sqrt(PIXELS[resolution] / ratio))
    }
}

const RESOLUTION_ORDER: readonly ImageResolution[] = ["1K", "2K", "4K"]

export const isAboveComfyLimit = (resolution: string, limit: ImageResolution) =>
    RESOLUTION_ORDER.indexOf(resolution as ImageResolution) > RESOLUTION_ORDER.indexOf(limit)

export const COMFY_ID_PREFIX = "comfyui:"
