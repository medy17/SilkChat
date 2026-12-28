import {
    type Graph,
    type GraphNode,
    type NodeDefinitions,
    type SavedWorkflow,
    type Link,
    flattenWorkflow,
    isValue,
    isLink
} from "./graph"

type ControlBase = { id: string; label: string; dependsOn?: string }
type Control = ControlBase &
    (
        | {
              type: "number"
              default: number
              min: number
              max: number
              step: number
              slider: [number, number]
          }
        | { type: "choice"; default: string; options: string[] }
        | { type: "switch"; default: boolean }
        | { type: "text"; default: string }
    )
type SectionId = "main" | "sampling" | "models" | "lora" | "text" | "advanced"
type Section = { id: string; title: string; controls: Control[]; summary: string[] }

/** What SilkChat shows for a workflow. */
export type WorkflowDescription = {
    id: string
    maxReferenceImages: number
    controls: Control[]
    sections: Section[]
    // Why it can't be used, if it can't.
    problem?: string
}

// One input of one node.
type Target = readonly [node: string, input: string]
export type PreparedWorkflow = {
    description: WorkflowDescription
    graph: Graph
    save: string
    prompts: Target[]
    seeds: Target[]
    widths: Target[]
    heights: Target[]
    images: Target[]
}

const SECTION_TITLES: Record<Exclude<SectionId, "main">, string> = {
    sampling: "Sampling",
    models: "Models",
    lora: "LoRA",
    text: "Text Model",
    advanced: "Advanced"
}
type KnownInput = {
    label: string
    section: SectionId
    slider?: [number, number]
    step?: number
    isSummary?: boolean
}
const KNOWN_INPUTS: Record<string, KnownInput> = {
    steps: { label: "Steps", section: "main", slider: [1, 50] },
    sampler_name: { label: "Sampler", section: "sampling", isSummary: true },
    scheduler: { label: "Scheduler", section: "sampling", isSummary: true },
    cfg: { label: "CFG Scale", section: "sampling", slider: [0, 15] },
    guidance: { label: "Guidance", section: "sampling", slider: [0, 15] },
    denoise: { label: "Denoise", section: "sampling" },
    unet_name: { label: "Diffusion Model", section: "models", isSummary: true },
    ckpt_name: { label: "Checkpoint", section: "models", isSummary: true },
    clip_name: { label: "Text Encoder", section: "models" },
    clip_name1: { label: "Text Encoder 1", section: "models" },
    clip_name2: { label: "Text Encoder 2", section: "models" },
    clip_name3: { label: "Text Encoder 3", section: "models" },
    vae_name: { label: "VAE", section: "models", isSummary: true },
    lora_name: { label: "LoRA File", section: "lora", isSummary: true },
    strength_model: { label: "Strength", section: "lora", slider: [0, 2], isSummary: true },
    strength_clip: { label: "Text Encoder Strength", section: "lora", slider: [0, 2] }
}
// A text model that writes or rewrites the prompt. Its nodes often mark these as advanced, or their
// author left them inside a subgraph, but they decide how long a run takes and whether it's cut off.
const MAX_TOKENS: KnownInput = {
    label: "Max Tokens",
    section: "text",
    slider: [64, 8192],
    step: 64
}
const THINKING: KnownInput = { label: "Thinking", section: "text" }
const TEXT_MODEL_INPUTS: Record<string, KnownInput> = {
    thinking: THINKING,
    enable_thinking: THINKING,
    max_length: MAX_TOKENS,
    max_tokens: MAX_TOKENS,
    max_new_tokens: MAX_TOKENS,
    temperature: { label: "Temperature", section: "text", slider: [0, 2], step: 0.01 },
    top_p: { label: "Top P", section: "text", slider: [0, 1], step: 0.01 },
    top_k: { label: "Top K", section: "text", slider: [0, 100] }
}
const KNOWN_ORDER = [...Object.values(KNOWN_INPUTS), ...Object.values(TEXT_MODEL_INPUTS)]
// Set by SilkChat, or plumbing.
const HIDDEN_INPUTS = /(^|[._])(width|height|megapixels|multiple|batch_size|filename_prefix)$/
const SEED_INPUT = /(^|[._])(noise_)?seed$/
const MAX_CONTROLS = 60

