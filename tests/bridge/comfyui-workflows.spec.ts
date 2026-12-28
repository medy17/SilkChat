import { describe, expect, it } from "vitest"
import type { NodeDefinitions, SavedWorkflow } from "../../bridge/proxy/comfyui/graph"
import { fillWorkflow, prepareWorkflow } from "../../bridge/proxy/comfyui/workflow"

const definitions: NodeDefinitions = {
    CheckpointLoaderSimple: {
        input: { required: { ckpt_name: [["base.safetensors", "other.safetensors"]] } },
        output: ["MODEL", "CLIP", "VAE"]
    },
    LoraLoaderModelOnly: {
        input: {
            required: {
                model: ["MODEL"],
                lora_name: [["ink.safetensors", "oil.safetensors"]],
                strength_model: ["FLOAT", { default: 1, min: -100, max: 100, step: 0.01 }]
            }
        },
        output: ["MODEL"]
    },
    CLIPTextEncode: {
        input: { required: { text: ["STRING", { multiline: true }], clip: ["CLIP"] } },
        output: ["CONDITIONING"]
    },
    WriteText: {
        input: {
            required: {
                clip: ["CLIP"],
                prompt: ["STRING", { multiline: true }],
                thinking: ["BOOLEAN", { advanced: true }],
                max_length: ["INT", { default: 512, min: 1, max: 32768, advanced: true }]
            }
        },
        output: ["STRING"]
    },
    CutText: {
        input: { required: { text: ["STRING"], max_length: ["INT", { min: 1, max: 10000 }] } },
        output: ["STRING"]
    },
    PrimitiveBoolean: {
        display_name: "Boolean",
        input: { required: { value: ["BOOLEAN", {}] } },
        output: ["BOOLEAN"]
    },
    ComfySwitchNode: {
        input: {
            required: { switch: ["BOOLEAN", {}] },
            optional: { on_false: ["COMFY_MATCHTYPE_V3"], on_true: ["COMFY_MATCHTYPE_V3"] }
        },
        output: ["COMFY_MATCHTYPE_V3"]
    },
    SizePicker: {
        input: { required: { megapixels: ["FLOAT", { default: 1 }] } },
        output: ["INT", "INT"]
    },
    EmptyLatentImage: {
        input: {
            required: {
                width: ["INT", { default: 512 }],
                height: ["INT", { default: 512 }],
                batch_size: ["INT", { default: 1 }]
            }
        },
        output: ["LATENT"]
    },
    KSampler: {
        input: {
            required: {
                model: ["MODEL"],
                seed: ["INT", { default: 0, control_after_generate: true }],
                steps: ["INT", { default: 20, min: 1, max: 10000 }],
                sampler_name: [["euler", "heun"]],
                positive: ["CONDITIONING"],
                negative: ["CONDITIONING"],
                latent_image: ["LATENT"]
            }
        },
        output: ["LATENT"]
    },
    VAEDecode: {
        input: { required: { samples: ["LATENT"], vae: ["VAE"] } },
        output: ["IMAGE"]
    },
    SaveImage: {
        input: { required: { images: ["IMAGE"], filename_prefix: ["STRING", {}] } },
        output_node: true
    },
    PaidImage: { input: { required: {} }, output: ["IMAGE"], api_node: true }
}

