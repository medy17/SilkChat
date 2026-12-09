import { cn } from "@/lib/utils"
import { code } from "@streamdown/code"
import { math } from "@streamdown/math"
import type React from "react"
import { createElement } from "react"
import type { Components, ExtraProps, PluginConfig } from "streamdown"
import { Codeblock } from "./codeblock"
import { MarkdownTable } from "./markdown-table"
import { Checkbox } from "./ui/checkbox"

export const streamdownPlugins: PluginConfig = {
    code,
    math
}

const OrderedList = ({
    className,
    node,
    start,
    style,
    ...props
}: React.JSX.IntrinsicElements["ol"] & ExtraProps) => {
    const itemCount =
        node?.children.filter((child) => child.type === "element" && child.tagName === "li")
            .length ?? 0
    const lastNumber = Number(start ?? 1) + Math.max(itemCount - 1, 0)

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
