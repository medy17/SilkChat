import { createOpenRouter } from "@openrouter/ai-sdk-provider"
import { isStepCount, streamText, tool } from "ai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { withHostedFailover } from "../../convex/chat_http/hosted_failover"

const failure = (status: number) => () =>
    new Response(JSON.stringify({ error: { code: status, message: "refused" } }), {
        status,
        headers: { "Content-Type": "application/json", "retry-after-ms": "1" }
    })

const reply = (delta: Record<string, unknown>, finishReason: string) => () =>
    new Response(
        `data: ${JSON.stringify({
            id: "gen",
            model: "m",
            choices: [{ index: 0, delta: { role: "assistant", ...delta } }]
        })}\n\ndata: ${JSON.stringify({
            id: "gen",
            model: "m",
            choices: [{ index: 0, delta: {}, finish_reason: finishReason }]
        })}\n\ndata: [DONE]\n\n`,
        { headers: { "Content-Type": "text/event-stream" } }
    )

/** OpenRouter accepts with a 200, then refuses in the first event. */
const lateFailure = (code: number) => () =>
    new Response(
        `: OPENROUTER PROCESSING\n\ndata: ${JSON.stringify({
            id: "gen",
            model: "m",
            error: { code, message: "refused" },
            choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }]
        })}\n\n`,
        { headers: { "Content-Type": "text/event-stream" } }
    )

const text = reply({ content: "hello" }, "stop")
const toolCall = reply(
    {
        tool_calls: [
            { index: 0, id: "call", type: "function", function: { name: "ping", arguments: "{}" } }
        ]
    },
    "tool_calls"
)

/** Runs a turn against scripted OpenRouter responses and reports which key made each request. */
const runTurn = async (
    script: { hosted: Array<() => Response>; user?: Array<() => Response> },
    hasUserKey = true
) => {
    const keys: string[] = []
    const createModel = (key: "hosted" | "user") =>
        createOpenRouter({
            apiKey: key,
            fetch: (async () => {
                keys.push(key)
                const next = script[key]?.shift()
                if (!next) throw new Error(`Unexpected ${key} request`)
                return next()
            }) as unknown as typeof fetch
        }).chat("vendor/model")
    const switchToUserKey = vi.fn(async () => (hasUserKey ? createModel("user") : null))
    const errors: unknown[] = []

    const result = streamText({
        model: withHostedFailover(createModel("hosted"), switchToUserKey),
        stopWhen: isStepCount(3),
        prompt: "hi",
        tools: { ping: tool({ inputSchema: z.object({}), execute: async () => "pong" }) },
        onError: ({ error }) => {
            errors.push(error)
        }
    })
    let output = ""
    for await (const chunk of result.textStream) output += chunk
    return { keys, output, failed: errors.length > 0, switches: switchToUserKey.mock.calls.length }
}

describe("withHostedFailover", () => {
    beforeEach(() => {
        vi.spyOn(console, "warn").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it.each([402, 429])("moves to the user's key on the first hosted %i", async (status) => {
        expect(await runTurn({ hosted: [failure(status)], user: [text] })).toEqual({
            keys: ["hosted", "user"],
            output: "hello",
            failed: false,
            switches: 1
        })
    })

    it("switches when a 200 stream opens with a rate limit", async () => {
        expect(await runTurn({ hosted: [lateFailure(429)], user: [text] })).toEqual({
            keys: ["hosted", "user"],
            output: "hello",
            failed: false,
            switches: 1
        })
        expect(await runTurn({ hosted: [lateFailure(502)] })).toMatchObject({
            keys: ["hosted"],
            failed: true,
            switches: 0
        })
    })

    it.each([400, 403])("never spends the user's key on a %i", async (status) => {
        expect(await runTurn({ hosted: [failure(status)] })).toMatchObject({
            keys: ["hosted"],
            failed: true,
            switches: 0
        })
    })

    it("stays on hosted once the reply has started", async () => {
        expect(await runTurn({ hosted: [toolCall, failure(402)] })).toMatchObject({
            keys: ["hosted", "hosted"],
            failed: true,
            switches: 0
        })
    })

    it("keeps later steps on the user's key after switching", async () => {
        expect(await runTurn({ hosted: [failure(402)], user: [toolCall, text] })).toMatchObject({
            keys: ["hosted", "user", "user"],
            output: "hello",
            switches: 1
        })
    })

    it("reports the hosted failure when there is no user key", async () => {
        expect(await runTurn({ hosted: [failure(402)] }, false)).toMatchObject({
            keys: ["hosted"],
            failed: true
        })
    })
})