// The middle of the workflow is a subgraph with its prompt and steps brought up to the top.
// Node 7 is bypassed, and node 9 is an older file format with values but no names.
const createWorkflow = (): SavedWorkflow => ({
    nodes: [
        { id: 1, type: "SizePicker", widgets_values_named: { megapixels: 2 } },
        {
            id: 2,
            type: "sub",
            inputs: [
                { name: "text", type: "STRING", label: "prompt", link: null },
                { name: "steps", type: "INT", link: null },
                { name: "width", type: "INT", link: 1 },
                { name: "height", type: "INT", link: 2 }
            ],
            outputs: [{ type: "IMAGE" }],
            widgets_values_named: { text: "a private prompt", steps: 12, width: 1, height: 1 }
        },
        { id: 3, type: "SaveImage", inputs: [{ name: "images", type: "IMAGE", link: 3 }] },
        { id: 4, type: "MarkdownNote" }
    ],
    links: [
        [1, 1, 0, 2, 2, "INT"],
        [2, 1, 1, 2, 3, "INT"],
        [3, 2, 0, 3, 0, "IMAGE"]
    ],
    definitions: {
        subgraphs: [
            {
                id: "sub",
                inputNode: { id: -10 },
                outputNode: { id: -20 },
                inputs: [
                    { name: "text", type: "STRING", label: "prompt" },
                    { name: "steps", type: "INT" },
                    { name: "width", type: "INT" },
                    { name: "height", type: "INT" }
                ],
                nodes: [
                    {
                        id: 1,
                        type: "CheckpointLoaderSimple",
                        widgets_values_named: { ckpt_name: "base.safetensors" }
                    },
                    {
                        id: 2,
                        type: "LoraLoaderModelOnly",
                        inputs: [{ name: "model", type: "MODEL", link: 10 }],
                        widgets_values_named: { lora_name: "ink.safetensors", strength_model: 0.8 }
                    },
                    {
                        id: 3,
                        type: "PrimitiveBoolean",
                        title: "Boolean (Enable LoRA?)",
                        widgets_values_named: { value: false }
                    },
                    {
                        id: 4,
                        type: "ComfySwitchNode",
                        inputs: [
                            { name: "switch", type: "BOOLEAN", link: 11 },
                            { name: "on_false", type: "MODEL", link: 12 },
                            { name: "on_true", type: "MODEL", link: 13 }
                        ],
                        widgets_values_named: { switch: false }
                    },
                    {
                        id: 5,
                        type: "CLIPTextEncode",
                        inputs: [
                            { name: "text", type: "STRING", link: 14 },
                            { name: "clip", type: "CLIP", link: 15 }
                        ],
                        widgets_values_named: { text: "left over" }
                    },
                    {
                        id: 6,
                        type: "CLIPTextEncode",
                        inputs: [{ name: "clip", type: "CLIP", link: 16 }],
                        widgets_values_named: { text: "blurry" }
                    },
                    {
                        id: 7,
                        type: "LoraLoaderModelOnly",
                        mode: 4,
                        inputs: [{ name: "model", type: "MODEL", link: 17 }],
                        outputs: [{ type: "MODEL" }],
                        widgets_values_named: { lora_name: "gone.safetensors", strength_model: 1 }
                    },
                    {
                        id: 8,
                        type: "EmptyLatentImage",
                        inputs: [
                            { name: "width", type: "INT", link: 18 },
                            { name: "height", type: "INT", link: 19 }
                        ],
                        widgets_values_named: { width: 512, height: 512, batch_size: 4 }
                    },
                    {
                        id: 9,
                        type: "KSampler",
                        inputs: [
                            { name: "model", type: "MODEL", link: 20 },
                            { name: "steps", type: "INT", link: 21 },
                            { name: "positive", type: "CONDITIONING", link: 22 },
                            { name: "negative", type: "CONDITIONING", link: 23 },
                            { name: "latent_image", type: "LATENT", link: 24 }
                        ],
                        widgets_values: [42, "randomize", 20, "heun"]
                    },
                    {
                        id: 10,
                        type: "VAEDecode",
                        inputs: [
                            { name: "samples", type: "LATENT", link: 25 },
                            { name: "vae", type: "VAE", link: 26 }
                        ]
                    }
                ],
                links: [
                    [10, 1, 0, 2, 0],
                    [11, 3, 0, 4, 0],
                    [12, 1, 0, 4, 1],
                    [13, 2, 0, 4, 2],
                    [14, -10, 0, 5, 0],
                    [15, 1, 1, 5, 1],
                    [16, 1, 1, 6, 0],
                    [17, 4, 0, 7, 0],
                    [18, -10, 2, 8, 0],
                    [19, -10, 3, 8, 1],
                    [20, 7, 0, 9, 0],
                    [21, -10, 1, 9, 1],
                    [22, 5, 0, 9, 2],
                    [23, 6, 0, 9, 3],
                    [24, 8, 0, 9, 4],
                    [25, 9, 0, 10, 0],
                    [26, 1, 2, 10, 1],
                    [27, 10, 0, -20, 0]
                ].map(([id, origin_id, origin_slot, target_id, target_slot]) => ({
                    id,
                    origin_id,
                    origin_slot,
                    target_id,
                    target_slot
                }))
            }
        ]
    }
})

const run = {
    prompt: "a cat",
    width: 1344,
    height: 768,
    seed: "18446744073709551615",
    values: {},
    images: []
}

