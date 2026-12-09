// Adapted from T3 Code (MIT): https://github.com/pingdotgg/t3code
import type { Element, Root as HastRoot } from "hast"
import type { List, Root as MdastRoot } from "mdast"
import type { VFile } from "vfile"

const WRITTEN_NUMBER_PATTERN = /[ \t]*(\d{1,9})[.)]/y

const keepListNumbers = (list: List, source: string) => {
    let expected = list.start ?? 1
    for (const item of list.children) {
        WRITTEN_NUMBER_PATTERN.lastIndex = item.position?.start.offset ?? source.length
        const written = Number(WRITTEN_NUMBER_PATTERN.exec(source)?.[1] ?? expected)
        if (written > expected) {
            item.data = { ...item.data, hProperties: { value: String(written) } }
            expected = written
        }
        expected += 1
    }
}

// Markdown numbers a list from its first item only, so answers to questions 3 and 5 would show as
// 3 and 4. A number that skips ahead is kept. One that doesn't is counted as usual, because lists
// are often written "1. 1. 1.".
export const remarkKeepListNumbers = () => (tree: MdastRoot, file: VFile) => {
    const source = String(file)
    const visit = (node: MdastRoot | MdastRoot["children"][number]) => {
        if (node.type === "list" && node.ordered) keepListNumbers(node, source)
        if ("children" in node) for (const child of node.children) visit(child)
    }
    visit(tree)
}

export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const
export type CalloutType = (typeof CALLOUT_TYPES)[number]

const CALLOUT_MARKER_PATTERN = new RegExp(`^\\s*\\[!(${CALLOUT_TYPES.join("|")})\\]\\s*`, "i")

const readCallout = (blockquote: Element) => {
    const paragraph = blockquote.children.find((child) => child.type === "element")
    const text = paragraph?.tagName === "p" ? paragraph.children[0] : undefined
    if (!paragraph || text?.type !== "text") return

    const match = CALLOUT_MARKER_PATTERN.exec(text.value)
    if (!match) return

    text.value = text.value.slice(match[0].length)
    if (paragraph.children.length === 1 && !text.value) {
        blockquote.children = blockquote.children.filter((child) => child !== paragraph)
    }
    blockquote.properties.dataCallout = match[1].toLowerCase()
}

// Marks GitHub's callouts, quotes that start with [!NOTE] and the like. Runs after sanitizing,
// which would drop the attribute.
export const rehypeCallouts = () => (tree: HastRoot) => {
    const visit = (node: HastRoot | Element) => {
        for (const child of node.children) if (child.type === "element") visit(child)
        if (node.type === "element" && node.tagName === "blockquote") readCallout(node)
    }
    visit(tree)
}
