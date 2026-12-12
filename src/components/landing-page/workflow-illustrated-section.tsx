"use client"

import { motion, useReducedMotion, useTransform } from "motion/react"
import { createRef, type RefObject, useRef, useState } from "react"

import {
    type UseCase,
    useCases,
    type WorkflowPortrait,
    workflowPortraits
} from "@/components/landing-page/content"
import {
    Capability,
    RevealedText,
    type SceneRefs,
    useSceneProgress
} from "@/components/landing-page/scroll-scene"
import { SectionHead } from "@/components/landing-page/shared"
import { cn } from "@/lib/utils"

function StagePortrait({
    portrait,
    index,
    ...refs
}: SceneRefs & { portrait: WorkflowPortrait; index: number }) {
    const progress = useSceneProgress(refs)
    // Scroll selects the portrait. A timed dissolve finishes even when scrolling stops.
    // The first and last stay put so the stage is never empty on the way in or out.
    const opacity = useTransform(() => {
        // Adjacent scenes can otherwise round opposite ways at the exact same boundary.
        const phase = Math.round(progress.get() * 10000) / 10000
        if (index > 0 && phase < 0) return 0
        if (index < workflowPortraits.length - 1 && phase >= 1) return 0
        return 1
    })
    return (
        <motion.img
            className="absolute inset-0 size-full object-contain p-2 mix-blend-plus-lighter transition-opacity duration-500 ease-in-out"
            src={portrait.src}
            srcSet={portrait.srcSet}
            sizes={portrait.sizes}
            alt=""
            loading="lazy"
            decoding="async"
            style={{ opacity }}
        />
    )
}

function WorkflowScene({
    index,
    role,
    reduced,
    ...refs
}: SceneRefs & {
    index: number
    role: UseCase
    reduced: boolean
}) {
    const progress = useSceneProgress(refs)
    const opacity = useTransform(progress, [-0.3, 0.15, 0.95, 1.35], [0.4, 1, 1, 0.4])
    const y = useTransform(progress, [-0.3, 0.15], [24, 0])
    const portrait = workflowPortraits[index]
    return (
        <article
            ref={refs.sceneRef}
            className={cn(
                "flex flex-col justify-center py-10",
                !reduced && "md:min-h-[min(70svh,40rem)] md:py-16"
            )}
        >
            <div className={cn("mb-6 h-[min(52svh,26rem)]", !reduced && "md:hidden")}>
                <img
                    src={portrait.src}
                    srcSet={portrait.srcSet}
                    sizes={portrait.sizes}
                    alt={portrait.alt}
                    width={800}
                    height={1200}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-contain"
                />
            </div>
            <motion.div style={reduced ? undefined : { opacity, y }}>
                <h3 className="mb-5 font-medium text-2xl leading-tight [color:var(--landing-fg)] md:text-3xl">
                    {role.title}
                </h3>
                <p className="mb-8 max-w-md text-base leading-relaxed [color:var(--landing-muted)] md:text-lg">
                    <RevealedText text={role.description} progress={progress} reduced={reduced} />
                </p>
                <ul className="space-y-4">
                    {role.items.map(({ label, Icon }, itemIndex) => (
                        <Capability
                            key={label}
                            label={label}
                            Icon={Icon}
                            index={itemIndex}
                            progress={progress}
                            reduced={reduced}
                        />
                    ))}
                </ul>
            </motion.div>
        </article>
    )
}

export function WorkflowIllustratedSection({
    containerRef
}: {
    containerRef: RefObject<HTMLDivElement | null>
}) {
    const reduced = useReducedMotion() === true
    const [sceneRefs] = useState(() => useCases.map(() => createRef<HTMLElement>()))
    const stageRef = useRef<HTMLDivElement>(null)
    return (
        <section
            id="workflows"
            className="border-t py-16 [border-color:var(--landing-border)] md:py-24"
        >
            <div className="mx-auto max-w-7xl px-5 md:px-8">
                <SectionHead className="mb-6 md:mb-8" title="How a chat begins" />
                <div
                    className={cn(
                        "grid gap-x-12 lg:gap-x-20",
                        reduced ? "md:grid-cols-2 md:gap-y-8" : "md:grid-cols-2"
                    )}
                >
                    {!reduced && (
                        <div aria-hidden="true" className="relative hidden md:block">
                            <div
                                ref={stageRef}
                                className="sticky top-24 isolate h-[min(70svh,40rem)] overflow-clip"
                            >
                                {workflowPortraits.map((portrait, index) => (
                                    <StagePortrait
                                        key={portrait.src}
                                        portrait={portrait}
                                        index={index}
                                        containerRef={containerRef}
                                        sceneRef={sceneRefs[index]}
                                        anchorRef={stageRef}
                                    />
                                ))}
                                <div className="pointer-events-none absolute inset-0 [background:radial-gradient(ellipse_at_center,transparent_45%,var(--landing-bg)_95%)]" />
                            </div>
                        </div>
                    )}
                    <div className={cn(reduced && "contents")}>
                        {useCases.map((role, index) => (
                            <WorkflowScene
                                key={role.title}
                                role={role}
                                index={index}
                                containerRef={containerRef}
                                sceneRef={sceneRefs[index]}
                                anchorRef={stageRef}
                                reduced={reduced}
                            />
                        ))}
                    </div>
                </div>
            </div>
        </section>
    )
}
