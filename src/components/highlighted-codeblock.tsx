import { code } from "@streamdown/code"
import { memo } from "react"
import { type Components, Streamdown } from "streamdown"
import { BareCodeblock, Codeblock } from "./codeblock"

const highlightedCodeComponents: Components = {
    code: Codeblock as Components["code"],
    inlineCode: Codeblock as Components["inlineCode"]
}

const bareCodeComponents: Components = {
    code: BareCodeblock as Components["code"],
    inlineCode: BareCodeblock as Components["inlineCode"]
}

const WrappedBareCodeblock = (props: Parameters<typeof BareCodeblock>[0]) => (
    <BareCodeblock {...props} wrap />
)

const wrappedBareCodeComponents: Components = {
    code: WrappedBareCodeblock as Components["code"],
    inlineCode: WrappedBareCodeblock as Components["inlineCode"]
}

export const createCodeFence = (source: string, language: string) => {
    const longestBacktickRun = Math.max(
        2,
        ...(source.match(/`+/g)?.map((sequence) => sequence.length) ?? [])
    )
    const fence = "`".repeat(longestBacktickRun + 1)
    const safeLanguage = language.replace(/[^a-zA-Z0-9_+-]/g, "") || "plaintext"

    return `${fence}${safeLanguage}\n${source}${source.endsWith("\n") ? "" : "\n"}${fence}`
}

export const HighlightedCodeblock = memo(
    ({
        source,
        language,
        bare = false,
        wrap = false
    }: {
        source: string
        language: string
        /** Drops the chat code block card, header and collapse for surfaces with their own chrome. */
        bare?: boolean
        /** Wraps long lines; only applies with `bare`. */
        wrap?: boolean
    }) => (
        <Streamdown
            className="not-prose"
            components={
                bare
                    ? wrap
                        ? wrappedBareCodeComponents
                        : bareCodeComponents
                    : highlightedCodeComponents
            }
            controls={false}
            mode="static"
            plugins={{ code }}
        >
            {createCodeFence(source, language)}
        </Streamdown>
    )
)

HighlightedCodeblock.displayName = "HighlightedCodeblock"
