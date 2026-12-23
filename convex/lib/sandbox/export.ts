import type { GenericActionCtx } from "convex/server"
import { v } from "convex/values"
import { internal } from "../../_generated/api"
import type { DataModel } from "../../_generated/dataModel"
import { type ActionCtx, internalAction } from "../../_generated/server"
import { r2 } from "../../attachments"
import { readSandboxFile, runSandboxCommand } from "./api"
import {
    CODE_EXECUTION_ARTIFACT_STORAGE_ROOT,
    type CodeExecutionArtifact,
    type CodeExecutionArtifactError,
    MAX_CODE_EXECUTION_ARTIFACTS,
    MAX_CODE_EXECUTION_ARTIFACT_BYTES,
    MAX_CODE_EXECUTION_ARTIFACT_DEPTH,
    MAX_CODE_EXECUTION_ARTIFACT_SCAN_ENTRIES,
    MAX_CODE_EXECUTION_ARTIFACT_TOTAL_BYTES,
    buildCodeExecutionArtifactPublicUrl,
    detectCodeExecutionArtifactMediaType,
    sanitizeCodeExecutionArtifactFilename,
    sanitizeCodeExecutionArtifactStorageSegment
} from "./artifacts"

const LIST_TIMEOUT_MS = 10_000
const LIST_MAX_OUTPUT_CHARS = 200_000
const MAX_REPORTED_ERRORS = 20

// `find` never follows links, and the realpath check covers a swapped parent directory.
const LIST_SCRIPT = [
    '[ -d "$1" ] && [ "$(realpath -- "$1")" = "$1" ] || exit 0',
    `find "$1" -mindepth 1 -maxdepth ${MAX_CODE_EXECUTION_ARTIFACT_DEPTH + 1} -printf '%y/%s/%P\\0' | sort -z -t/ -k3 | head -z -n ${MAX_CODE_EXECUTION_ARTIFACT_SCAN_ENTRIES + 1}`,
    'find "$1" -depth -type d -empty -delete'
].join("\n")

type ArtifactCandidate = { path: string; size: number }
type ArtifactExport = {
    artifacts: CodeExecutionArtifact[]
    artifactErrors: CodeExecutionArtifactError[]
}

/** Splits a directory listing into files worth exporting and reasons the rest can't be. */
export const selectArtifactCandidates = (listing: string) => {
    const candidates: ArtifactCandidate[] = []
    const artifactErrors: CodeExecutionArtifactError[] = []
    const entries = listing.split("\0").filter(Boolean)

    for (const entry of entries.slice(0, MAX_CODE_EXECUTION_ARTIFACT_SCAN_ENTRIES)) {
        const [type, rawSize, ...segments] = entry.split("/")
        const path = segments.join("/")
        const size = Number(rawSize)

        if (type === "d") {
            if (segments.length > MAX_CODE_EXECUTION_ARTIFACT_DEPTH) {
                artifactErrors.push({
                    filename: path,
                    error: "Artifact directories may be nested at most three levels"
                })
            }
        } else if (type === "l") {
            artifactErrors.push({ filename: path, error: "Symbolic links cannot be exported" })
        } else if (type !== "f") {
            artifactErrors.push({ filename: path, error: "Only regular files can be exported" })
        } else if (size > MAX_CODE_EXECUTION_ARTIFACT_BYTES) {
            artifactErrors.push({
                filename: path,
                error: "Artifact exceeds the 15 MB per-file limit"
            })
        } else {
            candidates.push({ path, size })
        }
    }
    if (entries.length > MAX_CODE_EXECUTION_ARTIFACT_SCAN_ENTRIES) {
        artifactErrors.push({
            filename: "artifact directory",
            error: "Too many output-directory entries; only 100 are scanned"
        })
    }

    return { candidates, artifactErrors }
}

/**
 * `r2.store` hashes the file in JavaScript, which takes over ten seconds for a large one here. A
 * signed URL skips that, and it never leaves the server.
 */
