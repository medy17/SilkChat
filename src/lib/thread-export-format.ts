// What the Markdown export writes and the importer relies on to read it back.

export const THREAD_EXPORT_FORMAT = "intern3-chat-markdown-v2"

// Everything after this line in a message is its attachments, so links and images before it
// stay in the text. Markdown viewers don't show it.
export const ATTACHMENTS_MARKER = "<!-- attachments -->"

// Starts a message. T3 Chat's exports use the same headings. A model name may contain brackets.
export const MESSAGE_HEADING_PATTERN =
    /^###[ \t]+(User|Assistant(?:[ \t]*\((.+)\))?|System)[ \t]*$/gm
