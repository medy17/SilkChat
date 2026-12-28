// Convert the saved canvas and nested subgraphs into the graph ComfyUI runs.
type Value = string | number | boolean
export type Link = [node: string, output: number]

type NodeInput = { name: string; type: unknown; link?: number | null; label?: string }
type CanvasNode = {
    id: number | string
    type: string
    mode?: number
    title?: string
    inputs?: NodeInput[]
    outputs?: { type: unknown }[]
    widgets_values?: unknown[] | Record<string, unknown>
    widgets_values_named?: Record<string, unknown>
    properties?: { proxyWidgets?: [node: string, widget: string][] }
}
type CanvasLink = { id: number; origin_id: number | string; origin_slot: number }
type Subgraph = {
    id: string
    inputNode: { id: number }
    outputNode: { id: number }
    inputs?: { name: string; type: string; label?: string }[]
    nodes: CanvasNode[]
    links: (CanvasLink & { target_id: number | string; target_slot: number })[]
}
export type SavedWorkflow = {
    nodes: CanvasNode[]
    links: unknown[][]
    definitions?: { subgraphs?: Subgraph[] }
}

type InputOptions = {
    default?: unknown
    options?: unknown[]
    min?: number
    max?: number
    step?: number
    multiline?: boolean
    advanced?: boolean
    forceInput?: boolean
    socketless?: boolean
    control_after_generate?: unknown
    image_upload?: boolean
    display_name?: string
    // What to type, for an input that takes several kinds of links.
    widgetType?: string
}
type InputSpec = [type: string | unknown[], options?: InputOptions]
type InputGroup = Record<string, InputSpec>
type NodeInputs = { required?: InputGroup; optional?: InputGroup }
export type NodeDefinition = {
    input?: NodeInputs
    input_order?: { required?: string[]; optional?: string[] }
    output?: unknown[]
    output_node?: boolean
    api_node?: boolean
    display_name?: string
}
export type NodeDefinitions = Record<string, NodeDefinition>

type Widget = {
    name: string
    type: string
    options: InputOptions
    choices: unknown[]
    value: unknown
    // Belongs to one option of another input.
    nested: boolean
}
export type GraphNode = {
    class_type: string
    inputs: Record<string, unknown>
    title?: string
    widgets: Map<string, Widget>
    // Inputs the workflow's author brought up to the top level, with the names given there.
    exposed: Map<string, string>
    inSubgraph: boolean
}
export type Graph = Record<string, GraphNode>

const WIDGET_TYPES = new Set([
    "INT",
    "FLOAT",
    "STRING",
    "BOOLEAN",
    "COMBO",
    "COMFY_DYNAMICCOMBO_V3"
])
const NOTES = new Set(["Note", "MarkdownNote"])
const MUTED = 2
const BYPASSED = 4

export const isLink = (value: unknown): value is Link =>
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "string" &&
    typeof value[1] === "number"
export const isValue = (value: unknown): value is Value =>
    ["string", "number", "boolean"].includes(typeof value)

const getOrdered = (group: InputGroup = {}, order: string[] = Object.keys(group)) =>
    order.filter((name) => group[name]).map((name) => [name, group[name]] as const)

const getFallback = (type: string, options: InputOptions, choices: unknown[]) => {
    if (options.default !== undefined) return options.default
    if (type === "COMBO" || type === "COMFY_DYNAMICCOMBO_V3") return choices[0]
    return { INT: 0, FLOAT: 0, STRING: "", BOOLEAN: false }[type]
}

