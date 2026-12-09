// Splits into lines, marks the ones that belong to a fenced code block, and returns the
// opening marker of a fence that never closes.
const scanFencedLines = (content: string) => {
    let openFence: string | undefined

    const lines = content.split(/(?<=\n)/).map((line) => {
        // A backtick fence's info string can't hold a backtick, so "```js``` is…" is inline code.
        const opening = /^ {0,3}(?:`{3,}(?!.*`)|~{3,})/.exec(line)?.[0]
        const wasInsideFence = openFence !== undefined

        if (openFence === undefined) {
            openFence = opening
        } else {
            const marker = openFence.trimStart()
            const trimmed = line.trimStart()
            const markerRun = trimmed.match(/^[`~]+/)?.[0]
            if (
                markerRun?.[0] === marker[0] &&
                markerRun.length >= marker.length &&
                trimmed.slice(markerRun.length).trim() === ""
            ) {
                openFence = undefined
            }
        }

        return { line, fenced: wasInsideFence || opening !== undefined }
    })

    return { lines, openFence }
}

// Blanks out fenced code blocks while preserving offsets and line breaks, so tag scanners
// can search the masked text and slice the original without matching examples in code.
export const maskMarkdownFences = (content: string) =>
    scanFencedLines(content)
        .lines.map(({ line, fenced }) => (fenced ? line.replace(/[^\r\n]/g, " ") : line))
        .join("")

// String.replace that skips matches starting inside fenced code.
export const replaceOutsideFences = (
    content: string,
    pattern: RegExp,
    replace: (match: string, ...groups: string[]) => string
) => {
    const masked = maskMarkdownFences(content)
    return content.replace(pattern, (match: string, ...args) =>
        masked[args.at(-2) as number] === match[0] ? replace(match, ...args) : match
    )
}

// Reduces runs of blank lines to one, except in fenced code, where they are content.
export const collapseBlankLines = (content: string) => {
    let previousBlank = false
    return scanFencedLines(content)
        .lines.filter(({ line, fenced }) => {
            const blank = !fenced && line === "\n"
            const repeated = blank && previousBlank
            previousBlank = blank
            return !repeated
        })
        .map(({ line }) => line)
        .join("")
}

// Closes a fence left open by a reply that stopped mid-code, so text added after it isn't code.
export const closeOpenFence = (content: string) => {
    const { openFence } = scanFencedLines(content)
    return openFence === undefined ? content : `${content.trimEnd()}\n${openFence}`
}

// Footnote definitions ([^1]:) are excluded: appending them would render a footnote list.
const LINK_DEFINITION_PATTERN = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S.*$/gm

// Link reference definitions ([label]: url) are document-wide in Markdown, but messages render
// as several Markdown documents around recipes and galleries. Returns the definitions outside
// code so each segment can carry them; definitions themselves render nothing.
export const collectLinkDefinitions = (content: string) =>
    [...maskMarkdownFences(content).matchAll(LINK_DEFINITION_PATTERN)].map((match) => match[0])

const ATTRIBUTE_PATTERN = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

export const parseTagAttributes = (source: string) => {
    const attributes: Record<string, string | true> = {}

    for (const match of source.matchAll(ATTRIBUTE_PATTERN)) {
        const name = match[1]?.toLocaleLowerCase()
        if (!name) continue
        attributes[name] = match[2] ?? match[3] ?? match[4] ?? true
    }

    return attributes
}
