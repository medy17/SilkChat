// Lets SilkChat run the workflows saved in ComfyUI, and nothing else. Every request needs a key,
// workflows are read and filled in here, and a webhook says when a job is done so nobody has to
// hold a connection open or poll from the internet.
import { createHash, createHmac } from "node:crypto"
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"

import { isSame } from "../auth"
import type { NodeDefinitions } from "./graph"
import { type RunSettings, prepareWorkflow, fillWorkflow } from "./workflow"

export type ProxyConfig = {
    key: string
    // The only site finished jobs are reported to.
    webhookOrigin: string
    comfyUrl?: string
}

type Report = {
    id: string
    status: "completed" | "failed"
    images: string[]
    error?: string
}

type Job = {
    webhook: string
    createdAt: number
    // Checks in a row where ComfyUI didn't know the job.
    missing: number
    // Set once the job is over. What's left is getting the webhook through.
    result?: Omit<Report, "images"> & { files: OutputFile[] }
    attempts: number
    nextAttemptAt: number
}

type OutputFile = { filename: string; subfolder: string }

const VERSION = 1
export const MAX_BODY_BYTES = 1024 * 1024
const MAX_REFERENCE_BYTES = 30 * 1024 * 1024
const MAX_SIDE = 8192
const MAX_WORKFLOWS = 500
// Where SilkChat keeps the images people add to a prompt.
const REFERENCE_HOST = ".r2.cloudflarestorage.com"
const MAX_MISSING_CHECKS = 3
const DAY_MS = 24 * 60 * 60 * 1000
const LINK_LIFETIME_MS = DAY_MS
const MAX_RETRY_DELAY_MS = 5 * 60 * 1000
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } })

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PRIVATE_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf"])

/** The image without the prompt and workflow that ComfyUI writes into it. */
export const cleanPng = (png: Buffer) => {
    if (!png.subarray(0, 8).equals(PNG_HEADER)) return null
    const kept: Uint8Array[] = [PNG_HEADER]
    for (let start = 8; start + 12 <= png.length; ) {
        const end = start + 12 + png.readUInt32BE(start)
        if (!PRIVATE_CHUNKS.has(png.toString("latin1", start + 4, start + 8))) {
            kept.push(png.subarray(start, end))
        }
        start = end
    }
    return Buffer.concat(kept)
}

/** Something wrong with the request, in words the person can act on. */
class RejectedError extends Error {}

const isRunSettings = (
    body: Record<string, unknown>
): body is Omit<RunSettings, "images"> & Record<string, unknown> => {
    const isSide = (side: unknown) =>
        Number.isInteger(side) && Number(side) > 0 && Number(side) <= MAX_SIDE
    return (
        typeof body.prompt === "string" &&
        isSide(body.width) &&
        isSide(body.height) &&
        typeof body.seed === "string" &&
        /^\d{1,20}$/.test(body.seed) &&
        typeof body.values === "object" &&
        body.values !== null
    )
}
const isLinks = (images: unknown): images is string[] =>
    Array.isArray(images) &&
    images.every((image) => typeof image === "string" && URL.canParse(image))

/** What ComfyUI found wrong with the first node it couldn't run. */
const readRejection = async (response: Response) => {
    const body = await response.json().catch(() => null)
    const nodeErrors = Object.values(body?.node_errors ?? {}) as {
        errors?: { message?: string; details?: string }[]
    }[]
    const error = nodeErrors.flatMap((node) => node.errors ?? [])[0] ?? body?.error
    const reason = [error?.message, error?.details].filter(Boolean).join(": ").slice(0, 300)
    return `ComfyUI rejected the workflow${reason ? `: ${reason}` : ""}`
}

