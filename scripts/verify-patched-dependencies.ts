import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export interface PatchedDependencyKey {
    name: string
    version: string
}

export interface PackageJsonLike {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
    optionalDependencies?: Record<string, string>
    patchedDependencies?: Record<string, string>
}

export const parsePatchedDependencyKey = (key: string): PatchedDependencyKey | null => {
    const separatorIndex = key.lastIndexOf("@")
    if (separatorIndex <= 0 || separatorIndex === key.length - 1) {
        return null
    }

    const name = key.slice(0, separatorIndex)
    const version = key.slice(separatorIndex + 1)
    if (!name || !version) {
        return null
    }

    return { name, version }
}

const readJsonFile = <T>(filePath: string): T => JSON.parse(readFileSync(filePath, "utf8")) as T

export const verifyPatchedDependencies = (rootDir: string): string[] => {
    const packageJsonPath = path.join(rootDir, "package.json")
    const packageJson = readJsonFile<PackageJsonLike>(packageJsonPath)
    const patchedDependencies = packageJson.patchedDependencies ?? {}
    const errors: string[] = []

    const directDependencyRanges: Record<string, string> = {
        ...packageJson.optionalDependencies,
        ...packageJson.devDependencies,
        ...packageJson.dependencies
    }

    for (const [key, patchPath] of Object.entries(patchedDependencies)) {
        const parsed = parsePatchedDependencyKey(key)
        if (!parsed) {
            errors.push(
                `patchedDependencies key "${key}" must include an exact version (expected "<name>@<version>").`
            )
            continue
        }

        const { name, version } = parsed
        const resolvedPatchPath = path.resolve(rootDir, patchPath)
        if (!existsSync(resolvedPatchPath)) {
            errors.push(`Missing patch file "${patchPath}" for "${key}".`)
        }

        const declaredRange = directDependencyRanges[name]
        if (declaredRange !== undefined && declaredRange !== version) {
            errors.push(
                `Direct dependency "${name}" is declared as "${declaredRange}" in package.json, but patchedDependencies pins "${key}". Pin "${name}" to "${version}" so upgrades cannot silently drop the patch.`
            )
        }

        const installedPackageJsonPath = path.join(rootDir, "node_modules", name, "package.json")
        if (!existsSync(installedPackageJsonPath)) {
            errors.push(
                `Patched package "${name}" (${key}) is not installed at node_modules/${name}.`
            )
            continue
        }

        const installed = readJsonFile<{ version?: string }>(installedPackageJsonPath)
        if (installed.version !== version) {
            errors.push(
                `Patched dependency mismatch for "${name}": patchedDependencies expects "${version}", but node_modules has "${installed.version ?? "unknown"}". Update the patch for the new version.`
            )
        }
    }

    return errors
}

if (import.meta.main) {
    const errors = verifyPatchedDependencies(process.cwd())
    if (errors.length > 0) {
        console.error("[postinstall] Patched dependency verification failed:")
        for (const error of errors) {
            console.error(`  - ${error}`)
        }
        process.exit(1)
    }
}
