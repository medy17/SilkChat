import { describe, expect, it, vi } from "vitest"

import {
    buildVercelOptimizedImageUrl,
    getResponsiveStaticImageProps,
    snapToVercelImageSize
} from "@/lib/static-image-urls"

describe("static-image-urls", () => {
    describe("snapToVercelImageSize", () => {
        it("rounds up to the nearest configured Vercel size", () => {
            expect(snapToVercelImageSize(96)).toBe(320)
            expect(snapToVercelImageSize(320)).toBe(320)
            expect(snapToVercelImageSize(700)).toBe(768)
        })

        it("clamps oversized requests to the largest configured size", () => {
            expect(snapToVercelImageSize(5000)).toBe(1600)
        })
    })

    describe("buildVercelOptimizedImageUrl", () => {
        it("builds a `/_vercel/image` url with an encoded source, snapped width, and quality", () => {
            expect(
                buildVercelOptimizedImageUrl({
                    src: "/persona_showcase/vampire_man.png",
                    width: 768,
                    quality: 70
                })
            ).toBe("/_vercel/image?url=%2Fpersona_showcase%2Fvampire_man.png&w=768&q=70")
        })

        it("defaults quality to 75 and snaps sub-minimum widths up to 320", () => {
            expect(buildVercelOptimizedImageUrl({ src: "/avatars/aria.webp", width: 96 })).toBe(
                "/_vercel/image?url=%2Favatars%2Faria.webp&w=320&q=75"
            )
        })
    })

    describe("getResponsiveStaticImageProps", () => {
        const image = { src: "/hero/marble.webp", sourceWidth: 470, sizes: "32vw" }

        it("keeps the original URL and omits optimizer candidates in development", () => {
            vi.stubEnv("DEV", true)
            expect(getResponsiveStaticImageProps(image)).toEqual({ src: image.src })
        })

        it("advertises only supported widths up to the source size and preserves quality", () => {
            vi.stubEnv("DEV", false)
            const url = "/_vercel/image?url=%2Fhero%2Fmarble.webp"
            expect(getResponsiveStaticImageProps({ ...image, quality: 70 })).toEqual({
                src: `${url}&w=384&q=70`,
                srcSet: `${url}&w=320&q=70 320w, ${url}&w=384&q=70 384w`,
                sizes: image.sizes
            })
        })

        it("skips responsive resizing when the source is smaller than every allowed width", () => {
            vi.stubEnv("DEV", false)
            expect(getResponsiveStaticImageProps({ ...image, sourceWidth: 256 })).toEqual({
                src: image.src
            })
        })
    })
})
