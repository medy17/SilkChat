import { rehypeCallouts, remarkKeepListNumbers } from "@/lib/reply-markdown-plugins"
import { cn } from "@/lib/utils"
import { cjk } from "@streamdown/cjk"
import { code } from "@streamdown/code"
import { math } from "@streamdown/math"
import type React from "react"
import { createElement } from "react"
import {
    type Components,
    type ExtraProps,
    type PluginConfig,
    defaultComponents,
    defaultRehypePlugins,
    defaultRemarkPlugins
} from "streamdown"
import { Codeblock } from "./codeblock"
import { MarkdownBlockquote } from "./markdown-blockquote"
import { MarkdownTable } from "./markdown-table"
import { Checkbox } from "./ui/checkbox"

export const streamdownPlugins: PluginConfig = {
    cjk,
    code,
    math
}

export const streamdownRemarkPlugins = [
    ...Object.values(defaultRemarkPlugins),
    remarkKeepListNumbers
]

export const streamdownRehypePlugins = [...Object.values(defaultRehypePlugins), rehypeCallouts]

// Streamdown opens every link in a new tab, footnote jumps included. Footnote ids repeat across
// replies, so the jump stays inside the reply it was clicked in.
const MarkdownLink = (props: React.JSX.IntrinsicElements["a"] & ExtraProps) => {
    const { href } = props
    if (!href?.startsWith("#")) {
        return createElement(defaultComponents.a as React.ComponentType<typeof props>, props)
    }

    const { node: _node, target: _target, rel: _rel, ...anchorProps } = props
    return createElement("a", {
        ...anchorProps,
        "data-streamdown": "link",
        onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
            event.preventDefault()
            event.currentTarget
                .closest(".markdown-content")
                ?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)
                ?.scrollIntoView({ block: "center" })
        }
    })
}

const OrderedList = ({
    className,
    node,
    start,
    style,
    ...props
}: React.JSX.IntrinsicElements["ol"] & ExtraProps) => {
    let lastNumber = Number(start ?? 1) - 1
    for (const child of node?.children ?? []) {
        if (child.type !== "element" || child.tagName !== "li") continue
        lastNumber = Number(child.properties.value ?? lastNumber + 1)
    }

    return createElement("ol", {
        className: cn("list-decimal whitespace-normal", className),
        "data-streamdown": "ordered-list",
        start,
        // Widens the gutter in globals.css so long numbers aren't cut off.
        style: { ...style, "--list-digits": String(lastNumber).length } as React.CSSProperties,
        ...props
    })
}

// Markdown only produces an input for a task list item.
const TaskCheckbox = ({ checked }: React.JSX.IntrinsicElements["input"] & ExtraProps) =>
    createElement(Checkbox, {
        checked: Boolean(checked),
        disabled: true,
        className:
            "border-muted-foreground/50 disabled:cursor-default disabled:opacity-100 dark:bg-transparent"
    })

const TableHead = ({
    className,
    node: _node,
    ...props
}: React.JSX.IntrinsicElements["thead"] & ExtraProps) =>
    createElement("thead", { className: cn("bg-secondary/50", className), ...props })

const TableBody = ({
    className,
    node: _node,
    ...props
}: React.JSX.IntrinsicElements["tbody"] & ExtraProps) =>
    createElement("tbody", {
        className: cn("divide-y divide-border bg-background", className),
        ...props
    })

const TableRow = ({
    className,
    node: _node,
    ...props
}: React.JSX.IntrinsicElements["tr"] & ExtraProps) =>
    createElement("tr", { className: cn("border-border align-top", className), ...props })

const TableHeadCell = ({
    className,
    children,
    node: _node,
    ...props
}: React.JSX.IntrinsicElements["th"] & ExtraProps) =>
    createElement(
        "th",
        {
            className: cn(
                "min-w-40 px-4 py-3 text-left align-top font-semibold text-sm",
                className
            ),
            ...props
        },
        createElement("span", { className: "block max-w-96" }, children)
    )

const TableCell = ({
    className,
    children,
    node: _node,
    ...props
}: React.JSX.IntrinsicElements["td"] & ExtraProps) =>
    createElement(
        "td",
        {
            className: cn("min-w-40 px-4 py-3 align-top text-sm", className),
            ...props
        },
        createElement("span", { className: "block max-w-96" }, children)
    )

export const streamdownComponents: Components = {
    a: MarkdownLink,
    blockquote: MarkdownBlockquote,
    code: Codeblock as Components["code"],
    inlineCode: Codeblock as Components["inlineCode"],
    input: TaskCheckbox,
    ol: OrderedList,
    table: MarkdownTable,
    thead: TableHead,
    tbody: TableBody,
    tr: TableRow,
    th: TableHeadCell,
    td: TableCell
}
