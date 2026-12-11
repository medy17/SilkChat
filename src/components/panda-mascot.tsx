import { cn } from "@/lib/utils"
import {
    type RefObject,
    type SVGProps,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState
} from "react"

type PandaMascotProps = SVGProps<SVGSVGElement> & {
    // Ears to chin, for when a phone keyboard leaves room for a small one. Render it at 10:7.
    variant?: "full" | "face"
    isCurious?: boolean
    // Incognito chat: hat, trench coat and sunglasses, glaring sideways over the glasses. With
    // isCurious the glasses slide down his nose and he peeks at what's being typed.
    isIncognito?: boolean
    // The image starter: camera up, framing the viewer.
    isPhotographing?: boolean
    // Voice input: a paw behind his ear.
    isListening?: boolean
    // Goes up whenever something nice happens, such as a file being attached, and he smiles.
    cheerCount?: number
}

// Cut at half size from four paintings, with one head shared by every pose. Swapping heads
// would double his face for a few frames. Positions are in the paintings' own pixels.
const layer = (name: string, x: number, y: number, width: number, height: number) => ({
    href: `/artwork/mascot/${name}.webp`,
    x,
    y,
    width,
    height
})
const BODY = layer("body", 340, 490, 1000, 580)
const HEAD = layer("head", 480, 0, 840, 740)
const PAW = layer("paw", 460, 540, 300, 280)
const SMILE = layer("hiding-smile", 650, 470, 280, 140)
const INCOGNITO_BODY = layer("incognito-body", 340, 490, 1000, 580)
const INCOGNITO_FROWN = layer("incognito-frown", 650, 470, 280, 140)
const INCOGNITO_GLASSES = layer("incognito-glasses", 600, 330, 400, 180)
const INCOGNITO_HAT = layer("incognito-hat", 440, -70, 920, 520)
const PHOTO_NECK = layer("photo-neck", 810, 520, 480, 350)
const PHOTO_FRONT = layer("photo-front", 240, 270, 1100, 800)
const LISTENING_BODY = layer("listening-body", 340, 490, 1000, 580)
const LISTENING_ARM = layer("listening-arm", 1110, 270, 310, 660)
const LAYERS = [BODY, HEAD, PAW]
const INCOGNITO_LAYERS = [INCOGNITO_BODY, INCOGNITO_FROWN, INCOGNITO_GLASSES, INCOGNITO_HAT]
const PHOTO_LAYERS = [PHOTO_NECK, PHOTO_FRONT]
const LISTENING_LAYERS = [LISTENING_BODY, LISTENING_ARM]

// The gap between blinks and the length of each are random within these ranges. A shorter gap
// looks like a twitch, a longer one like a stare, and an even rhythm looks mechanical.
const MIN_BLINK_GAP_MS = 2_500
const MAX_BLINK_GAP_MS = 6_000
const MIN_BLINK_MS = 200
const MAX_BLINK_MS = 400

const MIN_GLANCE_GAP_MS = 5_000
const MAX_GLANCE_GAP_MS = 11_000
const MIN_GLANCE_MS = 700
const MAX_GLANCE_MS = 1_500

const DOZE_AFTER_MS = 60_000
const DOZING_BREATH_RATE = 0.6

// Five pokes this close together make him dizzy.
const DIZZY_POKE_COUNT = 5
const DIZZY_POKE_WINDOW_MS = 2_000
const REACTION_MS = { happy: 1_100, dizzy: 2_800 }

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min)
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

// Part of the painting, so these match its ink and paper rather than the theme.
const INK = "#171412"
const EYE_WHITE = "#f8f5ee"
const IRIS = "#5b4034"
const LID = "#e2dcd2"
const EYE_PATCH = "#2c2f2c"

// The swirl from the crash page, with fewer turns and a thicker line so it reads at 128px.
const DIZZY_SPIRAL = Array.from({ length: 46 }, (_, i) => {
    const angle = (i / 45) * Math.PI * 3.3
    const radius = (i / 45) * 42
    return `${i ? "L" : "M"} ${(Math.cos(angle) * radius).toFixed(1)} ${(Math.sin(angle) * radius).toFixed(1)}`
}).join(" ")

