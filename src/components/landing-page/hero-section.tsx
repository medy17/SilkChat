"use client"

import { Link } from "@tanstack/react-router"
import { ArrowDown, ArrowRight } from "lucide-react"
import {
    easeInOut,
    type MotionStyle,
    motion,
    useInView,
    useReducedMotion,
    useScroll,
    useTransform
} from "motion/react"
import { type RefObject, useRef } from "react"

import Chat from "@/assets/hero/chat.svg"
import Many from "@/assets/hero/many.svg"
import Minds from "@/assets/hero/minds.svg"
import One from "@/assets/hero/one.svg"
import { GithubIcon } from "@/components/brand-icons"
import { MarbleBust, wreathImage } from "@/components/landing-page/marble-bust"
import { SilkBackdrop, scrollToSection } from "@/components/landing-page/shared"
import { MagneticButton } from "@/components/magnetic-button"
import { Button } from "@/components/ui/button"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useResolvedThemeMode } from "@/hooks/use-resolved-theme-mode"
import { getOptimizedStaticImageUrl } from "@/lib/static-image-urls"
import { useThemeStore } from "@/lib/theme-store"

const marks = [
    { name: "gemini", tint: "bg-indigo-400" },
    { name: "claude", tint: "bg-orange-400" },
    { name: "deepseek", tint: "bg-blue-500" },
    { name: "grok", tint: "bg-sky-300" },
    { name: "openai", tint: "bg-violet-300" }
]

function ProviderWreath({ reducedMotion }: { reducedMotion: boolean }) {
    return (
        <>
            <div className="hero-wreath" aria-hidden="true">
                <img {...wreathImage} alt="" draggable={false} />
            </div>
            <div className="hero-emblems" aria-hidden="true">
                {marks.map(({ name, tint }, index) => {
                    // Share the exact URL between the badge and both CSS masks.
                    const src = getOptimizedStaticImageUrl({
                        src: `/hero/${name}.webp`,
                        width: 320,
                        quality: 65
                    })
                    const mask = { maskImage: `url(${src})` }
                    return (
                        <div
                            key={name}
                            className="hero-emblem"
                            style={{
                                animationDelay: `calc(var(--turn) * ${-index / marks.length})`
                            }}
                        >
                            <img src={src} alt="" draggable={false} />
                            <span className={`hero-tint ${tint}`} style={mask} />
                            {!reducedMotion && (
                                <span
                                    className="hero-glint"
                                    style={mask}
                                    onPointerEnter={({ currentTarget }) => {
                                        currentTarget.animate(
                                            [
                                                { backgroundPosition: "100% 50%", opacity: 0 },
                                                {
                                                    backgroundPosition: "50% 50%",
                                                    opacity: 1,
                                                    offset: 0.42
                                                },
                                                { backgroundPosition: "0% 50%", opacity: 0 }
                                            ],
                                            { duration: 720, easing: "ease-out" }
                                        )
                                    }}
                                />
                            )}
                        </div>
                    )
                })}
            </div>
        </>
    )
}

function HeroActions() {
    return (
        <div className="hero-actions flex flex-wrap items-center justify-center gap-4">
            <MagneticButton>
                <Button
                    asChild
                    size="lg"
                    className="h-14 px-8 font-semibold text-lg shadow-lg shadow-primary/20 transition-all hover:scale-105 active:scale-95"
                >
                    <Link to="/auth/$pathname" params={{ pathname: "login" }}>
                        Get Started Free
                        <ArrowRight className="ml-2 h-5 w-5" />
                    </Link>
                </Button>
            </MagneticButton>
            <Button
                asChild
                size="lg"
                variant="outline"
                className="h-14 gap-2 px-8 font-semibold text-lg transition-all hover:scale-105 active:scale-95"
            >
                <a href="https://github.com/medy17/silkchat" target="_blank" rel="noreferrer">
                    <GithubIcon className="h-5 w-5" />
                    Star on GitHub
                </a>
            </Button>
        </div>
    )
}