/** The values typed into a node. Older files only store them in order, without names. */
const readWidgets = (definition: NodeDefinition, node: CanvasNode) => {
    const saved = node.widgets_values
    const named = node.widgets_values_named ?? (Array.isArray(saved) ? undefined : saved)
    const queue = Array.isArray(saved) ? [...saved] : []
    const widgets = new Map<string, Widget>()

    const visit = (inputs: NodeInputs, order: NodeDefinition["input_order"], prefix: string) => {
        for (const [key, [rawType, options = {}]] of [
            ...getOrdered(inputs.required, order?.required),
            ...getOrdered(inputs.optional, order?.optional)
        ]) {
            const type = Array.isArray(rawType) ? "COMBO" : (options.widgetType ?? rawType)
            if (!WIDGET_TYPES.has(type) || options.forceInput || options.socketless) continue
            const name = `${prefix}${key}`
            const branches = type === "COMFY_DYNAMICCOMBO_V3" ? options.options : undefined
            const choices = branches
                ? (branches as { key: unknown }[]).map((branch) => branch.key)
                : Array.isArray(rawType)
                  ? rawType
                  : (options.options ?? [])
            const value =
                (named ? named[name] : queue.shift()) ?? getFallback(type, options, choices)
            widgets.set(name, { name, type, options, choices, value, nested: prefix !== "" })
            // The page adds its own widgets after these: what to do with a seed after a run, and
            // an upload button.
            const hasSeedMenu =
                options.control_after_generate ||
                (type === "INT" && (name === "seed" || name === "noise_seed"))
            if (!named && (hasSeedMenu || options.image_upload)) queue.shift()
            const branch = (branches as { key: unknown; inputs?: NodeInputs }[] | undefined)?.find(
                (item) => item.key === value
            )
            if (branch?.inputs) visit(branch.inputs, undefined, `${name}.`)
        }
    }
    visit(definition.input ?? {}, definition.input_order, "")
    return widgets
}

/** Values of widgets with their own editor, such as a curve or a color. They're only passed on. */
const readOtherWidgets = ({ widgets_values_named: named = {} }: CanvasNode) =>
    Object.fromEntries(
        Object.entries(named)
            .filter(([name]) => !/^(control_after_generate|upload$|\$\$)/.test(name))
            // A bare list would read as a link.
            .map(([name, value]) => [name, Array.isArray(value) ? { __value__: value } : value])
    )

type Scope = {
    prefix: string
    nodes: Map<string, CanvasNode>
    links: Map<number, CanvasLink>
    subgraph?: Subgraph
    parent?: { scope: Scope; instance: CanvasNode }
}
// Where an input gets its value: another node, something typed at a higher level, or nowhere.
type Source = { link: Link } | { value?: unknown; label: string } | undefined

