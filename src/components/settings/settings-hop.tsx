import { SECTION_SWAP_TRANSITION, useSwapScrollReset } from "@/components/settings/settings-section"
import { Link, type LinkProps, useNavigate } from "@tanstack/react-router"
import { motion, useReducedMotion } from "motion/react"
import {
    type MouseEvent,
    type ReactNode,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState
} from "react"

type HopTarget = Pick<LinkProps, "to" | "search">
type Hop = (target: HopTarget) => void

const SettingsHopContext = createContext<Hop | null>(null)

// Moving between a guide and the page that opens it swaps like a section in Models: the page
// fades out, then the next one fades in. Other settings navigation swaps instantly.
export function SettingsHop({ pathname, children }: { pathname: string; children: ReactNode }) {
    const navigate = useNavigate()
    const reduceMotion = useReducedMotion()
    // The page being left, kept until the next one has mounted so it can start hidden.
    const [leaving, setLeaving] = useState<{ from: string; target: HopTarget } | null>(null)
    const navigatedRef = useRef(false)

    // biome-ignore lint/correctness/useExhaustiveDependencies: clears once the page has changed.
    useEffect(() => {
        setLeaving(null)
        navigatedRef.current = false
    }, [pathname])

    const hop = useCallback<Hop>(
        (target) => {
            if (reduceMotion) {
                void navigate(target)
                return
            }
            setLeaving((current) => current ?? { from: pathname, target })
        },
        [navigate, pathname, reduceMotion]
    )

    const isLeaving = leaving?.from === pathname
    const isEntering = leaving !== null && !isLeaving
    const rootRef = useSwapScrollReset(pathname)

    return (
        <SettingsHopContext.Provider value={hop}>
            <div ref={rootRef} className="scroll-mt-4">
                <motion.div
                    key={pathname}
                    initial={isEntering ? { opacity: 0 } : false}
                    animate={{ opacity: isLeaving ? 0 : 1 }}
                    transition={SECTION_SWAP_TRANSITION}
                    onAnimationComplete={() => {
                        if (!isLeaving || !leaving || navigatedRef.current) return
                        navigatedRef.current = true
                        void navigate(leaving.target)
                    }}
                >
                    {children}
                </motion.div>
            </div>
        </SettingsHopContext.Provider>
    )
}

// A link between a guide and its page. Plain clicks fade the page out first; modified clicks
// and links outside settings behave as normal links.
export function SettingsHopLink({
    to,
    search,
    className,
    children
}: HopTarget & { className?: string; children: ReactNode }) {
    const hop = useContext(SettingsHopContext)

    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
        if (!hop || event.defaultPrevented || event.button !== 0) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        hop({ to, search })
    }

    return (
        <Link to={to} search={search} className={className} onClick={handleClick}>
            {children}
        </Link>
    )
}