describe("ComfyUI workflows", () => {
    it("runs a saved workflow the way ComfyUI would, with this run's prompt, size and seed", () => {
        const { graph } = fillWorkflow(
            prepareWorkflow("a.json", createWorkflow(), definitions),
            run
        )
        expect(graph?.["2:9"].inputs).toEqual({
            // Past the bypassed node, to what feeds it.
            model: ["2:4", 0],
            seed: "18446744073709551615",
            steps: 12,
            sampler_name: "heun",
            positive: ["2:5", 0],
            negative: ["2:6", 0],
            latent_image: ["2:8", 0]
        })
        expect(graph?.["2:5"].inputs.text).toBe("a cat")
        expect(graph?.["2:6"].inputs.text).toBe("blurry")
        expect(graph?.["2:8"].inputs).toEqual({ width: 1344, height: 768, batch_size: 1 })
        expect(graph?.["3"].inputs.images).toEqual(["2:10", 0])
    })

    it("offers the settings that matter and never the saved prompt", () => {
        const { description } = prepareWorkflow("a.json", createWorkflow(), definitions)
        const labels = (controls: { label: string }[]) => controls.map(({ label }) => label)
        expect(labels(description.controls)).toEqual(["Steps"])
        expect(
            description.sections.map(({ title, controls }) => [title, labels(controls)])
        ).toEqual([
            ["Sampling", ["Sampler"]],
            ["Models", ["Checkpoint"]],
            ["LoRA", ["Enable LoRA", "LoRA File", "Strength"]],
            ["Advanced", ["Negative Prompt"]]
        ])
        const [toggle, file, strength] = description.sections[2].controls
        expect([file.dependsOn, strength.dependsOn]).toEqual([toggle.id, toggle.id])
        expect(JSON.stringify(description)).not.toContain("a private prompt")
    })

    it("offers a text model's thinking and token limit even when the author left them inside", () => {
        const workflow = createWorkflow()
        const subgraph = workflow.definitions?.subgraphs?.[0]
        subgraph?.nodes.push(
            {
                id: 11,
                type: "WriteText",
                inputs: [
                    { name: "clip", type: "CLIP", link: 30 },
                    { name: "prompt", type: "STRING", link: 31 },
                    { name: "thinking", type: "BOOLEAN", link: 32 }
                ],
                widgets_values_named: { prompt: "", thinking: false, max_length: 2048 }
            },
            {
                id: 12,
                type: "PrimitiveBoolean",
                title: "LLM Mode",
                widgets_values_named: { value: true }
            },
            {
                id: 13,
                type: "CutText",
                inputs: [{ name: "text", type: "STRING", link: 33 }],
                widgets_values_named: { max_length: 77 }
            }
        )
        const connect = (
            id: number,
            [origin_id, origin_slot]: [number, number],
            [target_id, target_slot]: [number, number]
        ) => ({ id, origin_id, origin_slot, target_id, target_slot })
        subgraph?.links.push(
            connect(30, [1, 1], [11, 0]),
            connect(31, [-10, 0], [11, 1]),
            connect(32, [12, 0], [11, 2]),
            connect(33, [11, 0], [13, 0]),
            connect(34, [13, 0], [5, 0])
        )
        const encoder = subgraph?.nodes.find(({ id }) => id === 5)
        if (encoder?.inputs) encoder.inputs[0].link = 34

        const { sections } = prepareWorkflow("a.json", workflow, definitions).description
        expect(
            sections
                .find(({ title }) => title === "Text Model")
                ?.controls.map(({ id, label, default: value }) => [id, label, value])
        ).toEqual([
            ["2:12.value", "Thinking", true],
            ["2:11.max_length", "Max Tokens", 2048]
        ])
        // Cutting text short isn't a text model's limit.
        expect(JSON.stringify(sections)).not.toContain("2:13.")
    })

    it("changes only the offered settings, to values they allow", () => {
        const workflow = prepareWorkflow("a.json", createWorkflow(), definitions)
        const fill = (values: Record<string, unknown>) => fillWorkflow(workflow, { ...run, values })
        expect(fill({ "2:9.steps": 30 }).graph?.["2:9"].inputs.steps).toBe(30)
        expect(fill({ "2:9.steps": 99999 }).invalid).toBe("Steps")
        expect(fill({ "2:2.lora_name": "../secret.safetensors" }).invalid).toBe("LoRA File")
        const { graph } = fill({ "3.filename_prefix": "../../x", "2:9.model": ["1", 0] })
        expect(graph).toEqual(fill({}).graph)
    })

    it("says why a workflow can't be used", () => {
        const explain = (change: (workflow: SavedWorkflow) => void) => {
            const workflow = createWorkflow()
            change(workflow)
            return prepareWorkflow("a.json", workflow, definitions).description.problem
        }
        const inner = (workflow: SavedWorkflow) => workflow.definitions?.subgraphs?.[0].nodes ?? []
        expect(explain(() => {})).toBeUndefined()
        expect(explain((workflow) => workflow.nodes.splice(2, 1))).toBe("Doesn't save an image")
        expect(
            explain((workflow) => {
                inner(workflow)[0].widgets_values_named = { ckpt_name: "missing.safetensors" }
            })
        ).toBe("Needs missing.safetensors, which isn't installed")
        expect(
            explain((workflow) => {
                inner(workflow)[9].type = "CustomDecode"
            })
        ).toBe("Uses nodes your server doesn't have")
        expect(
            explain((workflow) => {
                workflow.nodes[1] = { id: 2, type: "PaidImage" }
            })
        ).toBe("Uses a paid ComfyUI API")
    })
})