// The <image>s' own onLoad isn't used: React drops a load event that arrives before it commits
// the element. Opening a new chat from a thread renders him inside a navigation, and his layers
// loaded during it, so he stayed invisible. These loads can't be missed, and the <image>s draw
// the same files from the cache.
function useLayersLoaded(layers: { href: string }[]) {
    const [isLoaded, setIsLoaded] = useState(false)

    useEffect(() => {
        let isCurrent = true
        Promise.all(
            layers.map(({ href }) => {
                const image = new Image()
                image.src = href
                return image.decode()
            })
        ).then(
            () => {
                if (isCurrent) setIsLoaded(true)
            },
            // A layer that fails to load keeps him out of that pose, as a missing arm would show.
            () => {}
        )
        return () => {
            isCurrent = false
        }
    }, [layers])

    return isLoaded
}

function useBlinking(
    layersRef: RefObject<SVGGElement | null>,
    { isCurious, isPaused }: { isCurious: boolean; isPaused: boolean }
) {
    const timesRef = useRef<{ last: number; next: number } | null>(null)

    useEffect(() => {
        if (isPaused || prefersReducedMotion()) return

        const now = performance.now()
        // Kept across pose changes, so starting and stopping typing can't hold off a blink.
        timesRef.current ??= {
            last: now,
            next: now + randomBetween(MIN_BLINK_GAP_MS, MAX_BLINK_GAP_MS)
        }
        const times = timesRef.current
        // Eyes tend to blink as they move, so he does when he looks down at the composer.
        if (isCurious && now - times.last >= MIN_BLINK_GAP_MS) times.next = now

        let timer: number
        const waitForNextBlink = () => {
            timer = window.setTimeout(blink, times.next - performance.now())
        }
        const blink = () => {
            const duration = randomBetween(MIN_BLINK_MS, MAX_BLINK_MS)
            for (const eye of layersRef.current?.querySelectorAll(".panda-mascot-blink") ?? []) {
                eye.animate(
                    { transform: ["scaleY(1)", "scaleY(0.06)", "scaleY(1)"] },
                    { duration, easing: "ease-in-out" }
                )
            }
            times.last = performance.now()
            times.next = times.last + randomBetween(MIN_BLINK_GAP_MS, MAX_BLINK_GAP_MS)
            waitForNextBlink()
        }
        waitForNextBlink()
        return () => window.clearTimeout(timer)
    }, [isCurious, isPaused, layersRef])
}

/** Looks off to one side for a moment every so often. */
function useGlance(isEnabled: boolean) {
    const [glance, setGlance] = useState<"left" | "right" | null>(null)

    useEffect(() => {
        if (!isEnabled || prefersReducedMotion()) return

        let timer: number
        const waitForNextGlance = () => {
            timer = window.setTimeout(
                () => {
                    setGlance(Math.random() < 0.5 ? "left" : "right")
                    timer = window.setTimeout(
                        () => {
                            setGlance(null)
                            waitForNextGlance()
                        },
                        randomBetween(MIN_GLANCE_MS, MAX_GLANCE_MS)
                    )
                },
                randomBetween(MIN_GLANCE_GAP_MS, MAX_GLANCE_GAP_MS)
            )
        }
        waitForNextGlance()
        return () => {
            window.clearTimeout(timer)
            setGlance(null)
        }
    }, [isEnabled])

    return glance
}

/** True once nobody has touched the page for a while, until they do. */
function useDozing(isEnabled: boolean) {
    const [isDozing, setIsDozing] = useState(false)

    useEffect(() => {
        if (!isEnabled) return

        let lastActivity = performance.now()
        let isAsleep = false
        let timer: number
        const waitForSleep = () => {
            const remaining = lastActivity + DOZE_AFTER_MS - performance.now()
            if (remaining <= 0) {
                isAsleep = true
                setIsDozing(true)
                return
            }
            timer = window.setTimeout(waitForSleep, remaining)
        }
        const onActivity = () => {
            lastActivity = performance.now()
            if (!isAsleep) return
            isAsleep = false
            setIsDozing(false)
            waitForSleep()
        }

        const events = ["pointermove", "pointerdown", "keydown", "wheel"] as const
        for (const event of events) {
            window.addEventListener(event, onActivity, { passive: true })
        }
        waitForSleep()
        return () => {
            window.clearTimeout(timer)
            for (const event of events) window.removeEventListener(event, onActivity)
            setIsDozing(false)
        }
    }, [isEnabled])

    return isDozing
}

const isPageFocused = () => document.visibilityState === "visible" && document.hasFocus()

