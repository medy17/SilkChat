import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { verifyFalR2IngestBody } from "../../convex/lib/fal_r2_ingest"
import { cleanPng, createComfyProxy } from "../../bridge/proxy/comfyui/proxy"

const key = "sk-test"
const id = "04e95bac-28d6-4c8f-b192-017ec656bccd"
const webhook = "https://site.test/webhooks/comfyui"
const PROXY = "https://comfy.test"
const REFERENCE = "https://account.r2.cloudflarestorage.com/bucket/references/a.png?signature=1"

// The smallest workflow that makes an image out of a prompt and a reference.
const definitions = {
    Load: {
        input: { required: { image: [["example.png"], { image_upload: true }] } },
        output: ["IMAGE"]
    },
    Edit: {
        input: { required: { image: ["IMAGE"], text: ["STRING", { multiline: true }] } },
        output: ["IMAGE"]
    },
    SaveImage: { input: { required: { images: ["IMAGE"] } }, output_node: true }
}
const workflow = {
    nodes: [
        { id: 1, type: "Load", widgets_values_named: { image: "example.png" } },
        {
            id: 2,
            type: "Edit",
            inputs: [{ name: "image", type: "IMAGE", link: 1 }],
            widgets_values_named: { text: "" }
        },
        { id: 3, type: "SaveImage", inputs: [{ name: "images", type: "IMAGE", link: 2 }] }
    ],
    links: [
        [1, 1, 0, 2, 0, "IMAGE"],
        [2, 2, 0, 3, 0, "IMAGE"]
    ]
}

const chunk = (type: string, text: string) => {
    const bytes = Buffer.alloc(12 + text.length)
    bytes.writeUInt32BE(text.length)
    bytes.write(type + text, 4, "latin1")
    return bytes
}
const HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const IMAGE = Buffer.concat([HEADER, chunk("IDAT", "pixels"), chunk("IEND", "")])
const TAGGED = Buffer.concat([
    HEADER,
    chunk("tEXt", "prompt: a private prompt"),
    chunk("IDAT", "pixels"),
    chunk("IEND", "")
])

