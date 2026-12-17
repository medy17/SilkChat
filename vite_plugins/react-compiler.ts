import { readFileSync } from "node:fs"
import path from "node:path"
import babel from "@rolldown/plugin-babel"
import { reactCompilerPreset } from "@vitejs/plugin-react"
import { withTransformCache } from "./vite-transform-cache.ts"

const projectRoot = path.resolve(import.meta.dirname, "..")
const readProjectFile = (file: string) => readFileSync(path.resolve(projectRoot, file), "utf8")

// The React Compiler pass is the slowest part of a cold dev start, so dev keeps its
// output on disk between restarts. A compiler toolchain update or a config change
// starts a fresh cache.
export function reactCompiler({ command, mode }: { command: string; mode: string }) {
    const plugin = babel({ presets: [reactCompilerPreset()] })
    if (command !== "serve") return plugin

    return withTransformCache(plugin, {
        dir: path.resolve(projectRoot, "node_modules/.cache/react-compiler"),
        salt: [
            mode,
            ...[
                "babel-plugin-react-compiler",
                "@babel/core",
                "@rolldown/plugin-babel",
                "@vitejs/plugin-react"
            ].map(
                (name) =>
                    `${name}@${JSON.parse(readProjectFile(`node_modules/${name}/package.json`)).version}`
            ),
            readProjectFile("vite.config.ts"),
            readProjectFile("vite_plugins/react-compiler.ts"),
            readProjectFile("vite_plugins/vite-transform-cache.ts")
        ].join("\n")
    })
}
