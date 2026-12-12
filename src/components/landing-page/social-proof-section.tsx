"use client"

import { type Testimonial, testimonials } from "@/components/landing-page/content"
import { SectionHead } from "@/components/landing-page/shared"
import { getOptimizedStaticImageUrl } from "@/lib/static-image-urls"

// One 3 × 2 sheet holds a carving for every testimonial.
const CARVINGS_URL = getOptimizedStaticImageUrl({
    src: "/hero/testimonials.webp",
    width: 768,
    quality: 65
})

// One looping set must be wider than its track, or it runs out before it wraps.
// The track is capped at 89rem, which three cards fill, gaps included.
const MIN_CARDS_PER_SET = 3
const SECONDS_PER_CARD = [18, 21]

function buildSet<T>(row: T[]) {
    const repeats = Math.ceil(MIN_CARDS_PER_SET / row.length)
    return Array.from({ length: repeats }, (_, repeatIndex) =>
        row.map((item, itemIndex) => ({ item, repeatIndex, itemIndex }))
    ).flat()
}

export function SocialProofSection() {
    const rows = [
        buildSet(testimonials.filter((_, index) => index % 2 === 0)),
        buildSet(testimonials.filter((_, index) => index % 2 === 1))
    ]

    return (
        <section
            id="testimonials"
            className="overflow-hidden border-t py-24 [border-color:var(--landing-border)]"
        >
            <style>
                {`
                    @keyframes landing-marquee {
                        from { transform: translateX(0); }
                        to { transform: translateX(-50%); }
                    }
                `}
            </style>

            <div className="mx-auto w-full max-w-7xl px-5 md:px-8">
                <SectionHead title="Loved by Builders">
                    Don't just take our word for it. Real workflows are moving into SilkChat because
                    it keeps models, search, images, artifacts, and keys under one roof.
                </SectionHead>
            </div>

            <div className="marble-reviews">
                {rows.map((set, rowIndex) => (
                    <div key={rowIndex === 0 ? "first" : "second"} className="overflow-hidden">
                        <div
                            className="flex w-max [animation:landing-marquee_linear_infinite] hover:[animation-play-state:paused] motion-reduce:[animation:none]"
                            style={{
                                animationDuration: `${set.length * SECONDS_PER_CARD[rowIndex]}s`,
                                animationDirection: rowIndex === 1 ? "reverse" : "normal"
                            }}
                        >
                            {[0, 1].map((groupIndex) => (
                                <div key={`${rowIndex}-${groupIndex}`} className="flex gap-3 pr-3">
                                    {set.map(({ item: testimonial, repeatIndex, itemIndex }) => (
                                        <TestimonialCard
                                            key={`${repeatIndex}-${itemIndex}`}
                                            testimonial={testimonial}
                                            duplicate={groupIndex > 0 || repeatIndex > 0}
                                        />
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </section>
    )
}

function TestimonialCard({
    testimonial,
    duplicate
}: {
    testimonial: Testimonial
    duplicate: boolean
}) {
    return (
        <article aria-hidden={duplicate} className="marble-review">
            <span
                aria-hidden="true"
                className="marble-review-art"
                style={{
                    backgroundImage: `url(${CARVINGS_URL})`,
                    backgroundPosition: testimonial.artPosition
                }}
            />
            <p>"{testimonial.quote}"</p>
            <div>
                <div className="font-medium text-sm [color:var(--landing-fg)]">
                    {testimonial.name}
                </div>
                <div className="text-sm [color:var(--landing-muted)]">{testimonial.role}</div>
            </div>
        </article>
    )
}
