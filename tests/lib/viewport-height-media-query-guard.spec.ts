import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

// On phones (interactive-widget=resizes-content), each viewport-height, aspect-ratio,
// or orientation @media flip forces Chrome to rebuild active stylesheet rule sets and
// reload web fonts while the keyboard animates. Use matchMedia (useMediaQuery) instead.

const SRC_ROOT = path.resolve(import.meta.dirname, "../../src")
const SCANNED_EXTENSIONS = new Set([".css", ".ts", ".tsx", ".js", ".jsx", ".html"])

const FORBIDDEN_MEDIA_FEATURE_RE =
    /\b(?:(?:min-|max-)?(?:device-)?(?:height|aspect-ratio)|orientation)\s*(?::|[<>]=?)|[<>]=?\s*(?:device-)?(?:height|aspect-ratio)\b/i

const CSS_MEDIA_RULE_RE = /@media\b([^{;]+)\{/gi
const CUSTOM_VARIANT_RE = /@custom-variant\b([^;{}]+)/gi
const TAILWIND_ARBITRARY_MEDIA_RE = /\[@media([^\]]+)\]/gi
const TAILWIND_ORIENTATION_VARIANT_RE = /(?:^|[\s"'`:])(?:portrait|landscape):[a-z0-9![_-]/gi

const stripBlockCommentsPreservingLines = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))

const getLineNumber = (source: string, index: number): number => {
    let line = 1
    for (let i = 0; i < index; i += 1) {
        if (source.charCodeAt(i) === 10) line += 1
    }
    return line
}

const findViewportHeightMediaQueries = (source: string, fileLabel: string): string[] => {
    const cleaned = stripBlockCommentsPreservingLines(source)
    const violations: string[] = []

    const checkConditionMatches = (regex: RegExp) => {
        regex.lastIndex = 0
        for (const match of cleaned.matchAll(regex)) {
            const condition = match[1] ?? ""
            if (!FORBIDDEN_MEDIA_FEATURE_RE.test(condition)) continue
            const line = getLineNumber(cleaned, match.index)
            violations.push(`${fileLabel}:${line}: ${match[0].replace(/\s+/g, " ").trim()}`)
        }
    }

    checkConditionMatches(CSS_MEDIA_RULE_RE)
    checkConditionMatches(CUSTOM_VARIANT_RE)
    checkConditionMatches(TAILWIND_ARBITRARY_MEDIA_RE)

    TAILWIND_ORIENTATION_VARIANT_RE.lastIndex = 0
    for (const match of cleaned.matchAll(TAILWIND_ORIENTATION_VARIANT_RE)) {
        const line = getLineNumber(cleaned, match.index)
        violations.push(`${fileLabel}:${line}: ${match[0].trim()}`)
    }

    return violations
}

const collectSourceFiles = (dir: string): string[] => {
    const files: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            files.push(...collectSourceFiles(fullPath))
            continue
        }
        if (SCANNED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
            files.push(fullPath)
        }
    }
    return files
}

describe("viewport-height media query guard", () => {
    it("detects height, aspect-ratio, and orientation CSS media rules and Tailwind variants", () => {
        const badSamples = [
            "@media (max-height: 620px) { .a {} }",
            "@media (height <= 46rem) { .a {} }",
            "@media (max-width: 39rem), (max-aspect-ratio: 1 / 1) { .a {} }",
            "@media (orientation: portrait) { .a {} }",
            "@custom-variant short (@media (max-height: 620px));",
            '<div className="[@media(max-height:620px)]:hidden" />',
            '<div className="[@media(min-height:820px)]:gap-8" />',
            '<div className="[@media(orientation:landscape)]:flex" />',
            '<div className="portrait:hidden" />',
            '<div className="sm:landscape:flex" />'
        ]

        for (const sample of badSamples) {
            expect(findViewportHeightMediaQueries(sample, "sample")).not.toEqual([])
        }
    })

    it("allows width/preference media queries, matchMedia calls, and non-CSS identifiers", () => {
        const allowedSource = `
            @media (max-width: 39rem) { .a {} }
            @media (width >= 48rem) { .b {} }
            @media (prefers-reduced-motion: reduce) { .c {} }
            /* @media (max-height: 620px) { .commented {} } */
            const isShort = useMediaQuery("(max-height: 620px)")
            const labels = { portrait: "Portrait", landscape: "Landscape" }
            const el = <div className="[@media(hover:hover)_and_(pointer:fine)]:opacity-0" />
        `

        expect(findViewportHeightMediaQueries(allowedSource, "allowed")).toEqual([])
    })

    it("forbids height, aspect-ratio, and orientation @media rules across src/", () => {
        const violations: string[] = []
        for (const file of collectSourceFiles(SRC_ROOT)) {
            const relativePath = path.relative(SRC_ROOT, file).replaceAll("\\", "/")
            const content = readFileSync(file, "utf8")
            violations.push(...findViewportHeightMediaQueries(content, `src/${relativePath}`))
        }

        expect(violations).toEqual([])
    })
})
