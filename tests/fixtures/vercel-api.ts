import { vi } from "vitest"

export type SentRequest = {
    method: string
    path: string
    url: URL
    body: any
    signal?: AbortSignal
}
export type Reply = (request: SentRequest) => Response | undefined | Promise<Response | undefined>

/** Stands in for Vercel's API. The first reply that answers a request wins. */
export const stubVercelApi = (...replies: Reply[]) => {
    const sent: SentRequest[] = []
    vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
        const request: SentRequest = {
            method: init.method ?? "GET",
            path: input.pathname,
            url: input,
            body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
            signal: init.signal ?? undefined
        }
        sent.push(request)
        for (const reply of replies) {
            const response = await reply(request)
            if (response) return response
        }
        throw new Error(`Unexpected ${request.method} ${request.path}`)
    })
    return sent
}

export const stubVercelEnv = () => {
    vi.stubEnv("VERCEL_TEAM_ID", "team")
    vi.stubEnv("VERCEL_PROJECT_ID", "project")
    vi.stubEnv("VERCEL_TOKEN", "token")
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-otter-1.convex.cloud")
}

/** A command's response stream. */
export const lines = (...records: unknown[]) =>
    new Response(records.map((record) => `${JSON.stringify(record)}\n`).join(""))
export const started = { command: { id: "cmd-1", exitCode: null } }
export const finished = (exitCode = 0) => ({
    command: { id: "cmd-1", exitCode, durationMs: 10 }
})
export const print = (data: string, stream = "stdout") => ({ stream, data })

export const isCommand = ({ method, path }: SentRequest) =>
    method === "POST" && path.endsWith("/cmd")
