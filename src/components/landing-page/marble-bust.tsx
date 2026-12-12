import { getResponsiveStaticImageProps } from "@/lib/static-image-urls"

// Match --orbit-width in landing-page.css. The portrait layout grows by 10% as it opens.
function orbitImage(src: string, sourceWidth: number, fraction: number) {
    return getResponsiveStaticImageProps({
        src,
        sourceWidth,
        sizes: [
            `(max-width: 39rem) and (max-height: 46rem) calc(clamp(9rem, 68svh - 14rem, 32svh) * ${fraction})`,
            `(max-width: 39rem) calc(min(77vw, 39svh, 26rem) * 1.1 * ${fraction})`,
            `(max-aspect-ratio: 1/1) calc(min(77vw, 39svh, 26rem) * 1.1 * ${fraction})`,
            `calc(min(32vw, 51svh, 42rem) * ${fraction})`
        ].join(", ")
    })
}

export const wreathImage = orbitImage("/hero/kotinos.webp", 1130, 1)
const bust = 0.865
const closed = orbitImage("/hero/marble.webp", 1086, bust)
const bowl = orbitImage("/hero/marble-bowl.webp", 1086, bust)
const crown = orbitImage("/hero/marble-cap.webp", 896, bust * 0.83)
const saturn = orbitImage("/hero/saturn.webp", 724, bust * 0.64)
const daisy = orbitImage("/hero/daisy.webp", 552, bust * 0.5)
const peak = orbitImage("/hero/peak.webp", 554, bust * 0.49)
const butterfly = orbitImage("/hero/butterfly.webp", 472, bust * 0.43)

// The two ink strokes pass behind the curls and in front of the neck.
function InkOrbit({ front = false }: { front?: boolean }) {
    return (
        <svg
            aria-hidden="true"
            className="marble-ink"
            viewBox="0 0 1086 1448"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {front ? (
                <>
                    <path pathLength="1" d="M1164 277 C1158 543 607 957 178 1069" />
                    <path
                        pathLength="1"
                        d="M73 1067 Q112 1066 123 995 Q118 1060 161 1055 Q114 1063 108 1134 Q112 1069 73 1067Z"
                    />
                    <path
                        pathLength="1"
                        d="M1077 -203 Q1117 -210 1128 -271 Q1125 -212 1164 -220 Q1124 -210 1112 -150 Q1114 -207 1077 -203Z"
                    />
                </>
            ) : (
                <path
                    pathLength="1"
                    d="M80 1005 C-192 1000 -72 751 238 517 M847 168 Q1166 54 1164 277"
                />
            )}
        </svg>
    )
}

export function MarbleBust() {
    return (
        <div className="marble-bust">
            <div className="marble-open" aria-hidden="true">
                <InkOrbit />
                <img className="relative w-full" {...bowl} alt="" draggable={false} />
                <img className="marble-crown" {...crown} alt="" draggable={false} />
                <img className="collage-piece collage-saturn" {...saturn} alt="" />
                <img className="collage-piece collage-daisy" {...daisy} alt="" />
                <img className="collage-piece collage-peak" {...peak} alt="" />
                <img className="collage-piece collage-butterfly" {...butterfly} alt="" />
                <img className="marble-lip w-full" {...bowl} alt="" />
                <InkOrbit front />
            </div>
            <img
                className="marble-closed"
                {...closed}
                width="1086"
                height="1448"
                fetchPriority="high"
                draggable={false}
                alt="A marble head crowned with AI provider emblems opens to reveal a mountain, a daisy, Saturn, and a butterfly."
            />
        </div>
    )
}