describe("ComfyUI proxy", () => {
    let folder: string
    // What ComfyUI knows, and every webhook that reached SilkChat.
    let history: Record<string, unknown>
    let queued: unknown[][]
    // The graphs ComfyUI was asked to run, and the files it was asked for.
    let graphs: Record<string, { inputs: Record<string, unknown> }>[]
    let read: string[]
    let viewed: string[]
    let reports: { headers: Headers; body: string }[]
    let webhookStatus: number

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] })
        folder = mkdtempSync(path.join(tmpdir(), "comfyui-proxy-"))
        history = {}
        queued = []
        graphs = []
        read = []
        viewed = []
        reports = []
        webhookStatus = 204
        vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
            const url = new URL(input)
            if (url.origin === "https://site.test") {
                reports.push({ headers: new Headers(init?.headers), body: String(init?.body) })
                return new Response(null, { status: webhookStatus })
            }
            if (url.pathname === "/prompt") {
                const body = JSON.parse(String(init?.body))
                graphs.push(body.prompt)
                queued.push([0, body.prompt_id])
                return Response.json({ prompt_id: body.prompt_id })
            }
            if (url.pathname === "/queue") {
                return Response.json({ queue_running: queued, queue_pending: [] })
            }
            if (url.pathname === "/view") {
                viewed.push(url.search)
                return new Response(TAGGED, { headers: { "Content-Type": "image/png" } })
            }
            if (url.href === REFERENCE) {
                return new Response(IMAGE, {
                    headers: { "Content-Type": "image/png", "Content-Length": `${IMAGE.length}` }
                })
            }
            if (url.pathname === "/upload/image") return Response.json({})
            if (url.pathname === "/object_info") return Response.json(definitions)
            if (url.pathname === "/userdata") return Response.json(["edit.json", ".index.json"])
            if (url.pathname.startsWith("/userdata/")) {
                read.push(decodeURIComponent(url.pathname))
                return Response.json(workflow)
            }
            return Response.json(history)
        })
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
        rmSync(folder, { recursive: true, force: true })
    })

    const start = () =>
        createComfyProxy(
            { key, webhookOrigin: "https://site.test" },
            { jobsFile: path.join(folder, "jobs.json"), log: () => {} }
        )
    const submit = (proxy: ReturnType<typeof start>, body: object = {}, auth = `Bearer ${key}`) =>
        proxy.handle(
            new Request(`${PROXY}/jobs`, {
                method: "POST",
                headers: { Authorization: auth },
                body: JSON.stringify({
                    id,
                    webhook,
                    workflow: "edit.json",
                    prompt: "make it night",
                    width: 1024,
                    height: 1024,
                    seed: "1",
                    values: {},
                    images: [REFERENCE],
                    ...body
                })
            })
        )
    const finish = () => {
        queued = []
        history[id] = {
            status: { status_str: "success" },
            outputs: {
                1: { images: [{ filename: "draft.png", subfolder: "", type: "temp" }] },
                2: { images: [{ filename: "a b.png", subfolder: "SilkChat", type: "output" }] }
            }
        }
    }

    it("only lets the key holder start jobs, and only reports to SilkChat", async () => {
        const proxy = start()
        expect((await submit(proxy, {}, "Bearer nope")).status).toBe(401)
        expect((await submit(proxy, { webhook: "https://evil.test/" })).status).toBe(400)
        expect((await submit(proxy, { webhook: "https://site.test/other" })).status).toBe(400)
        expect(queued).toEqual([])
        expect((await submit(proxy)).status).toBe(200)
        expect((await submit(proxy)).status).toBe(409)
    })

    it("only opens workflows saved in ComfyUI, and nothing else ComfyUI can do", async () => {
        const proxy = start()
        const get = async (route: string) =>
            await proxy.handle(
                new Request(`${PROXY}${route}`, { headers: { Authorization: `Bearer ${key}` } })
            )
        for (const route of ["/history", "/object_info", "/userdata?dir=workflows", "/prompt"]) {
            expect((await get(route)).status, route).toBe(404)
        }
        const missing = "../../secrets.json"
        expect((await get(`/workflow?id=${encodeURIComponent(missing)}`)).status).toBe(404)
        expect((await submit(proxy, { workflow: missing })).status).toBe(400)
        expect((await submit(proxy, { prompt: { 1: { class_type: "Load" } } })).status).toBe(400)
        expect(read).toEqual([])

        expect(await (await get("/workflows")).json()).toEqual({
            workflows: [{ id: "edit.json", maxReferenceImages: 1 }]
        })
        expect(await (await get("/workflow?id=edit.json")).json()).toMatchObject({
            id: "edit.json"
        })
    })

    it("takes reference images from SilkChat's storage and nowhere else", async () => {
        const proxy = start()
        for (const images of [
            [],
            ["http://127.0.0.1:8188/secret.png"],
            ["https://account.r2.cloudflarestorage.com.evil.test/a.png"],
            [REFERENCE, REFERENCE]
        ]) {
            expect((await submit(proxy, { images })).status, images[0]).toBe(400)
        }
        expect(graphs).toEqual([])
        expect((await submit(proxy)).status).toBe(200)
        expect(graphs[0]["1"].inputs.image).toMatch(/^silkchat\/[0-9a-f]{32}\.png$/)
        expect(graphs[0]["2"].inputs.text).toBe("make it night")
    })

    it("still reports a job after a restart, until SilkChat takes it", async () => {
        const first = start()
        await submit(first)
        await first.tick()
        expect(reports).toEqual([])

        const proxy = start()
        finish()
        webhookStatus = 500
        await proxy.tick()
        await proxy.tick()
        expect(reports).toHaveLength(1)
        webhookStatus = 204
        vi.setSystemTime(Date.now() + 5000)
        await proxy.tick()
        await proxy.tick()
        expect(reports).toHaveLength(2)

        const { headers, body } = reports[1]
        expect(
            await verifyFalR2IngestBody({
                body,
                secret: key,
                timestamp: headers.get("X-SilkChat-Timestamp"),
                signature: headers.get("X-SilkChat-Signature")
            })
        ).toBe(true)
        const report = JSON.parse(body)
        expect(report).toMatchObject({ id, status: "completed" })
        expect(report.images).toHaveLength(1)
    })

    it("opens a reported image without the key, for a day, and nothing else", async () => {
        const proxy = start()
        await submit(proxy)
        finish()
        await proxy.tick()
        const link = `${PROXY}${JSON.parse(reports[0].body).images[0]}`
        const open = async (url: string) => (await proxy.handle(new Request(url))).status

        expect(await open(link)).toBe(200)
        expect(viewed).toEqual(["?filename=a+b.png&subfolder=SilkChat&type=output"])
        expect(await open(link.replace("a+b.png", "private.png"))).toBe(401)
        expect(await open(`${PROXY}/view?filename=private.png`)).toBe(401)
        vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
        expect(await open(link)).toBe(401)
    })

    it("reports a job ComfyUI lost or couldn't finish as failed", async () => {
        const proxy = start()
        await submit(proxy)
        queued = []
        await proxy.tick()
        await proxy.tick()
        expect(reports).toEqual([])
        await proxy.tick()
        expect(JSON.parse(reports[0].body)).toMatchObject({ status: "failed", images: [] })

        await submit(proxy)
        history[id] = {
            status: {
                status_str: "error",
                messages: [["execution_error", { exception_message: "Out of memory\n" }]]
            }
        }
        await proxy.tick()
        expect(JSON.parse(reports[1].body)).toMatchObject({
            status: "failed",
            error: "Out of memory"
        })
    })
})

it("takes the prompt and workflow out of an image but leaves the picture alone", () => {
    expect(cleanPng(TAGGED)).toEqual(IMAGE)
    expect(cleanPng(Buffer.from("<html></html>"))).toBeNull()
})
