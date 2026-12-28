import { z } from "zod"

// The user's ComfyUI, behind SilkChat Bridge. Everything that comes back from it is
// checked, since anyone can put a server of their own at the address they save.

export type ComfyConnection = { endpoint: string; key: string }

// The version of the proxy's requests and answers.
const PROXY_VERSION = 1
const REQUEST_TIMEOUT_MS = 30_000
// Starting a job includes downloading its reference images.
const SUBMIT_TIMEOUT_MS = 90_000
const MAX_ANSWER_BYTES = 4 * 1024 * 1024

const id = z.string().min(1).max(500)
const label = z.string().max(200)
const controlBase = {
    id,
    label,
    // Only shown while this switch is on.
    dependsOn: id.optional()
}

const ControlSchema = z.discriminatedUnion("type", [
    z.object({
        ...controlBase,
        type: z.literal("number"),
        default: z.number(),
        min: z.number(),
        max: z.number(),
        step: z.number().positive(),
        // The useful part of a range that ComfyUI leaves far wider. Typing still reaches the rest.
        slider: z.tuple([z.number(), z.number()])
    }),
    z.object({
        ...controlBase,
        type: z.literal("choice"),
        default: z.string(),
        options: z.array(z.string()).max(5000)
    }),
    z.object({ ...controlBase, type: z.literal("switch"), default: z.boolean() }),
    z.object({ ...controlBase, type: z.literal("text"), default: z.string() })
])

const SectionSchema = z.object({
    id,
    title: label,
    controls: z.array(ControlSchema).max(100),
    // The controls whose values the section's row spells out.
    summary: z.array(id)
})

const WorkflowSummarySchema = z.object({
    // The workflow's file name on the ComfyUI server.
    id,
    maxReferenceImages: z.number().int().nonnegative(),
    // Why it can't be used, if it can't.
    problem: z.string().max(500).optional()
})

const WorkflowSchema = WorkflowSummarySchema.extend({
    // Controls on the model's first page. The rest sit one level down, in sections.
    controls: z.array(ControlSchema).max(100),
    sections: z.array(SectionSchema).max(20)
})

export type ComfyControl = z.infer<typeof ControlSchema>
export type ComfyNumberControl = Extract<ComfyControl, { type: "number" }>
export type ComfyChoiceControl = Extract<ComfyControl, { type: "choice" }>
export type ComfyValue = ComfyControl["default"]
export type ComfySection = z.infer<typeof SectionSchema>
export type ComfyWorkflowSummary = z.infer<typeof WorkflowSummarySchema>
export type ComfyWorkflow = z.infer<typeof WorkflowSchema>

/** Something the person can act on, in words to show them. */
export class ComfyError extends Error {}

const comfyFetch = async (
    { endpoint, key }: ComfyConnection,
    route: string,
    init?: { body: unknown }
): Promise<unknown> => {
    let status: number
    let text: string
    try {
        const response = await fetch(new URL(route, endpoint), {
            method: init ? "POST" : "GET",
            redirect: "manual",
            headers: {
                Authorization: `Bearer ${key}`,
                ...(init && { "Content-Type": "application/json" })
            },
            body: init && JSON.stringify(init.body),
            signal: AbortSignal.timeout(init ? SUBMIT_TIMEOUT_MS : REQUEST_TIMEOUT_MS)
        })
        status = response.status
        text = await response.text()
    } catch {
        throw new ComfyError("Couldn't reach your ComfyUI server")
    }
    if (status === 401 || status === 403) throw new ComfyError("ComfyUI rejected the key")

    let body: unknown
    try {
        body = text.length <= MAX_ANSWER_BYTES ? JSON.parse(text) : undefined
    } catch {
        body = undefined
    }
    if (status === 200 && body !== undefined) return body
    // The proxy explains what's wrong. A tunnel with nothing behind it answers with a web page.
    const reason = z.object({ error: z.string() }).safeParse(body)
    if (status === 404 || !reason.success) {
        throw new ComfyError("Your ComfyUI server isn't answering")
    }
    throw new ComfyError(reason.data.error.slice(0, 500))
}

const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value)
    if (!result.success)
        throw new ComfyError(
            "SilkChat Bridge needs an update. Download the latest version from the ComfyUI Guide"
        )
    return result.data
}

/** Checks the address and key before they're saved. */
export const checkComfyConnection = async (connection: ComfyConnection, siteUrl: string) => {
    const status = parse(
        z.object({ version: z.number(), webhookOrigin: z.string() }),
        await comfyFetch(connection, "/status")
    )
    if (status.version !== PROXY_VERSION) {
        throw new ComfyError(
            "SilkChat Bridge needs an update. Download the latest version from the ComfyUI Guide"
        )
    }
    if (status.webhookOrigin !== new URL(siteUrl).origin) {
        throw new ComfyError("The Return Address in SilkChat Bridge is for a different SilkChat")
    }
}

export const fetchComfyWorkflows = async (connection: ComfyConnection) =>
    parse(
        z.object({ workflows: z.array(WorkflowSummarySchema).max(1000) }),
        await comfyFetch(connection, "/workflows")
    ).workflows

export const fetchComfyWorkflow = async (connection: ComfyConnection, workflowId: string) =>
    parse(
        WorkflowSchema,
        await comfyFetch(connection, `/workflow?${new URLSearchParams({ id: workflowId })}`)
    )

export const submitComfyJob = async (
    connection: ComfyConnection,
    job: {
        id: string
        workflow: string
        webhook: string
        prompt: string
        width: number
        height: number
        // Text because seeds outgrow a number.
        seed: string
        values: Record<string, ComfyValue>
        images: string[]
    }
) => {
    await comfyFetch(connection, "/jobs", { body: job })
}