export function createComfyProxy(
    { key, webhookOrigin, comfyUrl = "http://127.0.0.1:8188" }: ProxyConfig,
    { jobsFile, log = console.log }: { jobsFile: string; log?: (message: string) => void }
) {
    // Kept on disk so a restart still reports the jobs ComfyUI is working on.
    const jobs = new Map<string, Job>(
        existsSync(jobsFile) ? Object.entries(JSON.parse(readFileSync(jobsFile, "utf8"))) : []
    )
    // Jobs being submitted, checked or reported right now.
    const busy = new Set<string>()
    const save = () => {
        writeFileSync(`${jobsFile}.tmp`, JSON.stringify(Object.fromEntries(jobs), null, 2))
        renameSync(`${jobsFile}.tmp`, jobsFile)
    }

    const sign = (text: string) => createHmac("sha256", key).update(text).digest("hex")
    const comfy = (route: string, init?: RequestInit) =>
        fetch(new URL(route, comfyUrl), { signal: AbortSignal.timeout(30_000), ...init })

    // A link to one output that works without the key, so whoever stores the image never needs it.
    const linkText = (file: OutputFile, expires: string) =>
        JSON.stringify(["view", file.filename, file.subfolder, expires])
    const createLink = (file: OutputFile) => {
        const expires = String(Date.now() + LINK_LIFETIME_MS)
        return `/view?${new URLSearchParams({
            filename: file.filename,
            subfolder: file.subfolder,
            expires,
            signature: sign(linkText(file, expires))
        })}`
    }

    const view = async ({ searchParams }: URL) => {
        const file = {
            filename: searchParams.get("filename") ?? "",
            subfolder: searchParams.get("subfolder") ?? ""
        }
        const expires = searchParams.get("expires") ?? ""
        const signature = searchParams.get("signature") ?? ""
        if (!isSame(signature, sign(linkText(file, expires))) || Number(expires) < Date.now()) {
            return json({ error: "Unauthorized" }, 401)
        }
        const response = await comfy(`/view?${new URLSearchParams({ ...file, type: "output" })}`)
        const image = response.ok ? cleanPng(Buffer.from(await response.arrayBuffer())) : null
        if (!image) return json({ error: "Not found" }, 404)
        // Sent whole rather than streamed, since SilkChat only stores images that declare a size.
        return new Response(image, {
            headers: { "Content-Type": "image/png", "Cache-Control": "no-store" }
        })
    }

    const readComfy = async (route: string) => {
        const response = await comfy(route)
        if (!response.ok) throw new Error(`ComfyUI answered ${response.status}`)
        return await response.json()
    }

    const listWorkflows = async (): Promise<string[]> => {
        const response = await comfy("/userdata?dir=workflows&recurse=true&split=false")
        // The folder only exists once something has been saved.
        if (response.status === 404) return []
        const files: string[] = await response.json()
        return files
            .map((file) => file.replaceAll("\\", "/"))
            .filter((file) => file.endsWith(".json") && !/(^|\/)\./.test(file))
            .sort((left, right) => left.localeCompare(right))
            .slice(0, MAX_WORKFLOWS)
    }

    const readWorkflow = async (id: string, definitions: NodeDefinitions) =>
        prepareWorkflow(
            id,
            await readComfy(`/userdata/${encodeURIComponent(`workflows/${id}`)}`),
            definitions
        )

    const describeAll = async () => {
        const [ids, definitions] = await Promise.all([listWorkflows(), readComfy("/object_info")])
        const workflows = await Promise.all(
            ids.map(async (id) => {
                try {
                    const { description } = await readWorkflow(id, definitions)
                    const { maxReferenceImages, problem } = description
                    return { id, maxReferenceImages, problem }
                } catch {
                    return { id, maxReferenceImages: 0, problem: "Couldn't be read" }
                }
            })
        )
        return json({ workflows })
    }

    /** One saved workflow, or nothing. Only files that ComfyUI itself lists can be opened. */
    const openWorkflow = async (id: string) => {
        if (!(await listWorkflows()).includes(id)) return undefined
        return await readWorkflow(id, await readComfy("/object_info"))
    }

    // Reference images come straight from SilkChat's storage and go into ComfyUI's input folder.
    const addImage = async (link: string) => {
        const url = new URL(link)
        if (url.protocol !== "https:" || !url.hostname.endsWith(REFERENCE_HOST)) {
            throw new RejectedError("This image link isn't allowed")
        }
        const response = await fetch(url, {
            redirect: "error",
            signal: AbortSignal.timeout(60_000)
        })
        const type = response.headers.get("Content-Type") ?? ""
        const size = Number(response.headers.get("Content-Length") ?? Number.NaN)
        if (!response.ok || !type.startsWith("image/") || !(size <= MAX_REFERENCE_BYTES)) {
            throw new RejectedError("Couldn't get the reference image")
        }
        const bytes = await response.arrayBuffer()
        // Named after what's in it, so using an image again doesn't add another copy.
        const name = `${createHash("sha256").update(Buffer.from(bytes)).digest("hex").slice(0, 32)}.${
            { "image/jpeg": "jpg", "image/webp": "webp" }[type] ?? "png"
        }`
        const form = new FormData()
        form.set("image", new File([bytes], name, { type }))
        form.set("subfolder", "silkchat")
        form.set("type", "input")
        form.set("overwrite", "true")
        const upload = await comfy("/upload/image", { method: "POST", body: form })
        if (!upload.ok) throw new RejectedError("ComfyUI didn't take the reference image")
        return `silkchat/${name}`
    }

    const submit = async (request: Request) => {
        const text = await request.text()
        if (text.length > MAX_BODY_BYTES) return json({ error: "Request is too large" }, 413)
        let body: Record<string, unknown>
        try {
            body = JSON.parse(text)
        } catch {
            return json({ error: "Invalid JSON" }, 400)
        }

        const { id, webhook, workflow: workflowId, images = [] } = body
        if (typeof id !== "string" || !UUID.test(id)) {
            return json({ error: "id must be a UUID" }, 400)
        }
        if (webhook !== `${webhookOrigin}/webhooks/comfyui`) {
            return json({ error: "This webhook isn't allowed" }, 400)
        }
        if (!isRunSettings(body) || typeof workflowId !== "string" || !isLinks(images)) {
            return json({ error: "Some settings are missing" }, 400)
        }
        if (jobs.has(id)) return json({ error: "This job was already submitted" }, 409)

        // Saved first: a job must never run without anyone waiting for it.
        const now = Date.now()
        jobs.set(id, { webhook, createdAt: now, missing: 0, attempts: 0, nextAttemptAt: now })
        busy.add(id)
        save()
        try {
            const workflow = await openWorkflow(workflowId)
            if (!workflow) throw new RejectedError("This workflow isn't in ComfyUI anymore")
            const { problem, maxReferenceImages } = workflow.description
            if (problem) throw new RejectedError(`This workflow can't run: ${problem}`)
            if (images.length > maxReferenceImages) {
                throw new RejectedError("This workflow doesn't take that many images")
            }
            if (maxReferenceImages > 0 && images.length === 0) {
                throw new RejectedError("This workflow needs a reference image")
            }
            const filled = fillWorkflow(workflow, {
                prompt: body.prompt,
                width: body.width,
                height: body.height,
                seed: body.seed,
                values: body.values,
                images: await Promise.all(images.map(addImage))
            })
            if (!filled.graph) {
                throw new RejectedError(`${filled.invalid} can't be set to that`)
            }
            const response = await comfy("/prompt", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt: filled.graph, prompt_id: id })
            })
            if (!response.ok) throw new RejectedError(await readRejection(response))
            log(`${id} queued`)
            return json({ id })
        } catch (error) {
            jobs.delete(id)
            save()
            const reason = error instanceof Error ? error.message : String(error)
            log(`${id} rejected: ${reason}`)
            return error instanceof RejectedError
                ? json({ error: reason }, 400)
                : json({ error: "ComfyUI isn't answering" }, 502)
        } finally {
            busy.delete(id)
        }
    }

    const handle = async (request: Request) => {
        const url = new URL(request.url)
        const route = `${request.method} ${url.pathname}`
        if (route === "GET /view") return await view(url)
        if (!isSame(request.headers.get("Authorization") ?? "", `Bearer ${key}`)) {
            return json({ error: "Unauthorized" }, 401)
        }
        // Everything else ComfyUI can do, such as running other nodes, stays on this machine.
        if (route === "POST /jobs") return await submit(request)
        try {
            if (route === "GET /status") {
                await readComfy("/queue")
                return json({ version: VERSION, webhookOrigin })
            }
            if (route === "GET /workflows") return await describeAll()
            if (route === "GET /workflow") {
                const workflow = await openWorkflow(url.searchParams.get("id") ?? "")
                if (workflow) return json(workflow.description)
            }
        } catch {
            return json({ error: "ComfyUI isn't answering" }, 502)
        }
        return json({ error: "Not found" }, 404)
    }

    const readResult = async (id: string): Promise<Job["result"]> => {
        const history = await (await comfy(`/history/${id}`)).json()
        const entry = history[id]
        if (!entry) return undefined
        if (entry.status?.status_str !== "success") {
            const failure = entry.status?.messages?.find(
                ([type]: [string]) => type === "execution_error"
            )?.[1]
            return {
                id,
                status: "failed",
                files: [],
                error: failure?.exception_message?.trim().slice(0, 500) || "ComfyUI stopped the job"
            }
        }
        const outputs = Object.values(entry.outputs ?? {}) as {
            images?: (OutputFile & { type: string })[]
        }[]
        const files = outputs
            .flatMap((output) => output.images ?? [])
            .filter((image) => image.type === "output")
            .map(({ filename, subfolder }) => ({ filename, subfolder: subfolder ?? "" }))
        return files.length > 0
            ? { id, status: "completed", files }
            : { id, status: "failed", files, error: "The workflow didn't save an image" }
    }

    const check = async (id: string, job: Job) => {
        job.result = await readResult(id)
        if (!job.result) {
            const queue = await (await comfy("/queue")).json()
            const isQueued = [...queue.queue_running, ...queue.queue_pending].some(
                (item: unknown[]) => item[1] === id
            )
            // ComfyUI forgets its queue when it restarts. One miss can also be a job that
            // finished between the two requests.
            job.missing = isQueued ? 0 : job.missing + 1
            if (job.missing < MAX_MISSING_CHECKS) return
            job.result = {
                id,
                status: "failed",
                files: [],
                error: "ComfyUI closed before the job finished"
            }
        }
        log(`${id} ${job.result.status}${job.result.error ? `: ${job.result.error}` : ""}`)
        save()
    }

    const report = async (id: string, job: Job, result: NonNullable<Job["result"]>) => {
        const { files, ...rest } = result
        const body = JSON.stringify({ ...rest, images: files.map(createLink) } satisfies Report)
        const timestamp = String(Math.floor(Date.now() / 1000))
        const status = await fetch(job.webhook, {
            method: "POST",
            redirect: "manual",
            headers: {
                "Content-Type": "application/json",
                "X-SilkChat-Timestamp": timestamp,
                "X-SilkChat-Signature": sign(`${timestamp}\n${body}`)
            },
            body,
            // Storing the image happens inside this request.
            signal: AbortSignal.timeout(150_000)
        }).then(
            (response) => response.status,
            () => 0
        )
        const isDelivered = status >= 200 && status < 300
        if (isDelivered || Date.now() - job.createdAt > DAY_MS) {
            log(`${id} ${isDelivered ? "reported" : `gave up reporting (${status})`}`)
            jobs.delete(id)
        } else {
            job.attempts += 1
            job.nextAttemptAt = Date.now() + Math.min(MAX_RETRY_DELAY_MS, 1000 * 2 ** job.attempts)
            log(`${id} webhook answered ${status}, attempt ${job.attempts}`)
        }
        save()
    }

    /** Moves every waiting job along. Only this machine is polled, and only while jobs wait. */
    const tick = async () => {
        await Promise.all(
            [...jobs].map(async ([id, job]) => {
                if (busy.has(id) || Date.now() < job.nextAttemptAt) return
                busy.add(id)
                try {
                    if (!job.result) await check(id, job)
                    if (job.result) await report(id, job, job.result)
                } catch {
                    // ComfyUI is restarting or busy loading. The next tick asks again.
                } finally {
                    busy.delete(id)
                }
            })
        )
    }

    return { handle, tick }
}