function usePageFocused() {
    const [isFocused, setIsFocused] = useState(true)

    useEffect(() => {
        const update = () => setIsFocused(isPageFocused())
        update()
        window.addEventListener("focus", update)
        window.addEventListener("blur", update)
        document.addEventListener("visibilitychange", update)
        return () => {
            window.removeEventListener("focus", update)
            window.removeEventListener("blur", update)
            document.removeEventListener("visibilitychange", update)
        }
    }, [])

    return isFocused
}

/** Brief reactions to being poked or cheered. Dizziness has to wear off before the next one. */
function useReaction(cheerCount: number) {
    const [reaction, setReaction] = useState<{ kind: keyof typeof REACTION_MS } | null>(null)
    const pokesRef = useRef<number[]>([])
    const seenCheersRef = useRef(cheerCount)

    const react = useCallback(
        (kind: keyof typeof REACTION_MS) =>
            setReaction((current) => (current?.kind === "dizzy" ? current : { kind })),
        []
    )

    useEffect(() => {
        if (seenCheersRef.current === cheerCount) return
        seenCheersRef.current = cheerCount
        react("happy")
    }, [cheerCount, react])

    useEffect(() => {
        if (!reaction) return
        const timer = window.setTimeout(() => setReaction(null), REACTION_MS[reaction.kind])
        return () => window.clearTimeout(timer)
    }, [reaction])

    const poke = () => {
        const now = performance.now()
        const recent = pokesRef.current.filter((time) => now - time < DIZZY_POKE_WINDOW_MS)
        recent.push(now)
        const isTooMuch = recent.length >= DIZZY_POKE_COUNT
        pokesRef.current = isTooMuch ? [] : recent
        react(isTooMuch ? "dizzy" : "happy")
    }

    return { reaction: reaction?.kind ?? null, poke }
}

function PandaEye({
    side,
    cx,
    cy,
    clipId
}: {
    side: "left" | "right"
    cx: number
    cy: number
    clipId: string
}) {
    return (
        <g transform={`translate(${cx} ${cy})`}>
            <g fill="none" stroke={LID} strokeWidth="12" strokeLinecap="round">
                <path className="panda-mascot-asleep-lid" d="M -34 -6 C -18 20 18 20 34 -6" />
                <path className="panda-mascot-happy-lid" d="M -34 12 C -18 -18 18 -18 34 12" />
                <path className="panda-mascot-spiral" d={DIZZY_SPIRAL} strokeWidth="11" />
            </g>
            <g className={`panda-mascot-eye panda-mascot-eye-${side}`}>
                <g className="panda-mascot-blink">
                    <clipPath id={clipId}>
                        <ellipse rx="30" ry="36" />
                    </clipPath>
                    <ellipse rx="35" ry="41" fill={INK} />
                    <ellipse rx="30" ry="36" fill={EYE_WHITE} />
                    <g clipPath={`url(#${clipId})`}>
                        <g className="panda-mascot-pupil">
                            <circle r="26" fill={INK} />
                            <circle cy="8" r="15" fill={IRIS} />
                            <circle cy="3" r="12" fill={INK} />
                            <circle cx="-3" cy="-9" r="8" fill={EYE_WHITE} />
                        </g>
                    </g>
                    {/* A heavy upper lid in the patch's own color, drooping toward the outer
                        corner, for his incognito glare. */}
                    <clipPath id={`${clipId}-lid`}>
                        <ellipse rx="35" ry="41" />
                    </clipPath>
                    <g className="panda-mascot-glare-lid" clipPath={`url(#${clipId}-lid)`}>
                        <g className="panda-mascot-glare-lid-shape">
                            <path
                                d={`M -40 -60 L 40 -60 L 40 ${side === "left" ? -16 : -6} L -40 ${side === "left" ? -6 : -16} Z`}
                                fill={EYE_PATCH}
                            />
                            <path
                                d={`M -40 ${side === "left" ? -6 : -16} L 40 ${side === "left" ? -16 : -6}`}
                                stroke={INK}
                                strokeWidth="9"
                            />
                        </g>
                    </g>
                </g>
            </g>
        </g>
    )
}

/**
 * The panda above an empty composer, as a paper puppet: painted layers that only move, rotate,
 * scale, and fade. See docs/ARTWORK.md for how the layers are made and how to add a pose.
 */
