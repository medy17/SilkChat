// Builds the SilkChat app frame runtime (React, the @silk/ui kit, and the code transform)
// into public/silk-app/<version>/, next to the Tailwind browser compiler it loads after,
// plus the heavy modules apps load on demand. Runs before dev and build; the output is
// gitignored.
//
// The version is a content hash, so deployed files can be cached forever and an open tab
// never pairs its host with a newer runtime. With --dev it is "dev", so rebuilds land at
// the same URLs; Vite reads it from the directory name (vite_plugins/silk-app-runtime-plugin.ts).

import { createHash } from "node:crypto"
import { rm } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { SILK_APP_CHUNKS } from "../src/silk-app-runtime/chunks.ts"

const root = process.cwd()
const outDir = path.join(root, "public/silk-app")
const runtimeDir = path.join(root, "src/silk-app-runtime")
const cacheDir = path.join(root, "node_modules/.cache/silk-app")
const dev = process.argv.includes("--dev")

const define = { "process.env.NODE_ENV": JSON.stringify("production") }

const assertBuilt = (result: SilkChatBunBuildOutput, label: string): void => {
    if (result.success) return
    for (const log of result.logs) console.error(log)
    throw new Error(`Failed to build ${label}`)
}

// Chunks use the runtime's React instead of bundling a second copy.
const sharedReactPlugin: SilkChatBunBuildPlugin = {
    name: "silk-app-shared-react",
    setup(build) {
        build.onResolve(
            { filter: /^(react|react-dom|react\/jsx-runtime|react\/jsx-dev-runtime)$/ },
            (args) => ({ path: args.path, namespace: "silk-app-shared" })
        )
        build.onLoad({ filter: /.*/, namespace: "silk-app-shared" }, (args) => {
            const key = args.path === "react/jsx-dev-runtime" ? "react/jsx-runtime" : args.path
            return {
                contents: `module.exports = globalThis.__SILK_APP_SHARED__[${JSON.stringify(key)}]`,
                loader: "js"
            }
        })
    }
}

const tailwindFile = path.join(root, "node_modules/@tailwindcss/browser/dist/index.global.js")
const frameCssFiles = [
    path.join(runtimeDir, "frame.css"),
    path.join(root, "node_modules/tw-animate-css/dist/tw-animate.css")
]

const buildRuntime = async (): Promise<SilkChatBunBuildOutput> => {
    const frameCss = (await Promise.all(frameCssFiles.map((file) => Bun.file(file).text()))).join(
        "\n"
    )

    const result = await Bun.build({
        entrypoints: [path.join(runtimeDir, "entry.tsx")],
        target: "browser",
        format: "iife",
        minify: true,
        metafile: true,
        define: { ...define, __SILK_APP_FRAME_CSS__: JSON.stringify(frameCss) }
    })
    assertBuilt(result, "the SilkChat app runtime")
    return result
}

const buildChunks = async (): Promise<SilkChatBunBuildOutput> => {
    // Each chunk registers the modules it provides under their registry keys.
    const chunkEntries = await Promise.all(
        Object.entries(SILK_APP_CHUNKS).map(async ([name, chunk]) => {
            const entry = path.join(cacheDir, "chunks", `${name}.js`)
            const registrations = Object.entries(chunk.provides).map(
                ([key, binding]) =>
                    `globalThis.__SILK_APP_CHUNKS__[${JSON.stringify(key)}] = ${binding}`
            )
            await Bun.write(entry, `${[...chunk.imports, ...registrations].join("\n")}\n`)
            return entry
        })
    )

    const result = await Bun.build({
        entrypoints: chunkEntries,
        naming: "[name].js",
        target: "browser",
        format: "iife",
        minify: true,
        metafile: true,
        define,
        plugins: [sharedReactPlugin]
    })
    assertBuilt(result, "SilkChat app chunks")
    return result
}

const [runtime, chunks, tailwindJs] = await Promise.all([
    buildRuntime(),
    buildChunks(),
    Bun.file(tailwindFile).text()
])

const runtimeOutput = runtime.outputs[0]
if (!runtimeOutput || !runtime.metafile || !chunks.metafile) {
    throw new Error("Missing runtime bundle output or metafile")
}

const [runtimeJs, ...chunkFiles] = await Promise.all([
    runtimeOutput.text(),
    ...chunks.outputs.map(
        async (output): Promise<[string, string]> => [
            `chunks/${path.basename(output.path)}`,
            await output.text()
        ]
    )
])

const files = new Map<string, string>([
    ["runtime.js", runtimeJs],
    ["tailwind.js", tailwindJs],
    ...chunkFiles
])

const hash = createHash("sha256")
for (const [name, contents] of [...files].sort(([left], [right]) => left.localeCompare(right))) {
    hash.update(name).update("\0").update(contents).update("\0")
}
const version = dev ? "dev" : hash.digest("hex").slice(0, 12)

await rm(outDir, { recursive: true, force: true })

const isPackageFile = (file: string) => file.includes(`${path.sep}node_modules${path.sep}`)
const resolveInputs = (metafile: { inputs: Record<string, unknown> }) =>
    Object.keys(metafile.inputs).map((input) => path.resolve(root, input))

// Source files the runtime is built from, so the dev server can rebuild when one changes.
const inputs = resolveInputs(runtime.metafile)
    .filter((input) => !isPackageFile(input))
    .concat(frameCssFiles.slice(0, 1))

// Package files in the output, for the license list (vite_plugins/third-party-licenses-plugin.ts).
const packageFiles = [
    ...resolveInputs(runtime.metafile),
    ...resolveInputs(chunks.metafile),
    ...frameCssFiles,
    tailwindFile
].filter((file) => isPackageFile(file) && !file.startsWith(cacheDir))

await Promise.all([
    ...[...files].map(([name, contents]) => Bun.write(path.join(outDir, version, name), contents)),
    Bun.write(path.join(cacheDir, "inputs.json"), JSON.stringify(inputs)),
    Bun.write(path.join(cacheDir, "package-files.json"), JSON.stringify(packageFiles))
])

const kb = (name: string): string =>
    `${Math.round(Buffer.byteLength(files.get(name) ?? "") / 1024)} KB`
console.log(
    `Built SilkChat app runtime ${version}: runtime.js ${kb("runtime.js")}, ${Object.keys(
        SILK_APP_CHUNKS
    )
        .map((name) => `${name} ${kb(`chunks/${name}.js`)}`)
        .join(", ")}`
)
