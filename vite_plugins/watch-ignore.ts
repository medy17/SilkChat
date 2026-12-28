import { readFileSync } from "node:fs"
import path from "node:path"

// Build output that sits next to source. Cargo alone writes thousands of files.
const BUILD_OUTPUT = ["bridge/dist", "bridge/src-tauri/target", "bridge/src-tauri/gen"]

// Chokidar opens one fs.watch handle per file on Windows, synchronously, and a cold start
// blocks on all of them before the first page renders. Local folders full of non-source
// files (video frames, browser profiles, build output) can cost tens of seconds, so the
// gitignored .vite-watch-ignore lists them: one folder name or glob per line, # comments.
export function readWatchIgnore(projectRoot: string) {
    let lines: string[] = []
    try {
        lines = readFileSync(path.resolve(projectRoot, ".vite-watch-ignore"), "utf8").split(/\r?\n/)
    } catch {}
    return [...BUILD_OUTPUT, ...lines]
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
        .map((entry) => (entry.includes("*") ? entry : `**/${entry.replace(/^\/|\/$/g, "")}/**`))
}