export function PandaMascot({
    className,
    variant = "full",
    isCurious = false,
    isIncognito = false,
    isPhotographing = false,
    isListening = false,
    cheerCount = 0,
    onPointerDown,
    ...props
}: PandaMascotProps) {
    const instanceId = useId().replaceAll(":", "")
    const layersRef = useRef<SVGGElement>(null)
    const isLoaded = useLayersLoaded(LAYERS)
    const isIncognitoLoaded = useLayersLoaded(INCOGNITO_LAYERS)
    const isPhotoLoaded = useLayersLoaded(PHOTO_LAYERS)
    const isListeningLoaded = useLayersLoaded(LISTENING_LAYERS)

    const isEveryday = !isIncognito && !isPhotographing && !isListening
    const isDozing = useDozing(isEveryday)
    const isFocused = usePageFocused()
    const { reaction, poke } = useReaction(cheerCount)
    const shownReaction = isEveryday && !isDozing ? reaction : null
    const glance = useGlance(isEveryday && !isCurious && !isDozing && !shownReaction)
    useBlinking(layersRef, { isCurious, isPaused: isDozing || shownReaction !== null })

    useEffect(() => {
        // Changing the CSS duration instead would make his breathing jump.
        for (const part of layersRef.current?.querySelectorAll(
            ".panda-mascot-breath, .panda-mascot-head-breath"
        ) ?? []) {
            for (const animation of part.getAnimations()) {
                animation.updatePlaybackRate(isDozing ? DOZING_BREATH_RATE : 1)
            }
        }
    }, [isDozing])

    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            // Cropped to his head and shoulders. With the whole body in frame his eyes are about
            // 5px wide here, and none of the poses read. Any tighter cuts through his raised arms.
            // The face crop is only as tall as his head, but as wide as his widest pose: the camera
            // reaches x 340, and a dizzy wobble swings an ear out to about 1370 and up to y -10.
            viewBox={variant === "face" ? "291 -20 1129 790" : "335 -10 1050 1050"}
            role="img"
            aria-label="SilkChat's panda"
            className={cn(
                "panda-mascot",
                variant === "face" && "panda-mascot-face",
                isCurious && "panda-mascot-curious",
                // Poses wait for their layers, so he never swaps bodies without his arms.
                isIncognito && isIncognitoLoaded && "panda-mascot-incognito",
                isListening && !isIncognito && isListeningLoaded && "panda-mascot-listening",
                isPhotographing &&
                    !isIncognito &&
                    !isListening &&
                    isPhotoLoaded &&
                    "panda-mascot-photo",
                isDozing && "panda-mascot-dozing",
                // Asleep in a window nobody is using, he needn't cost anything. Awake, he'd stare.
                isDozing && !isFocused && "panda-mascot-still",
                shownReaction && `panda-mascot-${shownReaction}`,
                glance && `panda-mascot-glance-${glance}`,
                "overflow-hidden",
                className
            )}
            onPointerDown={(event) => {
                if (isEveryday) poke()
                onPointerDown?.(event)
            }}
            {...props}
        >
            <style>{`
                /* His lower body fades out along a curve. The second gradient keeps the top half,
                   ears included, out of the vignette. */
                .panda-mascot {
                    mask-image:
                        radial-gradient(
                            ellipse 75% 54% at 50% 45%,
                            #000 68%,
                            rgb(0 0 0 / 0.86) 74%,
                            rgb(0 0 0 / 0.5) 83%,
                            rgb(0 0 0 / 0.16) 92%,
                            transparent 100%
                        ),
                        linear-gradient(#000 50%, transparent 50%);
                }

                .panda-mascot-layers { opacity: 0; }
                .panda-mascot-loaded { opacity: 1; }

                /* The crop cuts through his neck, so only the bottom fades. */
                .panda-mascot-face {
                    mask-image: linear-gradient(#000 78%, transparent 98%);
                }

                .panda-mascot-breath { transform-origin: 780px 1400px; }
                .panda-mascot-head { transform-origin: 870px 650px; }
                .panda-mascot-pupil { transform: translate(2px, -9px); }
                .panda-mascot-eye, .panda-mascot-blink { transform-origin: 0 0; }
                .panda-mascot-asleep-lid, .panda-mascot-happy-lid, .panda-mascot-spiral {
                    opacity: 0;
                }
                .panda-mascot-spiral { transform-origin: 0 0; }

                .panda-mascot-glance-left .panda-mascot-pupil { transform: translate(-13px, -3px); }
                .panda-mascot-glance-right .panda-mascot-pupil { transform: translate(14px, -3px); }

                .panda-mascot-curious .panda-mascot-head {
                    transform: translateY(26px) rotate(-8deg);
                }
                .panda-mascot-curious .panda-mascot-pupil { transform: translate(-3px, 13px); }

                /* Dozing */
                .panda-mascot-dozing .panda-mascot-head {
                    transform: translateY(38px) rotate(5deg);
                }
                .panda-mascot-dozing .panda-mascot-eye { transform: scaleY(0); }
                .panda-mascot-dozing .panda-mascot-asleep-lid { opacity: 1; }

                /* Poked or cheered */
                .panda-mascot-happy .panda-mascot-head {
                    transform: translateY(-10px) rotate(-4deg);
                }
                .panda-mascot-happy .panda-mascot-eye { transform: scaleY(0); }
                .panda-mascot-happy .panda-mascot-happy-lid,
                .panda-mascot-happy .panda-mascot-smile { opacity: 1; }

                /* Poked too much */
                .panda-mascot-dizzy .panda-mascot-eye { transform: scaleY(0); }
                .panda-mascot-dizzy .panda-mascot-spiral { opacity: 1; }
                .panda-mascot-dizzy .panda-mascot-head { transform: none; }

                /* Incognito. The hat drops on from above and the glasses slide down into place. */
                .panda-mascot-smile, .panda-mascot-frown { opacity: 0; }
                .panda-mascot-incognito-body, .panda-mascot-glare-lid { opacity: 0; }
                .panda-mascot-hat { opacity: 0; transform: translateY(-180px); }
                .panda-mascot-glasses { opacity: 0; transform: translateY(-60px); }

                .panda-mascot-incognito .panda-mascot-incognito-body,
                .panda-mascot-incognito .panda-mascot-frown,
                .panda-mascot-incognito .panda-mascot-glare-lid { opacity: 1; }
                .panda-mascot-incognito .panda-mascot-hat { opacity: 1; transform: none; }
                /* Lower than painted, so his eyes clear the frames. */
                .panda-mascot-incognito .panda-mascot-glasses {
                    opacity: 1;
                    transform: translateY(16px);
                }
                .panda-mascot-incognito .panda-mascot-body,
                .panda-mascot-incognito .panda-mascot-paw { opacity: 0; }
                /* Chin down, glaring sideways from under the brim. */
                .panda-mascot-incognito .panda-mascot-head {
                    transform: translateY(10px) rotate(-2deg);
                }
                .panda-mascot-incognito .panda-mascot-pupil { transform: translate(15px, 7px); }
                /* Small enough that the hat's crown clears the top of the frame. */
                .panda-mascot-incognito .panda-mascot-lean { transform: scale(0.94); }

                /* Peeking: the glasses slide down his nose, his lids lift, and he looks down
                   at what's being typed. */
                .panda-mascot-incognito.panda-mascot-curious .panda-mascot-head {
                    transform: translateY(20px) rotate(-5deg);
                }
                .panda-mascot-incognito.panda-mascot-curious .panda-mascot-glasses {
                    transform: translateY(40px);
                }
                .panda-mascot-incognito.panda-mascot-curious .panda-mascot-glare-lid-shape {
                    transform: translateY(-12px);
                }
                .panda-mascot-incognito.panda-mascot-curious .panda-mascot-pupil {
                    transform: translate(-3px, 13px);
                }

                /* Listening. His arm comes up behind his head, the one layer between it and his body. */
                .panda-mascot-listening-body { opacity: 0; }
                .panda-mascot-listening-arm { opacity: 0; transform: translateY(460px); }

                .panda-mascot-listening .panda-mascot-listening-body,
                .panda-mascot-listening .panda-mascot-smile { opacity: 1; }
                .panda-mascot-listening .panda-mascot-listening-arm { opacity: 1; transform: none; }
                .panda-mascot-listening .panda-mascot-body,
                .panda-mascot-listening .panda-mascot-paw { opacity: 0; }
                .panda-mascot-listening .panda-mascot-head {
                    transform: translate(6px, 8px) rotate(3deg);
                }
                .panda-mascot-listening .panda-mascot-pupil { transform: translate(10px, -6px); }

                /* Taking a photo */
                .panda-mascot-photo-neck { opacity: 0; }
                .panda-mascot-photo-front { opacity: 0; transform: translateY(300px); }

                .panda-mascot-photo .panda-mascot-photo-neck,
                .panda-mascot-photo .panda-mascot-smile { opacity: 1; }
                .panda-mascot-photo .panda-mascot-photo-front { opacity: 1; transform: none; }
                .panda-mascot-photo .panda-mascot-body,
                .panda-mascot-photo .panda-mascot-paw { opacity: 0; }
                /* As far as his everyday shoulder sticks out past this one. */
                .panda-mascot-photo .panda-mascot-body { transform: translateX(-34px); }
                /* Puts his eye behind the viewfinder and his nose beside the camera. */
                .panda-mascot-photo .panda-mascot-head {
                    transform: translate(58px, 30px) rotate(-9deg);
                }
                .panda-mascot-photo .panda-mascot-eye-left { transform: scaleY(0); }
                /* He looks at whoever he's photographing, not at what they type. */
                .panda-mascot-photo .panda-mascot-pupil { transform: none; }
                /* Makes room for the camera, which sticks out past his cheek. */
                .panda-mascot-lean { transform-origin: 860px 1040px; }
                .panda-mascot-photo .panda-mascot-lean { transform: translateX(57px) scale(0.95); }
                /* And here for the elbow, on the other side. */
                .panda-mascot-listening .panda-mascot-lean {
                    transform: translateX(-50px) scale(0.95);
                }

                @media (prefers-reduced-motion: no-preference) {
                    .panda-mascot-layers { transition: opacity 160ms ease-out; }
                    .panda-mascot-breath {
                        animation: panda-mascot-breathe 4.2s ease-in-out infinite;
                    }
                    .panda-mascot-head-breath {
                        animation: panda-mascot-head-bob 4.2s ease-in-out infinite;
                    }
                    .panda-mascot-head {
                        transition: transform 360ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    .panda-mascot-pupil, .panda-mascot-eye {
                        transition: transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    .panda-mascot-smile, .panda-mascot-frown, .panda-mascot-paw,
                    .panda-mascot-glare-lid, .panda-mascot-asleep-lid, .panda-mascot-happy-lid, .panda-mascot-spiral {
                        transition: opacity 160ms ease-out;
                    }
                    .panda-mascot-dizzy .panda-mascot-spiral {
                        animation: panda-mascot-spin 1100ms linear infinite;
                    }
                    .panda-mascot-dizzy .panda-mascot-head {
                        animation: panda-mascot-wobble ${REACTION_MS.dizzy}ms ease-in-out;
                    }
                    .panda-mascot-still .panda-mascot-breath,
                    .panda-mascot-still .panda-mascot-head-breath {
                        animation-play-state: paused;
                    }

                    /* Falls asleep slowly and wakes at the normal speed. */
                    .panda-mascot-dozing .panda-mascot-head {
                        transition: transform 2400ms ease-in-out;
                    }
                    .panda-mascot-dozing .panda-mascot-eye {
                        transition: transform 1400ms ease-in-out;
                    }
                    .panda-mascot-dozing .panda-mascot-asleep-lid {
                        transition: opacity 400ms ease-out 1100ms;
                    }

                    /* Bodies change one at a time: the new one covers the old, which then fades,
                       and the reverse on the way back. Fading both at once would show the page
                       through him, and cutting the old one would clip whatever sticks out. */
                    .panda-mascot-body {
                        transition:
                            opacity 140ms ease-out,
                            transform 360ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    .panda-mascot-incognito .panda-mascot-body,
                    .panda-mascot-listening .panda-mascot-body,
                    .panda-mascot-photo .panda-mascot-body {
                        transition:
                            opacity 220ms ease-in-out 140ms,
                            transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    .panda-mascot-incognito-body, .panda-mascot-listening-body,
                    .panda-mascot-photo-neck {
                        transition: opacity 160ms ease-out 120ms;
                    }
                    .panda-mascot-incognito .panda-mascot-incognito-body,
                    .panda-mascot-listening .panda-mascot-listening-body,
                    .panda-mascot-photo .panda-mascot-photo-neck {
                        transition: opacity 140ms ease-out;
                    }
                    /* Lifted off first on the way out, so the hat never hangs in the air. */
                    .panda-mascot-hat {
                        transition:
                            opacity 120ms ease-out 120ms,
                            transform 300ms ease-in;
                    }
                    /* Gone before they could drift up across his eyes. */
                    .panda-mascot-glasses {
                        transition:
                            opacity 90ms ease-out,
                            transform 300ms ease-in;
                    }
                    .panda-mascot-incognito .panda-mascot-hat {
                        transition:
                            opacity 120ms ease-out,
                            transform 460ms cubic-bezier(0.34, 1.2, 0.64, 1);
                    }
                    /* The glasses follow the hat on, and slide down his nose at the head's pace. */
                    .panda-mascot-incognito .panda-mascot-glasses {
                        transition:
                            opacity 120ms ease-out 140ms,
                            transform 420ms cubic-bezier(0.16, 1, 0.3, 1) 140ms;
                    }
                    .panda-mascot-incognito.panda-mascot-curious .panda-mascot-glasses,
                    .panda-mascot-glare-lid-shape {
                        transition: transform 360ms cubic-bezier(0.16, 1, 0.3, 1);
                    }

                    .panda-mascot-listening-arm {
                        transition:
                            opacity 140ms ease-out 120ms,
                            transform 300ms ease-in;
                    }
                    .panda-mascot-listening .panda-mascot-listening-arm {
                        transition:
                            opacity 120ms ease-out,
                            transform 420ms cubic-bezier(0.34, 1.1, 0.64, 1);
                    }
                    .panda-mascot-lean {
                        transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    /* Lowered first and faded late, so it doesn't vanish in front of his face. */
                    .panda-mascot-photo-front {
                        transition:
                            opacity 140ms ease-out 140ms,
                            transform 300ms ease-in;
                    }
                    /* The same curve as the head and the lean, so they arrive as one movement. */
                    .panda-mascot-photo .panda-mascot-photo-front {
                        transition:
                            opacity 120ms ease-out,
                            transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
                    }
                    .panda-mascot-photo .panda-mascot-head { transition-duration: 420ms; }
                }

                @keyframes panda-mascot-spin { to { transform: rotate(360deg); } }
                /* Dies down to nothing, so he doesn't snap upright at the end. */
                @keyframes panda-mascot-wobble {
                    0%, 100% { transform: none; }
                    10% { transform: translateY(8px) rotate(8deg); }
                    26% { transform: translateY(14px) rotate(-9deg); }
                    42% { transform: translateY(12px) rotate(7deg); }
                    58% { transform: translateY(10px) rotate(-6deg); }
                    74% { transform: translateY(6px) rotate(4deg); }
                    88% { transform: translateY(2px) rotate(-2deg); }
                }
                @keyframes panda-mascot-breathe {
                    0%, 100% { transform: scaleY(1); }
                    50% { transform: scaleY(1.016); }
                }
                /* The lift of the body's scale at the neck, so the two stay joined. */
                @keyframes panda-mascot-head-bob {
                    0%, 100% { transform: translateY(0); }
                    50% { transform: translateY(-12px); }
                }
            `}</style>

            <g
                ref={layersRef}
                className={cn("panda-mascot-layers", isLoaded && "panda-mascot-loaded")}
            >
                <g className="panda-mascot-lean">
                    <g className="panda-mascot-breath">
                        <image className="panda-mascot-body" {...BODY} />
                        <image className="panda-mascot-incognito-body" {...INCOGNITO_BODY} />
                        <image className="panda-mascot-listening-body" {...LISTENING_BODY} />
                        <image className="panda-mascot-listening-arm" {...LISTENING_ARM} />
                        <image className="panda-mascot-photo-neck" {...PHOTO_NECK} />
                    </g>
                    <g className="panda-mascot-head-breath">
                        <g className="panda-mascot-head">
                            <image {...HEAD} />
                            <image className="panda-mascot-smile" {...SMILE} />
                            <image className="panda-mascot-frown" {...INCOGNITO_FROWN} />
                            <PandaEye
                                side="left"
                                cx={714}
                                cy={341}
                                clipId={`left-eye-${instanceId}`}
                            />
                            <PandaEye
                                side="right"
                                cx={943}
                                cy={390}
                                clipId={`right-eye-${instanceId}`}
                            />
                            <image className="panda-mascot-glasses" {...INCOGNITO_GLASSES} />
                            <image className="panda-mascot-hat" {...INCOGNITO_HAT} />
                        </g>
                    </g>
                    <g className="panda-mascot-breath">
                        <image className="panda-mascot-paw" {...PAW} />
                        <image className="panda-mascot-photo-front" {...PHOTO_FRONT} />
                    </g>
                </g>
            </g>
        </svg>
    )
}
