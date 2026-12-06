import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"

export type RootEnvLocalRestoreResult = "restored" | "removed" | "unchanged"

export interface RootEnvLocalGuard {
    readonly envLocalPath: string
    restore(): RootEnvLocalRestoreResult
}

export const createRootEnvLocalGuard = (cwd = process.cwd()): RootEnvLocalGuard => {
    const envLocalPath = path.resolve(cwd, ".env.local")
    const hadRootEnvLocal = existsSync(envLocalPath)
    const originalEnvLocal = hadRootEnvLocal ? readFileSync(envLocalPath, "utf8") : null

    return {
        envLocalPath,
        restore(): RootEnvLocalRestoreResult {
            if (originalEnvLocal !== null) {
                if (
                    !existsSync(envLocalPath) ||
                    readFileSync(envLocalPath, "utf8") !== originalEnvLocal
                ) {
                    writeFileSync(envLocalPath, originalEnvLocal, "utf8")
                    return "restored"
                }
                return "unchanged"
            }

            if (!hadRootEnvLocal && existsSync(envLocalPath)) {
                unlinkSync(envLocalPath)
                return "removed"
            }

            return "unchanged"
        }
    }
}
