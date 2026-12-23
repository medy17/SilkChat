import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refreshMathTemplate } from "../../convex/lib/sandbox/math_kit_template"
import {
    type SentRequest,
    finished,
    isCommand,
    lines,
    started,
    stubVercelApi,
    stubVercelEnv
} from "../fixtures/vercel-api"

type Template = { createdAt: number; tags: Record<string, string> }

/** Vercel with room for one template, which starts out missing. */
const stubTemplate = ({ exitCode = 0 } = {}) => {
    const vercel: { template?: Template; sent: SentRequest[] } = { sent: [] }
    vercel.sent = stubVercelApi((request) => {
        const { method, path, body } = request
        if (isCommand(request)) return lines(started, finished(exitCode))
        if (path.endsWith("/stop")) return Response.json({})
        if (method === "POST") vercel.template = { createdAt: Date.now(), tags: body.tags }
        if (method === "PATCH" && vercel.template) vercel.template.tags = body.tags
        if (method === "DELETE") vercel.template = undefined
        if (method === "GET" && !vercel.template) return new Response("", { status: 404 })
        return Response.json({
            sandbox: { name: "template", ...vercel.template },
            session: { id: "session-1", status: "stopped" }
        })
    })
    return vercel
}

beforeEach(stubVercelEnv)

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe("keeping Math Kit's template current", () => {
    it("builds a missing template once, then leaves it alone", async () => {
        const vercel = stubTemplate()

        await refreshMathTemplate()
        const built = vercel.sent.filter(isCommand).length
        await refreshMathTemplate()

        expect(built).toBeGreaterThan(0)
        expect(vercel.sent.filter(isCommand)).toHaveLength(built)
    })

    it("replaces a template that failed to build", async () => {
        const vercel = stubTemplate({ exitCode: 1 })

        await expect(refreshMathTemplate()).rejects.toThrow("failed to build")
        expect(vercel.sent.at(-1)?.path).toContain("/stop")
        await expect(refreshMathTemplate()).rejects.toThrow("failed to build")

        expect(vercel.sent.filter(({ method }) => method === "DELETE")).toHaveLength(1)
    })

    it.each([
        ["old", (template: Template) => ({ ...template, createdAt: 0 })],
        [
            "built with other libraries",
            (template: Template) => ({ ...template, tags: { contents: "sympy" } })
        ]
    ])("rebuilds a template that is %s", async (_case, change) => {
        const vercel = stubTemplate()
        await refreshMathTemplate()
        vercel.template = change(vercel.template as Template)

        await refreshMathTemplate()

        expect(vercel.sent.filter(({ method }) => method === "DELETE")).toHaveLength(1)
        expect(vercel.template.createdAt).toBeGreaterThan(0)
        expect(vercel.template.tags.contents).toContain("scipy")
    })
})