const toWords = (text: string) => text.replace(/[_\s]+/g, " ").trim()
const toLabel = (text: string) =>
    toWords(text)
        .replace(/\s+\d+$/, "")
        .split(" ")
        .map((word) =>
            /^lora$/i.test(word) ? "LoRA" : word.charAt(0).toUpperCase() + word.slice(1)
        )
        .join(" ")

/** "Boolean (Enable LoRA?)" and "Magic prompt (rewrites it)" as the part that names it. */
const readTitle = (node: GraphNode, definitions: NodeDefinitions) => {
    const kind = definitions[node.class_type]?.display_name ?? node.class_type
    const title = node.title?.trim()
    if (!title || title === kind || title === node.class_type) return undefined
    const [, before, inside] = title.match(/^(.*?)\s*\((.+)\)$/) ?? []
    // The word before it is the node's own name, or a generic one like "Text String".
    const isGeneric =
        before === kind ||
        /^(boolean|int|integer|float|number|text|string|text string|primitive)$/i.test(before ?? "")
    return toLabel((inside === undefined ? title : isGeneric ? inside : before).replace(/\?$/, ""))
}

const isPrimitive = (node: GraphNode) => node.class_type.startsWith("Primitive")

// Inputs that only exist for one choice of another are named after it, as in "mode.temperature".
const getOwnName = (input: string) => input.slice(input.lastIndexOf(".") + 1)

const getTextModelInput = (node: GraphNode, input: string): KnownInput | undefined => {
    const names = [...node.widgets.keys()].map(getOwnName)
    // Other nodes have a maximum length too, such as ones that cut text short.
    const isTextModel =
        names.some((name) => TEXT_MODEL_INPUTS[name] === MAX_TOKENS) &&
        ("clip" in node.inputs || names.includes("temperature"))
    return isTextModel ? TEXT_MODEL_INPUTS[getOwnName(input)] : undefined
}

