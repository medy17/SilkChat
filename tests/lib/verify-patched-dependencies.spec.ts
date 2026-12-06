import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
    parsePatchedDependencyKey,
    verifyPatchedDependencies
} from "../../scripts/verify-patched-dependencies.ts"

const tempDirs: string[] = []

const createFixtureRoot = (options: {
    packageJson: Record<string, unknown>
    installed?: Record<string, string>
    patchFiles?: string[]
}): string => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "silkchat-patched-deps-"))
    tempDirs.push(dir)

    writeFileSync(path.join(dir, "package.json"), JSON.stringify(options.packageJson, null, 4))

    for (const patchFile of options.patchFiles ?? []) {
        const target = path.join(dir, patchFile)
        mkdirSync(path.dirname(target), { recursive: true })
        writeFileSync(target, "diff --git a/index.js b/index.js\n")
    }

    for (const [pkgName, version] of Object.entries(options.installed ?? {})) {
        const pkgDir = path.join(dir, "node_modules", pkgName)
        mkdirSync(pkgDir, { recursive: true })
        writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: pkgName, version }))
    }

    return dir
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop()
        if (dir) {
            rmSync(dir, { recursive: true, force: true })
        }
    }
})

describe("parsePatchedDependencyKey", () => {
    it("parses scoped and unscoped exact version keys", () => {
        expect(parsePatchedDependencyKey("@ai-sdk/openai@4.0.121")).toEqual({
            name: "@ai-sdk/openai",
            version: "4.0.121"
        })
        expect(parsePatchedDependencyKey("parse-ingredient@3.2.1")).toEqual({
            name: "parse-ingredient",
            version: "3.2.1"
        })
    })

    it("rejects keys without an explicit version", () => {
        expect(parsePatchedDependencyKey("parse-ingredient")).toBeNull()
        expect(parsePatchedDependencyKey("@ai-sdk/openai")).toBeNull()
        expect(parsePatchedDependencyKey("@ai-sdk/openai@")).toBeNull()
    })
})

describe("verifyPatchedDependencies", () => {
    it("passes for the real repository configuration", () => {
        expect(verifyPatchedDependencies(process.cwd())).toEqual([])
    })

    it("fails when a direct dependency uses a non-exact version range", () => {
        const root = createFixtureRoot({
            packageJson: {
                dependencies: { "@ai-sdk/openai": "^4.0.121" },
                patchedDependencies: {
                    "@ai-sdk/openai@4.0.121": "patches/@ai-sdk%2Fopenai@4.0.121.patch"
                }
            },
            installed: { "@ai-sdk/openai": "4.0.121" },
            patchFiles: ["patches/@ai-sdk%2Fopenai@4.0.121.patch"]
        })

        const errors = verifyPatchedDependencies(root)
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain('Pin "@ai-sdk/openai" to "4.0.121"')
    })

    it("fails when the installed version drifts from patchedDependencies", () => {
        const root = createFixtureRoot({
            packageJson: {
                dependencies: { "ai-sdk-ollama": "4.6.3" },
                patchedDependencies: {
                    "ai-sdk-ollama@4.6.3": "patches/ai-sdk-ollama@4.6.3.patch"
                }
            },
            installed: { "ai-sdk-ollama": "4.6.4" },
            patchFiles: ["patches/ai-sdk-ollama@4.6.3.patch"]
        })

        const errors = verifyPatchedDependencies(root)
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain('expects "4.6.3", but node_modules has "4.6.4"')
    })

    it("fails when the patch file is missing", () => {
        const root = createFixtureRoot({
            packageJson: {
                dependencies: { "parse-ingredient": "3.2.1" },
                patchedDependencies: {
                    "parse-ingredient@3.2.1": "patches/parse-ingredient@3.2.1.patch"
                }
            },
            installed: { "parse-ingredient": "3.2.1" }
        })

        const errors = verifyPatchedDependencies(root)
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain('Missing patch file "patches/parse-ingredient@3.2.1.patch"')
    })
})
