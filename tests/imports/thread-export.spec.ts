import { describe, expect, it } from "vitest"

import {
    buildThreadExportFileName,
    buildThreadsExportArchiveName,
    buildZipArchive,
    serializeThreadToMarkdown
} from "@/lib/thread-export"
import { parseThreadImportContent } from "@/lib/thread-import-core"
import { parseThreadImportContents as parseBackendThreadImportContents } from "../../convex/lib/thread_import_core"

describe("thread-export", () => {
    it("exports selected web images with durable URLs and attribution", () => {
        const exported = serializeThreadToMarkdown({
            thread: { _id: "visual-thread", title: "Leopards", createdAt: 1, updatedAt: 1 },
            messages: [
                {
                    messageId: "a",
                    role: "assistant",
                    createdAt: 1,
                    updatedAt: 1,
                    parts: [{ type: "text", text: '<visual reference="img_run_2"></visual>' }],
                    metadata: {
                        visualSelections: [
                            {
                                key: "selected",
                                cue: "",
                                visuals: [
                                    {
                                        id: "img_run_2",
                                        title: "Snow leopard",
                                        source: "example.org",
                                        sourceUrl: "https://example.org/leopard",
                                        originalUrl: "https://example.org/original.jpg",
                                        storageKey: "image-search/owner/run/2.webp",
                                        thumbnailUrl:
                                            "https://assets.test/image-search/owner/run/2.webp"
                                    }
                                ]
                            }
                        ]
                    }
                }
            ],
            publicAssetBaseUrl: "https://r2.example.com"
        })
        expect(exported.markdown).toContain(
            "![Snow leopard](<https://assets.test/image-search/owner/run/2.webp>) — [example.org](<https://example.org/leopard>)"
        )
    })

    it("preserves supporting-character portraits through export and import", () => {
        const roleplayPortraits = [
            { characterId: "kael", storageKey: "roleplay-portraits/user-1/kael.webp" }
        ]
        const exported = serializeThreadToMarkdown({
            thread: {
                _id: "portrait-thread",
                title: "Kael",
                createdAt: 1,
                updatedAt: 1,
                roleplayPortraits
            },
            messages: [
                {
                    messageId: "a",
                    role: "assistant",
                    createdAt: 1,
                    updatedAt: 1,
                    parts: [
                        {
                            type: "text",
                            text: '<roleplay><character id="kael" name="Kael"><dialogue>Hello.</dialogue></character></roleplay>'
                        }
                    ]
                }
            ],
            publicAssetBaseUrl: "https://r2.example.com"
        })
        expect(
            parseBackendThreadImportContents({
                content: exported.markdown,
                fileName: exported.fileName
            })[0]?.roleplayPortraits
        ).toEqual(roleplayPortraits)
    })
    it("serializes messages in chronological order and resolves internal attachments", () => {
        const exported = serializeThreadToMarkdown({
            thread: {
                _id: "thread-123",
                title: "Résumé Review",
                createdAt: Date.UTC(2026, 2, 28, 10, 0, 0),
                updatedAt: Date.UTC(2026, 2, 28, 12, 0, 0)
            },
            messages: [
                {
                    messageId: "b",
                    role: "assistant",
                    createdAt: 20,
                    updatedAt: 20,
                    metadata: {
                        modelName: "gpt-5.4"
                    },
                    parts: [
                        { type: "text", text: "Here is the answer." },
                        { type: "image", image: "generated/key-1", mimeType: "image/png" }
                    ]
                },
                {
                    messageId: "a",
                    role: "user",
                    createdAt: 10,
                    updatedAt: 10,
                    parts: [
                        { type: "text", text: "Please review this." },
                        {
                            type: "file",
                            data: "/r2?key=attachment-key",
                            filename: "review.md",
                            mimeType: "text/plain"
                        }
                    ]
                },
                {
                    messageId: "c",
                    role: "assistant",
                    createdAt: 30,
                    updatedAt: 30,
                    parts: [{ type: "reasoning" }]
                }
            ],
            publicAssetBaseUrl: "https://r2.example.com/",
            exportedAt: Date.UTC(2026, 2, 31, 0, 0, 0)
        })

        expect(exported.fileName).toBe("2026-03-31--resume-review--thread-123.md")
        expect(exported.markdown).toContain("# Résumé Review")
        expect(exported.markdown).toContain("### User")
        expect(exported.markdown).toContain("[review.md](https://r2.example.com/attachment-key)")
        expect(exported.markdown).toContain("### Assistant (gpt-5.4)")
        expect(exported.markdown).toContain("![key-1](https://r2.example.com/generated/key-1)")
        expect(exported.markdown.indexOf("### User")).toBeLessThan(
            exported.markdown.indexOf("### Assistant (gpt-5.4)")
        )
        expect(exported.markdown).not.toContain("reasoning")
    })

    it("links SilkScreen references and generated assets via the public R2 base url", () => {
        const exported = serializeThreadToMarkdown({
            thread: {
                _id: "thread-img",
                title: "Image Chat",
                createdAt: 1,
                updatedAt: 1
            },
            messages: [
                {
                    messageId: "a",
                    role: "assistant",
                    createdAt: 10,
                    updatedAt: 10,
                    parts: [
                        {
                            type: "tool-invocation",
                            toolInvocation: {
                                toolName: "prepareImageGeneration",
                                result: {
                                    kind: "prepared_image_generation",
                                    status: "completed",
                                    title: "Donkey Eating Sand",
                                    prompt: "A silly donkey eating sand.",
                                    referenceSources: [{ key: "attachments/u1/ref.png" }],
                                    assets: [{ storageKey: "generations/u1/123-abc-fal.png" }]
                                }
                            }
                        }
                    ]
                }
            ],
            publicAssetBaseUrl: "https://r2-dev.silkchat-staging.xyz/"
        })

        // Both the generated asset and the input reference use the direct public
        // short-alias URL, not the auth-less Convex proxy.
        expect(exported.markdown).toContain(
            "https://r2-dev.silkchat-staging.xyz/generations/u1/123-abc-fal.png"
        )
        expect(exported.markdown).toContain(
            "https://r2-dev.silkchat-staging.xyz/attachments/u1/ref.png"
        )
        expect(exported.markdown).not.toContain("/r2?key=")
        expect(exported.markdown).toContain("#### Donkey Eating Sand")
    })

    it("preserves Persona metadata across an export and re-import", () => {
        const personaSnapshot = {
            source: "user" as const,
            sourceId: "persona-123",
            name: "Ada",
            shortName: "Ada",
            description: "A precise programming guide",
            instructions: "Explain programs with small, correct examples.",
            defaultModelId: "openai:gpt-5.4",
            conversationStarters: ["Review this function", "Explain this algorithm"],
            avatarKind: "r2" as const,
            avatarValue: "persona-avatars/user/ada.png",
            avatarMimeType: "image/png",
            knowledgeDocs: [{ fileName: "style.md", tokenCount: 42 }],
            compiledPrompt: "## Active Persona\nName: Ada\n\n### Instructions\nBe precise.",
            promptTokenEstimate: 18
        }
        const exported = serializeThreadToMarkdown({
            thread: {
                _id: "thread-persona",
                title: "Persona Chat",
                createdAt: Date.UTC(2026, 2, 28, 10, 0, 0),
                updatedAt: Date.UTC(2026, 2, 28, 10, 5, 0),
                personaSnapshot
            },
            messages: [
                {
                    messageId: "message-1",
                    role: "user",
                    createdAt: 1,
                    updatedAt: 1,
                    parts: [{ type: "text", text: "Hello Ada" }]
                }
            ],
            publicAssetBaseUrl: "https://r2-dev.silkchat.example"
        })

        const imported = parseThreadImportContent({
            content: exported.markdown,
            fileName: exported.fileName,
            mimeType: "text/markdown"
        })

        expect(imported.personaSnapshot).toEqual({
            ...personaSnapshot,
            avatarValue: "https://r2-dev.silkchat.example/persona-avatars/user/ada.png"
        })
        expect(
            parseBackendThreadImportContents({
                content: exported.markdown,
                fileName: exported.fileName,
                mimeType: "text/markdown"
            })[0]?.personaSnapshot
        ).toEqual({
            ...personaSnapshot,
            avatarValue: "https://r2-dev.silkchat.example/persona-avatars/user/ada.png"
        })
    })

    const roundTrip = (text: string, files: { data: string; filename: string }[] = []) => {
        const message = { updatedAt: 1, metadata: { modelName: "Sample (beta (free))" } }
        const exported = serializeThreadToMarkdown({
            thread: { _id: "round-trip", title: "Round trip", createdAt: 1, updatedAt: 1 },
            messages: [
                {
                    ...message,
                    messageId: "a",
                    role: "assistant",
                    createdAt: 1,
                    parts: [
                        { type: "text", text },
                        ...files.map((file) => ({ type: "file" as const, ...file }))
                    ]
                },
                {
                    ...message,
                    messageId: "b",
                    role: "user",
                    createdAt: 2,
                    parts: [{ type: "text", text: "Thanks" }]
                }
            ],
            publicAssetBaseUrl: "https://r2.example.com"
        })
        const imported = parseThreadImportContent({
            content: exported.markdown,
            fileName: exported.fileName
        })
        expect(imported.messages.map((entry) => entry.role)).toEqual(["assistant", "user"])
        expect(imported.messages[0].metadata).toEqual({ modelName: "Sample (beta (free))" })
        return imported.messages[0]
    }

    it.each([
        [
            "links",
            "See [the docs](https://example.com/docs).\n\n[report.pdf](https://example.com/report.pdf)"
        ],
        ["images", "Before\n\n![Chart](https://example.com/chart.png)\n\nAfter"],
        ["dividers", "One\n\n---\n\nTwo"],
        ["collapsible sections", "<details><summary>More</summary>\n\nHidden\n\n</details>"],
        ["blank lines in code", "```python\na = 1\n\n\n\nb = 2\n```"],
        ["message headings in code", "```md\n### User\n\nHi\n```\n\nAfter"]
    ])("keeps %s in the text across an export and re-import", (_name, text) => {
        expect(roundTrip(text)).toMatchObject({ text, attachments: [] })
    })

    it("keeps a reply with headings named after roles in one message", () => {
        expect(roundTrip("### System\n\nSets rules.\n\n### User\n\nAsks.").text).toBe(
            "### System ###\n\nSets rules.\n\n### User ###\n\nAsks."
        )
    })

    it("restores attachments of any type, even after a reply that stopped mid-code", () => {
        expect(
            roundTrip("```js\nconst a = 1", [
                { data: "attachments/u/notes (1).zip", filename: "notes (1).zip" }
            ])
        ).toMatchObject({
            text: "```js\nconst a = 1\n```",
            attachments: [
                {
                    type: "file",
                    filename: "notes (1).zip",
                    url: "https://r2.example.com/attachments/u/notes%20%281%29.zip"
                }
            ]
        })
    })

    it("exports reasoning in its own section and leaves it out of re-imported text", () => {
        const exported = serializeThreadToMarkdown({
            thread: { _id: "reasoning", title: "Reasoning", createdAt: 1, updatedAt: 1 },
            messages: [
                {
                    messageId: "a",
                    role: "assistant",
                    createdAt: 1,
                    updatedAt: 1,
                    parts: [
                        { type: "reasoning", reasoning: "Compare </details>\n\n### User" },
                        { type: "text", text: "<details>Kept</details>" },
                        { type: "reasoning", reasoning: "Then check." }
                    ]
                }
            ],
            publicAssetBaseUrl: "https://r2.example.com"
        })

        expect(exported.markdown).toContain(
            "<details>\n<summary>Reasoning</summary>\n\nCompare &lt;/details&gt;\n\n### User ###\n\nThen check.\n\n</details>\n\n<details>Kept</details>"
        )
        expect(
            parseThreadImportContent({ content: exported.markdown, fileName: exported.fileName })
                .messages
        ).toEqual([{ role: "assistant", text: "<details>Kept</details>", attachments: [] }])
    })

    it("throws when a thread has no exportable content", () => {
        expect(() =>
            serializeThreadToMarkdown({
                thread: {
                    _id: "thread-empty",
                    title: "Empty",
                    createdAt: 1,
                    updatedAt: 1
                },
                messages: [
                    {
                        messageId: "only",
                        role: "assistant",
                        createdAt: 1,
                        updatedAt: 1,
                        parts: [{ type: "error" }]
                    }
                ],
                publicAssetBaseUrl: "https://r2.example.com"
            })
        ).toThrow("Thread has no exportable content")
    })

    it("builds deterministic export names and a valid zip archive header", async () => {
        expect(
            buildThreadExportFileName({
                thread: {
                    _id: "thread-9",
                    title: "Crème Brûlée / Notes",
                    createdAt: 0,
                    updatedAt: 0
                },
                exportedAt: Date.UTC(2026, 2, 31, 0, 0, 0)
            })
        ).toBe("2026-03-31--creme-brulee-notes--thread-9.md")

        expect(
            buildThreadsExportArchiveName({
                exportedAt: Date.UTC(2026, 2, 31, 0, 0, 0),
                threadCount: 2
            })
        ).toBe("2026-03-31--intern3-export--2-threads.zip")

        const archive = buildZipArchive([
            {
                name: "a.md",
                content: "# A"
            },
            {
                name: "b.md",
                content: "# B"
            }
        ])
        const bytes = new Uint8Array(await archive.arrayBuffer())

        expect(archive.type).toBe("application/zip")
        expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    })

    it("rejects attempts to build an empty archive", () => {
        expect(() => buildZipArchive([])).toThrow("No files to export")
    })
})
