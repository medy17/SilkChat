import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { MAX_SKILLS_PER_CHAT } from "@/convex/lib/skill_bundle"
import { useSession } from "@/hooks/auth-hooks"
import { useIsMobile } from "@/hooks/use-mobile"
import { useSkillDraftStore } from "@/lib/skill-draft-store"
import { useDiskCachedQuery } from "@/lib/convex-cached-query"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useMemo, useRef, useState } from "react"

// Matches the chat transition's minimum, so a fast load doesn't flash the skeleton.
const SKELETON_MIN_MS = 500

/**
 * A skeleton that starts when `started` turns true, then stays up until `pending` clears
 * and at least SKELETON_MIN_MS has passed. Closing the picker mid-load keeps it, so the
 * Skills line doesn't drop out during the closing animation.
 */
function useHeldLoading(started: boolean, pending: boolean) {
    const startedAt = useRef<number | null>(null)
    const [held, setHeld] = useState(false)
    const loading = started || (held && pending)
    useEffect(() => {
        if (loading) {
            startedAt.current ??= performance.now()
            setHeld(true)
            return
        }
        if (startedAt.current === null) return
        const remaining = SKELETON_MIN_MS - (performance.now() - startedAt.current)
        startedAt.current = null
        if (remaining <= 0) {
            setHeld(false)
            return
        }
        const timeoutId = window.setTimeout(() => setHeld(false), remaining)
        return () => window.clearTimeout(timeoutId)
    }, [loading])
    return loading || held
}

/**
 * Holds on to what the subscription last loaded for a key. Once it stops, the disk cache
 * falls back to the copy it read on mount, which may predate this load; the popover's
 * closing animation would then drop or change the Skills line.
 */
function useLastLoaded<T>(key: string, value: T | undefined) {
    const [last, setLast] = useState<{ key: string; value: T } | null>(null)
    useEffect(() => {
        if (value !== undefined) setLast({ key, value })
    }, [key, value])
    return value ?? (last?.key === key ? last.value : undefined)
}

/**
 * The composer's view of a chat's skills. A new chat can pick from the library, starting
 * from the skills that are on for new chats. A chat that has started reports the skills it
 * was created with and can't change them.
 */
export function useChatSkillPicker(threadId: string | undefined, options?: { enabled?: boolean }) {
    const enabled = options?.enabled ?? true
    const session = useSession()
    const isMobile = useIsMobile()
    const navigate = useNavigate()
    const userId = session.user?.id
    // Served from the disk cache while closed, so the Skills line is there on the first
    // frame; the subscription only runs while the picker is open, to refresh it.
    const libraryResult = useDiskCachedQuery(
        api.skills.listMySkills,
        { key: `skills-library:${userId}`, default: undefined, forceCache: true },
        enabled && userId && !threadId ? {} : "skip"
    )
    const threadSkillsResult = useDiskCachedQuery(
        api.skills.listThreadSkills,
        { key: `thread-skills:${threadId}`, default: undefined, forceCache: true },
        enabled && userId && threadId ? { threadId: threadId as Id<"threads"> } : "skip"
    )
    const library = useLastLoaded(
        `skills-library:${userId}`,
        libraryResult && !("error" in libraryResult) ? libraryResult : undefined
    )
    const threadSkills = useLastLoaded(
        `thread-skills:${threadId}`,
        threadSkillsResult && !("error" in threadSkillsResult) ? threadSkillsResult : undefined
    )
    const picked = useSkillDraftStore((state) => state.picked)
    const setPicked = useSkillDraftStore((state) => state.setPicked)
    const locked = Boolean(threadId)

    const skills = useMemo(
        () => (library ?? []).map((skill) => ({ slug: skill.slug, enabled: skill.enabled })),
        [library]
    )
    const selectedNames = useMemo(() => {
        if (locked) return threadSkills ?? []
        const installed = new Set(skills.map((skill) => skill.slug))
        const names = picked
            ? picked.filter((slug) => installed.has(slug))
            : skills
                  .filter((skill) => skill.enabled)
                  .map((skill) => skill.slug)
                  .sort()
        // A chat takes this many at most. With more switched on than that, the server keeps
        // the first ones by name, so the same ones are shown as on here.
        return names.slice(0, MAX_SKILLS_PER_CHAT)
    }, [locked, threadSkills, skills, picked])
    const atLimit = !locked && selectedNames.length >= MAX_SKILLS_PER_CHAT
    // Open with nothing cached yet, so the Skills line holds a skeleton until it loads.
    const pending = Boolean(userId) && (locked ? threadSkills : library) === undefined
    const loading = useHeldLoading(enabled && pending, pending)

    return {
        locked,
        skills,
        selectedNames,
        selectedSlugs: useMemo(() => new Set(selectedNames), [selectedNames]),
        // A started chat with no skills still shows the line, with its empty note.
        visible: (locked ? threadSkills : library) !== undefined,
        loading,
        // No more can be switched on, only off.
        atLimit,
        toggle: (slug: string, on: boolean) => {
            if (on && atLimit) return
            setPicked(
                on
                    ? [...new Set([...selectedNames, slug])]
                    : selectedNames.filter((name) => name !== slug)
            )
        },
        // Closes the surface it was opened from first. A mobile drawer closes through a
        // history entry, so leaving has to wait for that entry to pop.
        browse: (close: () => void) => {
            close()
            let left = false
            const leave = () => {
                if (left) return
                left = true
                window.removeEventListener("popstate", leave)
                void navigate({ to: "/settings/skills", search: { tab: "browse" } })
            }
            if (!isMobile) return leave()
            window.addEventListener("popstate", leave, { once: true })
            window.setTimeout(leave, 150)
        }
    }
}