export const prepareWorkflow = (
    id: string,
    workflow: SavedWorkflow,
    definitions: NodeDefinitions
): PreparedWorkflow => {
    const all = flattenWorkflow(workflow, definitions)

    // Everything a node needs, skipping the side of a switch that isn't in use.
    const reach = (
        from: string,
        { off, skip }: { off?: string; skip?: RegExp } = {},
        found = new Set<string>()
    ) => {
        const node = all[from]
        if (!node || found.has(from)) return found
        found.add(from)
        for (const [name, value] of Object.entries(node.inputs)) {
            if (!isLink(value) || skip?.test(name)) continue
            if (off && name === "on_true" && getSwitchDriver(from) === off) continue
            reach(value[0], { off, skip }, found)
        }
        return found
    }
    const getSwitchDriver = (node: string) => {
        if (all[node].class_type !== "ComfySwitchNode") return undefined
        const source = all[node].inputs.switch
        return isLink(source) ? `${source[0]}.value` : `${node}.switch`
    }

    const getImageInput = (node: GraphNode) =>
        Object.entries(node.inputs).find(
            ([name, value]) => isLink(value) && /^images?$/.test(name)
        )?.[1] as Link | undefined
    // The save that comes last, for workflows that also save an earlier step.
    const findSave = (pattern: RegExp) =>
        Object.keys(all)
            .filter(
                (nodeId) =>
                    definitions[all[nodeId].class_type]?.output_node &&
                    pattern.test(all[nodeId].class_type) &&
                    getImageInput(all[nodeId])
            )
            .map((nodeId) => ({ nodeId, size: reach(nodeId).size }))
            .sort((left, right) => right.size - left.size)[0]?.nodeId
    const save = findSave(/save.*image|image.*save/i) ?? findSave(/^PreviewImage$/)

    const description: WorkflowDescription = {
        id,
        maxReferenceImages: 0,
        controls: [],
        sections: []
    }
    const prepared: PreparedWorkflow = {
        description,
        graph: {},
        save: save ?? "",
        prompts: [],
        seeds: [],
        widths: [],
        heights: [],
        images: []
    }
    const fail = (problem: string) => ({
        ...prepared,
        description: { ...description, controls: [], sections: [], problem }
    })
    if (!save) return fail("Doesn't save an image")

    const used = reach(save)
    const graph = Object.fromEntries(Object.entries(all).filter(([nodeId]) => used.has(nodeId)))
    prepared.graph = graph
    const nodes = Object.entries(graph)
    if (nodes.some(([, node]) => !definitions[node.class_type])) {
        return fail("Uses nodes your server doesn't have")
    }
    if (nodes.some(([, node]) => definitions[node.class_type].api_node)) {
        return fail("Uses a paid ComfyUI API")
    }

    const inputs = nodes.flatMap(([nodeId, node]) =>
        [...node.widgets.values()].map((widget) => ({
            nodeId,
            node,
            widget,
            target: [nodeId, widget.name] as const,
            value: node.inputs[widget.name]
        }))
    )
    const typed = inputs.filter(({ value }) => !isLink(value))

    prepared.images = typed
        .filter(({ widget }) => widget.options.image_upload)
        .map(({ target }) => target)
    description.maxReferenceImages = prepared.images.length

    const missing = typed.find(
        ({ widget, value }) =>
            widget.type === "COMBO" &&
            !widget.options.image_upload &&
            widget.name in KNOWN_INPUTS &&
            !widget.choices.includes(value)
    )
    if (missing) return fail(`Needs ${missing.value || "a model"}, which isn't installed`)

    // The prompt is the text that reaches the image without going through a negative input. When
    // there are several, how the author named them tells them apart.
    const texts = typed.filter(
        ({ widget, value }) => widget.options.multiline && typeof value === "string"
    )
    const positive = reach(save, { skip: /negative/i })
    const rankText = ({ node, widget }: (typeof texts)[number]) => {
        const label = node.exposed.get(widget.name) ?? ""
        const name = `${node.title ?? ""} ${label}`
        if (/system|negative|trigger|instruction|template/i.test(`${name} ${widget.name}`))
            return -1
        return (label ? 2 : 0) + (/prompt/i.test(name) ? 1 : 0)
    }
    const candidates = texts
        .filter((text) => positive.has(text.nodeId) && rankText(text) >= 0)
        .sort((left, right) => rankText(right) - rankText(left))
    if (candidates.length === 0) return fail("Doesn't have a prompt to fill in")
    // Some encoders take the same prompt twice, once for each text encoder.
    prepared.prompts = candidates
        .filter(({ nodeId }) => nodeId === candidates[0].nodeId)
        .map(({ target }) => target)

    prepared.seeds = typed
        .filter(
            ({ nodeId, widget }) =>
                SEED_INPUT.test(widget.name) ||
                // A number that feeds a seed.
                (widget.name === "value" &&
                    inputs.some(
                        (other) =>
                            SEED_INPUT.test(other.widget.name) &&
                            isLink(other.value) &&
                            other.value[0] === nodeId
                    ))
        )
        .map(({ target }) => target)

    // The empty image decides the size. Whatever shares its width and height gets the same ones,
    // since schedulers and prompt writers are often told too.
    const isSame = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
    for (const [, canvas] of nodes) {
        const { width, height } = canvas.inputs
        if (!definitions[canvas.class_type].output?.includes("LATENT")) continue
        if (!canvas.widgets.has("width") || !canvas.widgets.has("height")) continue
        for (const [nodeId, node] of nodes) {
            const isPair = isSame(node.inputs.width, width) && isSame(node.inputs.height, height)
            for (const [name, value] of Object.entries(node.inputs)) {
                // A linked size also reaches inputs with other names, unless one number is both.
                const sharesLink = isLink(value) && !isSame(width, height)
                if (sharesLink ? isSame(value, width) : isPair && name === "width") {
                    prepared.widths.push([nodeId, name])
                }
                if (sharesLink ? isSame(value, height) : isPair && name === "height") {
                    prepared.heights.push([nodeId, name])
                }
            }
        }
    }
    if (prepared.widths.length === 0 && prepared.images.length === 0) {
        return fail("Has an image size SilkChat can't change")
    }

    const taken = new Set(
        [...prepared.prompts, ...prepared.seeds, ...prepared.images].map(
            ([nodeId, name]) => `${nodeId}.${name}`
        )
    )
    const drivers = [
        ...new Set(
            nodes.map(([nodeId]) => getSwitchDriver(nodeId)).filter((item) => item !== undefined)
        )
    ].map((driver) => ({ driver, reached: reach(save, { off: driver }) }))

    // A number or switch of its own counts as the input it feeds, if that's all it feeds.
    const getFedTextModelInput = (nodeId: string) => {
        const fed = nodes.flatMap(([, node]) =>
            Object.entries(node.inputs)
                .filter(([, value]) => isLink(value) && value[0] === nodeId)
                .map(([name]) => getTextModelInput(node, name))
        )
        return fed.every((input) => input === fed[0]) ? fed[0] : undefined
    }

    type Found = Control & { section: SectionId; order: number; isSummary: boolean }
    const found: Found[] = []
    for (const { nodeId, node, widget, value } of typed) {
        const controlId = `${nodeId}.${widget.name}`
        if (taken.has(controlId) || HIDDEN_INPUTS.test(widget.name) || !isValue(value)) continue
        const known =
            KNOWN_INPUTS[widget.name] ??
            (isPrimitive(node)
                ? getFedTextModelInput(nodeId)
                : getTextModelInput(node, widget.name))
        const label = node.exposed.get(widget.name)
        const title = readTitle(node, definitions)
        const isNegative = texts.some((text) => text.nodeId === nodeId) && !positive.has(nodeId)
        const isNumber = widget.type === "INT" || widget.type === "FLOAT"
        // Inside a subgraph, the author already chose what matters.
        const isShown =
            known ||
            label !== undefined ||
            isNegative ||
            (isPrimitive(node) && (isNumber || widget.type === "BOOLEAN")) ||
            (!node.inSubgraph &&
                !widget.nested &&
                !widget.options.advanced &&
                (isNumber || widget.type === "BOOLEAN"))
        if (!isShown) continue

        const isLora = /lora/i.test(`${node.class_type} ${title ?? ""} ${label ?? ""}`)
        const base = {
            id: controlId,
            label:
                known?.label ??
                (isNegative
                    ? "Negative Prompt"
                    : ((isPrimitive(node) ? title : undefined) ??
                      toLabel(label ?? widget.options.display_name ?? widget.name))),
            dependsOn: drivers.find(
                ({ driver, reached }) => driver !== controlId && !reached.has(nodeId)
            )?.driver,
            section:
                known?.section ??
                // A number of its own that feeds the real one.
                Object.values(KNOWN_INPUTS).find((item) => item.label === title)?.section ??
                (isLora
                    ? "lora"
                    : isPrimitive(node) && widget.type === "BOOLEAN"
                      ? "main"
                      : ("advanced" as SectionId)),
            order: known ? KNOWN_ORDER.indexOf(known) : KNOWN_ORDER.length,
            isSummary: known?.isSummary === true
        }
        if (isNumber && typeof value === "number") {
            const { min = 0, max = Math.max(100, value * 4), step } = widget.options
            // ComfyUI leaves most ranges far wider than what's useful.
            const [low, high] =
                known?.slider ??
                (max - min <= 100 ? [min, max] : [Math.min(0, value * 4), Math.max(10, value * 4)])
            found.push({
                ...base,
                type: "number",
                default: value,
                min,
                max,
                step: known?.step ?? step ?? (widget.type === "INT" ? 1 : 0.01),
                slider: [Math.max(min, low), Math.min(max, high)]
            })
        } else if (widget.type === "BOOLEAN" && typeof value === "boolean") {
            found.push({ ...base, type: "switch", default: value })
        } else if (widget.type === "COMBO" && typeof value === "string") {
            const options = widget.choices.filter((choice) => typeof choice === "string")
            if (options.length > 1) found.push({ ...base, type: "choice", default: value, options })
        } else if (widget.type === "STRING" && typeof value === "string") {
            found.push({ ...base, type: "text", default: value })
        }
    }

    // Two of the same kind, such as a second pass with its own steps, need telling apart.
    const seen = new Map<string, number>()
    const controls = found.slice(0, MAX_CONTROLS).map((control) => {
        const isRepeated = found.some(
            (other) =>
                other !== control &&
                other.label === control.label &&
                other.section === control.section
        )
        const count = (seen.get(`${control.section}.${control.label}`) ?? 0) + 1
        seen.set(`${control.section}.${control.label}`, count)
        return isRepeated && count > 1
            ? { ...control, label: `${control.label} ${count}` }
            : control
    })
    const strip = ({
        section: _section,
        order: _order,
        isSummary: _isSummary,
        ...control
    }: Found) => control as Control
    const rank = ({ id: controlId, section, order }: Found) => {
        // A switch comes before what it turns on.
        if (found.some((other) => other.dependsOn === controlId && other.section === section)) {
            return -1
        }
        return order
    }
    controls.sort((left, right) => rank(left) - rank(right))
    const inSection = (section: SectionId) =>
        controls.filter((control) => control.section === section)

    description.controls = inSection("main").map(strip)
    description.sections = Object.entries(SECTION_TITLES)
        .map(([section, title]) => ({
            id: section,
            title,
            controls: inSection(section as SectionId).map(strip),
            summary: inSection(section as SectionId)
                .filter((control) => control.isSummary)
                .map((control) => control.id)
        }))
        .filter((section) => section.controls.length > 0)
    return prepared
}