const uploadArtifact = async (
    ctx: ActionCtx,
    {
        key,
        userId,
        bytes,
        mediaType
    }: { key: string; userId: string; bytes: Uint8Array<ArrayBuffer>; mediaType: string }
) => {
    const { url } = await r2.generateUploadUrl(key)
    const response = await fetch(url, {
        method: "PUT",
        headers: { "content-type": mediaType },
        body: bytes
    })
    if (!response.ok) throw new Error(`Failed to store artifact (${response.status})`)
    // Without an owner the file is missing from their Files page, exports, and account deletion.
    await r2.syncMetadata(ctx, key, { authorId: userId })
}

/** Its own function so that large files get their own memory instead of the chat turn's. */
export const exportArtifacts = internalAction({
    args: {
        sessionId: v.string(),
        directory: v.string(),
        userId: v.string(),
        candidates: v.array(v.object({ path: v.string(), size: v.number() }))
    },
    handler: async (ctx, { sessionId, directory, userId, candidates }): Promise<ArtifactExport> => {
        const artifacts: CodeExecutionArtifact[] = []
        const artifactErrors: CodeExecutionArtifactError[] = []
        let totalBytes = 0

        for (const { path, size } of candidates) {
            try {
                if (artifacts.length >= MAX_CODE_EXECUTION_ARTIFACTS) {
                    throw new Error("Only five artifacts can be exported per execution")
                }
                if (totalBytes + size > MAX_CODE_EXECUTION_ARTIFACT_TOTAL_BYTES) {
                    throw new Error("Artifacts exceed the 25 MB aggregate limit")
                }

                const bytes = await readSandboxFile(sessionId, `${directory}/${path}`, size)
                const filename = sanitizeCodeExecutionArtifactFilename(path)
                const mediaType = detectCodeExecutionArtifactMediaType(filename, bytes)
                if (!mediaType) throw new Error("Unsupported file type or invalid file signature")

                const key = `${CODE_EXECUTION_ARTIFACT_STORAGE_ROOT}/${userId}/${Date.now()}-${crypto.randomUUID()}-${sanitizeCodeExecutionArtifactStorageSegment(filename)}`
                await uploadArtifact(ctx, { key, userId, bytes, mediaType })
                const url = buildCodeExecutionArtifactPublicUrl(key, process.env.R2_PUBLIC_BASE_URL)
                artifacts.push({
                    key,
                    filename,
                    mediaType,
                    size: bytes.byteLength,
                    ...(url ? { url } : {})
                })
                totalBytes += bytes.byteLength
            } catch (error) {
                artifactErrors.push({
                    filename: path,
                    error: error instanceof Error ? error.message : "Failed to export artifact"
                })
            }
        }

        return { artifacts, artifactErrors }
    }
})

/**
 * Exports whatever a finished command left in its output directory, or removes the directory if it's
 * empty. A failure is reported beside the result, because the command itself has already run.
 */
export const exportSandboxArtifacts = async (
    ctx: Pick<GenericActionCtx<DataModel>, "runAction">,
    { sessionId, directory, userId }: { sessionId: string; directory: string; userId: string }
): Promise<ArtifactExport> => {
    try {
        const listing = await runSandboxCommand(sessionId, {
            command: "bash",
            args: ["-c", LIST_SCRIPT, "list-artifacts", directory],
            timeoutMs: LIST_TIMEOUT_MS,
            maxOutputChars: LIST_MAX_OUTPUT_CHARS
        })
        if (listing.exitCode !== 0 || listing.outputUnavailable)
            throw new Error("Failed to inspect generated artifacts")

        const { candidates, artifactErrors } = selectArtifactCandidates(listing.stdout)
        const exported: ArtifactExport =
            candidates.length > 0
                ? await ctx.runAction(internal.lib.sandbox.export.exportArtifacts, {
                      sessionId,
                      directory,
                      userId,
                      candidates
                  })
                : { artifacts: [], artifactErrors: [] }
        return {
            artifacts: exported.artifacts,
            artifactErrors: [...artifactErrors, ...exported.artifactErrors].slice(
                0,
                MAX_REPORTED_ERRORS
            )
        }
    } catch (error) {
        return {
            artifacts: [],
            artifactErrors: [
                {
                    filename: "artifact directory",
                    error:
                        error instanceof Error
                            ? error.message
                            : "Failed to inspect generated artifacts"
                }
            ]
        }
    }
}
