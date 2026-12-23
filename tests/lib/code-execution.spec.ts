import { afterEach, describe, expect, it } from "vitest"
import { z } from "zod"
import { codeExecutionInputSchema } from "../../convex/lib/tools/code_execution"
import {
    buildCodeExecutionArtifactPublicUrl,
    detectCodeExecutionArtifactMediaType,
    getCodeExecutionArtifactsFromToolOutput,
    sanitizeCodeExecutionArtifactFilename
} from "../../convex/lib/sandbox/artifacts"
import { createOutputCollector, getVercelSandboxCredentials } from "../../convex/lib/sandbox/api"

afterEach(() => {
    Reflect.deleteProperty(process.env, "VERCEL_TEAM_ID")
    Reflect.deleteProperty(process.env, "VERCEL_PROJECT_ID")
    Reflect.deleteProperty(process.env, "VERCEL_TOKEN")
})

describe("code execution helpers", () => {
    it("keeps package validation out of the provider-facing JSON Schema", () => {
        const dependencies = z.toJSONSchema(codeExecutionInputSchema).properties?.dependencies as {
            items?: Record<string, unknown>
        }

        expect(dependencies.items).toEqual({
            type: "string",
            minLength: 1,
            maxLength: 150
        })
        expect(() =>
            codeExecutionInputSchema.parse({
                purpose: "Checking package validation",
                language: "javascript",
                code: "console.log('ok')",
                dependencies: ["@scope/package@^1.2.3", "malicious package"]
            })
        ).toThrow("Invalid package specifier")
    })

    it("requires the complete server-side credential set", () => {
        process.env.VERCEL_TEAM_ID = "team-1"
        process.env.VERCEL_PROJECT_ID = "project-1"

        expect(getVercelSandboxCredentials()).toBeNull()

        process.env.VERCEL_TOKEN = "token-1"
        expect(getVercelSandboxCredentials()).toEqual({
            teamId: "team-1",
            projectId: "project-1",
            token: "token-1"
        })
    })

    it("returns output that fits exactly as it was written", () => {
        const output = createOutputCollector(10)
        for (const text of ["one", "", "two", "four"]) output.append(text)

        expect(output.finish()).toEqual({ value: "onetwofour", truncated: false })
    })

    it("keeps the end of long output, where failures usually are", () => {
        const output = createOutputCollector(100)
        output.append("start")
        for (let line = 0; line < 100; line += 1) output.append("x".repeat(10))
        output.append("FAILED: 3 tests")
        const { value, truncated } = output.finish()

        expect(truncated).toBe(true)
        expect(value.startsWith("start")).toBe(true)
        expect(value.endsWith("FAILED: 3 tests")).toBe(true)
        expect(value).toContain("[920 characters truncated]")
    })

    it("accepts supported artifact signatures and rejects disguised active content", () => {
        expect(
            detectCodeExecutionArtifactMediaType(
                "report.pdf",
                new TextEncoder().encode("%PDF-1.7\nreport")
            )
        ).toBe("application/pdf")
        expect(
            detectCodeExecutionArtifactMediaType(
                "table.csv",
                new TextEncoder().encode("date,value\n2026-07-18,42\n")
            )
        ).toBe("text/csv")
        expect(
            detectCodeExecutionArtifactMediaType(
                "fake.pdf",
                new TextEncoder().encode("<html><script>alert(1)</script></html>")
            )
        ).toBeNull()
        expect(
            detectCodeExecutionArtifactMediaType(
                "report.html",
                new TextEncoder().encode("<h1>Report</h1>")
            )
        ).toBeNull()
    })

    it("accepts text whose characters span the pieces it's checked in", () => {
        const text = new TextEncoder().encode(`a${"漢".repeat(200_000)}`)

        expect(detectCodeExecutionArtifactMediaType("notes.txt", text)).toBe("text/plain")
        expect(detectCodeExecutionArtifactMediaType("notes.txt", text.slice(0, -1))).toBeNull()
    })

    it("sanitizes artifact display names and only accepts owned durable tool output", () => {
        expect(sanitizeCodeExecutionArtifactFilename("../../charts/summary.pdf\u0000")).toBe(
            "summary.pdf"
        )

        expect(
            getCodeExecutionArtifactsFromToolOutput(
                {
                    artifacts: [
                        {
                            key: "code-artifacts/user-1/one-report.pdf",
                            filename: "report.pdf",
                            mediaType: "application/pdf",
                            size: 1234
                        },
                        {
                            key: "code-artifacts/another-user/stolen.pdf",
                            filename: "stolen.pdf",
                            mediaType: "application/pdf",
                            size: 1234
                        }
                    ]
                },
                "user-1"
            )
        ).toEqual([
            {
                key: "code-artifacts/user-1/one-report.pdf",
                filename: "report.pdf",
                mediaType: "application/pdf",
                size: 1234
            }
        ])
    })

    it("builds a direct public artifact URL without exposing a sandbox-local path", () => {
        expect(
            buildCodeExecutionArtifactPublicUrl(
                "code-artifacts/user-1/report with spaces.pdf",
                "https://assets.example.com/bucket/"
            )
        ).toBe("https://assets.example.com/bucket/code-artifacts/user-1/report%20with%20spaces.pdf")
        expect(
            buildCodeExecutionArtifactPublicUrl(
                "code-artifacts/user-1/report.pdf",
                "javascript:alert(1)"
            )
        ).toBeUndefined()
    })
})