// The bust opens as the page scrolls: the wreath and headline fade, the crown lifts,
// and the collage unfolds. Phones save the second half of the headline for the opened
// bust, so neither screen is crowded or empty. Reduced motion and short screens get the closed bust.
export function HeroSection({ containerRef }: { containerRef: RefObject<HTMLDivElement | null> }) {
    const mode = useThemeStore((state) => state.themeState.currentMode)
    const resolvedMode = useResolvedThemeMode(mode)
    const track = useRef<HTMLElement>(null)
    const orbit = useRef<HTMLDivElement>(null)
    const inView = useInView(orbit)
    const reduced = useReducedMotion() === true
    const compact = useMediaQuery("(max-height: 33rem)")
    const stacked = useMediaQuery("(max-width: 39rem), (max-aspect-ratio: 1 / 1)", {
        initializeWithValue: false
    })
    const shortPhone = useMediaQuery("(max-width: 39rem) and (max-height: 46rem)", {
        initializeWithValue: false
    })
    const pinned = !reduced && !compact
    const { scrollYProgress } = useScroll({
        container: containerRef,
        target: track,
        offset: ["start start", "end end"]
    })

    // The wreath clears the opening before the collage unfolds. Hold the
    // finished composition through the last quarter of the pin.
    const fade = useTransform(scrollYProgress, [0.02, 0.2], [1, 0])
    const headlineY = useTransform(scrollYProgress, [0, 0.24], [0, -44])
    const actionY = useTransform(scrollYProgress, [0, 0.2], [0, 24])
    const visibility = useTransform(() => (fade.get() === 0 ? "hidden" : "visible"))
    const halo = useTransform(scrollYProgress, [0.04, 0.26], [1, 0], { ease: easeInOut })
    const haloVisibility = useTransform(() => (halo.get() === 0 ? "hidden" : "visible"))
    const spin = useTransform(() => (halo.get() === 0 ? "paused" : "running"))
    const lift = useTransform(scrollYProgress, [0.16, 0.59], [0, 1], { ease: easeInOut })
    const bloom = useTransform(scrollYProgress, [0.25, 0.75], [0, 1])
    const closing = useTransform(scrollYProgress, [0.18, 0.36], [0, 1])
    const closingY = useTransform(scrollYProgress, [0.18, 0.4], [24, 0])
    const closingVisibility = useTransform(() => (closing.get() === 0 ? "hidden" : "visible"))
    return (
        <section id="hero" ref={track} className={pinned ? "marble-track" : undefined}>
            <motion.div
                className="hero-head"
                data-stacked={stacked ? "true" : undefined}
                data-short-phone={shortPhone ? "true" : undefined}
                style={
                    pinned
                        ? ({
                              "--lift-crown": lift,
                              "--halo": halo,
                              "--halo-visibility": haloVisibility,
                              "--spin": spin,
                              "--bloom": bloom
                          } as MotionStyle)
                        : undefined
                }
            >
                <SilkBackdrop
                    className="-z-10"
                    silkClassName="opacity-70 dark:opacity-55"
                    overlayClassName="bg-background/35"
                    speed={resolvedMode === "dark" ? 5 : 3.4}
                />
                <div className="hero-content">
                    <div className="hero-headline">
                        <motion.h1 style={pinned ? { opacity: fade, y: headlineY } : undefined}>
                            <span className="hero-phrase">
                                <span className="sr-only">Many minds.</span>
                                <Many aria-hidden="true" />
                                <Minds aria-hidden="true" />
                            </span>{" "}
                            <span className="hero-phrase">
                                <span className="sr-only">One chat.</span>
                                <One aria-hidden="true" />
                                <Chat aria-hidden="true" />
                            </span>
                        </motion.h1>
                        <div className="hero-portrait">
                            <div
                                className="hero-orbit"
                                ref={orbit}
                                data-spinning={inView && !reduced}
                            >
                                <MarbleBust />
                                <ProviderWreath reducedMotion={reduced} />
                            </div>
                        </div>
                    </div>
                    <motion.div
                        className="hero-message"
                        style={pinned ? { opacity: fade, y: actionY, visibility } : undefined}
                    >
                        <p>
                            Talk through an idea with Claude, GPT, and Gemini without explaining it
                            twice.
                        </p>
                        <HeroActions />
                    </motion.div>
                </div>
                {pinned && (
                    <motion.div
                        className="hero-closing"
                        style={{ opacity: closing, y: closingY, visibility: closingVisibility }}
                    >
                        {/* The h1 already reads this line to screen readers. */}
                        <span className="hero-closing-phrase" aria-hidden="true">
                            <One />
                            <Chat />
                        </span>
                        <Button
                            variant="ghost"
                            size="lg"
                            className="h-11 text-base"
                            onClick={() => scrollToSection(containerRef.current, "models")}
                        >
                            Explore
                            <ArrowDown />
                        </Button>
                    </motion.div>
                )}
            </motion.div>
        </section>
    )
}