export type RunSettings = {
    prompt: string
    width: number
    height: number
    // Text because seeds outgrow a number. ComfyUI converts it.
    seed: string
    values: Record<string, unknown>
    // Files in ComfyUI's input folder.
    images: string[]
}

const isAllowed = (control: Control, value: unknown) => {
    switch (control.type) {
        case "number":
            return typeof value === "number" && value >= control.min && value <= control.max
        case "choice":
            return typeof value === "string" && control.options.includes(value)
        case "switch":
            return typeof value === "boolean"
        case "text":
            return typeof value === "string"
    }
}

/** The nodes to run, or the name of the setting that doesn't fit. */
export const fillWorkflow = (
    { description, graph, save, ...targets }: PreparedWorkflow,
    settings: RunSettings
) => {
    const filled = Object.fromEntries(
        Object.entries(graph).map(([id, { class_type, inputs }]) => [
            id,
            { class_type, inputs: { ...inputs } }
        ])
    )
    const set = (list: readonly Target[], value: unknown) => {
        for (const [node, input] of list) filled[node].inputs[input] = value
    }

    // Only what the description offers can be set. The rest stays as it was saved.
    for (const control of [
        ...description.controls,
        ...description.sections.flatMap((section) => section.controls)
    ]) {
        if (!Object.hasOwn(settings.values, control.id)) continue
        const value = settings.values[control.id]
        if (!isAllowed(control, value)) return { invalid: control.label }
        const split = control.id.indexOf(".")
        set([[control.id.slice(0, split), control.id.slice(split + 1)]], value)
    }
    set(targets.prompts, settings.prompt)
    set(targets.seeds, settings.seed)
    set(targets.widths, settings.width)
    set(targets.heights, settings.height)
    for (const [node, input] of targets.widths) {
        if (input === "width" && "batch_size" in filled[node].inputs) set([[node, "batch_size"]], 1)
    }
    settings.images.forEach((image, index) => set(targets.images.slice(index, index + 1), image))

    // Always saved the same way, whichever node the workflow uses for it.
    const images = Object.entries(filled[save].inputs).find(
        ([name, value]) => /^images?$/.test(name) && isLink(value)
    )?.[1]
    filled[save] = {
        class_type: "SaveImage",
        inputs: { images, filename_prefix: "SilkChat/SilkChat" }
    }
    return { graph: filled }
}
