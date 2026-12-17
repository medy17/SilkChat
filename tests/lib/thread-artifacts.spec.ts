import { describe, expect, it } from "vitest"
import { extractThreadArtifacts } from "../../src/lib/thread-artifacts"

describe("extractThreadArtifacts", () => {
    it("deduplicates one-off sandbox and computer exports against attached file parts", () => {
        const messages = [
            {
                id: "user-1",
                role: "user" as const,
                parts: [
                    {
                        type: "file" as const,
                        filename: "input.csv",
                        mediaType: "text/csv",
                        url: "/r2?key=attachments/u1/input.csv"
                    }
                ]
            },
            {
                id: "assistant-1",
                role: "assistant" as const,
                parts: [
                    {
                        type: "tool-execute_code" as const,
                        toolCallId: "code-1",
                        input: {},
                        state: "output-available" as const,
                        output: {
                            success: true,
                            artifacts: [
                                {
                                    key: "code-artifacts/u1/1700000000000-00000000-0000-0000-0000-000000000001-report.pdf",
                                    filename: "report.pdf",
                                    mediaType: "application/pdf",
                                    size: 4096,
                                    url: "https://assets.example.com/code-artifacts/u1/1700000000000-00000000-0000-0000-0000-000000000001-report.pdf"
                                }
                            ]
                        }
                    },
                    // Live stream enqueues a file part without filename for the same R2 key.
                    {
                        type: "file" as const,
                        mediaType: "application/pdf",
                        url: "/r2?key=code-artifacts/u1/1700000000000-00000000-0000-0000-0000-000000000001-report.pdf"
                    },
                    {
                        type: "tool-computer_run" as const,
                        toolCallId: "computer-1",
                        input: {},
                        state: "output-available" as const,
                        output: {
                            success: true,
                            artifacts: [
                                {
                                    key: "code-artifacts/u1/1700000000000-00000000-0000-0000-0000-000000000002-vercel.json",
                                    filename: "vercel.json",
                                    mediaType: "application/json",
                                    size: 1200
                                }
                            ]
                        }
                    },
                    {
                        type: "file" as const,
                        filename: "vercel.json",
                        mediaType: "application/json",
                        url: "/r2?key=code-artifacts/u1/1700000000000-00000000-0000-0000-0000-000000000002-vercel.json"
                    }
                ]
            }
        ]

        const artifacts = extractThreadArtifacts(messages)
        expect(artifacts).toHaveLength(2)
        expect(extractThreadArtifacts(messages, { includeAttachments: false })).toEqual([])
        expect(artifacts[0]).toMatchObject({
            kind: "file",
            title: "report.pdf",
            mediaType: "application/pdf",
            size: 4096,
            messageId: "assistant-1"
        })
        expect(artifacts[1]).toMatchObject({
            kind: "file",
            title: "vercel.json",
            mediaType: "application/json",
            size: 1200,
            messageId: "assistant-1"
        })
    })

    it("extracts generated images, charts, networks, silk-apps, and diagrams while skipping incidental code snippets", () => {
        const messages = [
            {
                id: "assistant-2",
                role: "assistant" as const,
                parts: [
                    {
                        type: "tool-prepareImageGeneration" as const,
                        toolCallId: "image-1",
                        input: {},
                        state: "output-available" as const,
                        output: {
                            kind: "prepared_image_generation",
                            title: "Panda Desk",
                            assets: [
                                {
                                    storageKey: "generated-images/u1/panda.png"
                                }
                            ]
                        }
                    },
                    {
                        type: "tool-render_chart" as const,
                        toolCallId: "chart-1",
                        input: {},
                        state: "output-available" as const,
                        output: {
                            success: true,
                            kind: "native_chart",
                            chart: {
                                title: "Revenue by Quarter",
                                type: "bar",
                                xKey: "quarter",
                                showLegend: true,
                                series: [{ key: "rev", label: "Revenue" }],
                                data: [{ quarter: "Q1", rev: 10 }]
                            }
                        }
                    },
                    {
                        type: "text" as const,
                        text: [
                            "Here is a quick snippet:",
                            "```ts",
                            "const x = 1",
                            "```",
                            "Short HTML example:",
                            "```html",
                            "<div>Hello</div>",
                            "```",
                            "Actual diagram:",
                            "```mermaid",
                            "flowchart TD",
                            "  A --> B",
                            "```",
                            "Actual interactive app:",
                            "```silk-app",
                            "export default function BudgetPlanner() {",
                            "  return <div>Budget</div>",
                            "}",
                            "```",
                            "Unclosed streaming fence:",
                            "```mermaid",
                            "graph LR"
                        ].join("\n")
                    }
                ]
            }
        ]

        const artifacts = extractThreadArtifacts(messages)
        expect(extractThreadArtifacts(messages, { includeAttachments: false })).toEqual(
            artifacts.slice(1)
        )
        expect(artifacts.map((item) => ({ kind: item.kind, title: item.title }))).toEqual([
            { kind: "file", title: "Panda Desk.png" },
            { kind: "chart", title: "Revenue by Quarter" },
            { kind: "code-artifact", title: "Flowchart" },
            { kind: "silk-app", title: "BudgetPlanner" }
        ])
    })

    it("includes standalone HTML documents and runnable React components", () => {
        const reactLines = [
            "import { useState } from 'react'",
            "export default function CounterDemo() {",
            "  const [count, setCount] = useState(0)",
            "  const step = 1",
            "  const label = 'Count'",
            "  const inc = () => setCount((c) => c + step)",
            "  const dec = () => setCount((c) => c - step)",
            "  const reset = () => setCount(0)",
            "  return (",
            "    <div>",
            "      <h1>{label}: {count}</h1>",
            "      <button onClick={inc}>+</button>",
            "      <button onClick={dec}>-</button>",
            "      <button onClick={reset}>Reset</button>",
            "    </div>",
            "  )",
            "}"
        ].join("\n")

        const messages = [
            {
                id: "assistant-3",
                role: "assistant" as const,
                parts: [
                    {
                        type: "text" as const,
                        text: [
                            "```html",
                            "<!DOCTYPE html><html><head><title>Invoice Template</title></head><body><h1>Invoice</h1></body></html>",
                            "```",
                            "```tsx",
                            reactLines,
                            "```"
                        ].join("\n")
                    }
                ]
            }
        ]

        const artifacts = extractThreadArtifacts(messages)
        expect(artifacts.map((item) => ({ kind: item.kind, title: item.title }))).toEqual([
            { kind: "code-artifact", title: "Invoice Template" },
            { kind: "code-artifact", title: "CounterDemo" }
        ])
    })
})