/** The canvas as ComfyUI runs it: no subgraphs, notes, reroutes or switched off nodes. */
export const flattenWorkflow = (workflow: SavedWorkflow, definitions: NodeDefinitions): Graph => {
    const subgraphs = new Map(workflow.definitions?.subgraphs?.map((item) => [item.id, item]))
    const graph: Graph = {}

    // A subgraph without its own values uses the ones typed into the nodes it feeds.
    const readFirstTarget = ({ subgraph, nodes }: Scope, slot: number) => {
        for (const link of subgraph?.links ?? []) {
            if (link.origin_id !== subgraph?.inputNode.id || link.origin_slot !== slot) continue
            const node = nodes.get(String(link.target_id))
            const name = node?.inputs?.[link.target_slot]?.name
            const widget = name && readWidgets(definitions[node.type] ?? {}, node).get(name)
            if (widget) return widget.value
        }
        return undefined
    }

    const getInstanceSource = (scope: Scope, slot: number): Source => {
        const input = scope.subgraph?.inputs?.[slot]
        if (!scope.parent || !input) return undefined
        const { scope: outer, instance } = scope.parent
        const outerInput = instance.inputs?.find((item) => item.name === input.name)
        if (outerInput?.link != null) return resolveLink(outer, outerInput.link)
        const label = outerInput?.label ?? input.label ?? input.name
        const named = instance.widgets_values_named
        if (named) return { value: named[input.name], label }
        const typed = (scope.subgraph?.inputs ?? []).filter((item) => WIDGET_TYPES.has(item.type))
        const values = Array.isArray(instance.widgets_values) ? instance.widgets_values : []
        return {
            value:
                values.length === typed.length
                    ? values[typed.indexOf(input)]
                    : readFirstTarget(scope, slot),
            label
        }
    }

    const resolveLink = (scope: Scope, id: number): Source => {
        const link = scope.links.get(id)
        if (!link) return undefined
        if (link.origin_id === scope.subgraph?.inputNode.id) {
            return getInstanceSource(scope, link.origin_slot)
        }
        return resolveOutput(scope, String(link.origin_id), link.origin_slot)
    }

    const resolveOutput = (scope: Scope, id: string, slot: number): Source => {
        const node = scope.nodes.get(id)
        if (!node || node.mode === MUTED) return undefined
        const inputs = node.inputs ?? []
        const follow = (input?: NodeInput) =>
            input?.link != null ? resolveLink(scope, input.link) : undefined
        if (node.type === "Reroute") return follow(inputs[0])
        if (node.type === "PrimitiveNode") {
            const values = Array.isArray(node.widgets_values) ? node.widgets_values : []
            return { value: values[0], label: node.title ?? "" }
        }
        if (node.mode === BYPASSED) {
            // Passes on the input that fits, first looking at the one in the same place.
            const type = String(node.outputs?.[slot]?.type)
            const fits = (input?: NodeInput) =>
                input !== undefined &&
                (type === "*" || input.type === "*" || String(input.type).split(",").includes(type))
            return follow(fits(inputs[slot]) ? inputs[slot] : inputs.find(fits))
        }
        const subgraph = subgraphs.get(node.type)
        if (!subgraph) return { link: [`${scope.prefix}${id}`, slot] }
        const inner = openSubgraph(scope, node, subgraph)
        const output = subgraph.links.find(
            (link) => link.target_id === subgraph.outputNode.id && link.target_slot === slot
        )
        return output && resolveLink(inner, output.id)
    }

    const openSubgraph = (scope: Scope, instance: CanvasNode, subgraph: Subgraph): Scope => ({
        prefix: `${scope.prefix}${instance.id}:`,
        nodes: new Map(subgraph.nodes.map((node) => [String(node.id), node])),
        links: new Map(subgraph.links.map((link) => [link.id, link])),
        subgraph,
        parent: { scope, instance }
    })

    const visit = (scope: Scope) => {
        for (const [id, node] of scope.nodes) {
            if (node.mode === MUTED || node.mode === BYPASSED || NOTES.has(node.type)) continue
            if (node.type === "Reroute" || node.type === "PrimitiveNode") continue
            const subgraph = subgraphs.get(node.type)
            if (subgraph) {
                visit(openSubgraph(scope, node, subgraph))
                continue
            }
            const widgets = readWidgets(definitions[node.type] ?? {}, node)
            const inputs: Record<string, unknown> = {
                ...readOtherWidgets(node),
                ...Object.fromEntries([...widgets.values()].map(({ name, value }) => [name, value]))
            }
            const exposed = new Map<string, string>()
            for (const input of node.inputs ?? []) {
                if (input.link == null) continue
                const source = resolveLink(scope, input.link)
                if (!source) continue
                if ("link" in source) {
                    inputs[input.name] = source.link
                    continue
                }
                if (source.value !== undefined) inputs[input.name] = source.value
                exposed.set(input.name, source.label)
            }
            // An older way of bringing a widget up from a subgraph. Its value stays below.
            const proxied = scope.parent?.instance.properties?.proxyWidgets ?? []
            for (const [nodeId, name] of proxied) {
                if (nodeId === id && widgets.has(name) && !exposed.has(name))
                    exposed.set(name, name)
            }
            graph[`${scope.prefix}${id}`] = {
                class_type: node.type,
                inputs,
                title: node.title,
                widgets,
                exposed,
                inSubgraph: scope.parent !== undefined
            }
        }
    }

    visit({
        prefix: "",
        nodes: new Map(workflow.nodes.map((node) => [String(node.id), node])),
        links: new Map(
            workflow.links.map((link) => {
                const [id, origin_id, origin_slot] = link as [number, number, number]
                return [id, { id, origin_id, origin_slot }]
            })
        )
    })
    return graph
}
