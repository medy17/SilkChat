import type { GenericActionCtx } from "convex/server"
import type { DataModel } from "../../_generated/dataModel"
import { r2 } from "../../attachments"
import { runSandboxCommand } from "./api"
import {
    type ArtifactSignature,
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
const INSPECT_TIMEOUT_MS = 30_000
const UPLOAD_TIMEOUT_MS = 60_000
const UPLOAD_URL_TTL_SECONDS = 120
const LIST_MAX_OUTPUT_CHARS = 200_000
const MAX_REPORTED_ERRORS = 20

// `find` never follows links, and the realpath check covers a swapped parent directory.
const LIST_SCRIPT = [
    '[ -d "$1" ] && [ "$(realpath -- "$1")" = "$1" ] || exit 0',
    `find "$1" -mindepth 1 -maxdepth ${MAX_CODE_EXECUTION_ARTIFACT_DEPTH + 1} -printf '%y/%s/%P\\0' | sort -z -t/ -k3 | head -z -n ${MAX_CODE_EXECUTION_ARTIFACT_SCAN_ENTRIES + 1}`,
    'find "$1" -depth -type d -empty -delete'
].join("\n")

// One line per file: its first 16 bytes, its last 4, and "text" if it's UTF-8 without null bytes.
const INSPECT_SCRIPT = [
    'for file in "$@"; do',
    '  head -c 16 -- "$file" | base64 -w 0; printf ,',
    '  tail -c 4 -- "$file" | base64 -w 0; printf ,',
    '  if [ "$(tr -d "\\000" < "$file" | wc -c)" = "$(wc -c < "$file")" ] && iconv -f UTF-8 -t UTF-8 < "$file" > /dev/null 2>&1; then printf text; fi',
    '  printf "\\n"',
    "done"
].join("\n")

// -g keeps curl from reading braces and brackets in a file name as a pattern.
const UPLOAD_SCRIPT =
    'curl -g -sS --fail -o /dev/null -T "$1" -H "Content-Type: $2" -H "If-None-Match: *" -- "$3"'

type ExportCtx = Pick<GenericActionCtx<DataModel>, "runAction" | "runMutation" | "runQuery">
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

const decodeBase64 = (value: string) =>
    Uint8Array.from(atob(value), (character) => character.charCodeAt(0))

const inspectArtifacts = async (
    sessionId: string,
    paths: string[]
): Promise<ArtifactSignature[]> => {
    const { exitCode, outputUnavailable, outputTruncated, stdout } = await runSandboxCommand(
        sessionId,
        {
            command: "bash",
            args: ["-c", INSPECT_SCRIPT, "inspect-artifacts", ...paths],
            timeoutMs: INSPECT_TIMEOUT_MS
        }
    )
    const rows = stdout.split("\n").slice(0, -1)
    if (exitCode !== 0 || outputUnavailable || outputTruncated || rows.length !== paths.length)
        throw new Error("Failed to inspect generated artifacts")
    return rows.map((row) => {
        const [head, tail, text] = row.split(",")
        return { head: decodeBase64(head), tail: decodeBase64(tail), isText: text === "text" }
    })
}

/**
 * The sandbox sends the file straight to storage. Its URL accepts one file of exactly this size and
 * type, once, so the code running there can't use it for anything else.
 */
const uploadArtifact = async (
    ctx: ExportCtx,
    {
        sessionId,
        path,
        ...upload
    }: {
        sessionId: string
        path: string
        key: string
        authorId: string
        contentLength: number
        contentType: string
    }
) => {
    const { url } = await r2.createDirectUpload(ctx, {
        ...upload,
        expiresIn: UPLOAD_URL_TTL_SECONDS,
        ifNoneMatch: "*"
    })
    const { exitCode, stderr } = await runSandboxCommand(sessionId, {
        command: "bash",
        args: ["-c", UPLOAD_SCRIPT, "upload-artifact", path, upload.contentType, url],
        timeoutMs: UPLOAD_TIMEOUT_MS
    })
    if (exitCode !== 0) {
        console.error("[sandbox] Artifact upload failed", { exitCode, stderr })
        throw new Error("Failed to store artifact, or it changed while it was being exported")
    }
    // Without an owner the file is missing from their Files page, exports, and account deletion.
    await r2.syncMetadata(ctx, upload.key, {
        authorId: upload.authorId,
        requireReservation: true
    })
}

const exportArtifacts = async (
    ctx: ExportCtx,
    {
        sessionId,
        directory,
        userId,
        candidates
    }: {
        sessionId: string
        directory: string
        userId: string
        candidates: ArtifactCandidate[]
    }
): Promise<ArtifactExport> => {
    const artifacts: CodeExecutionArtifact[] = []
    const artifactErrors: CodeExecutionArtifactError[] = []
    let totalBytes = 0
    const signatures = await inspectArtifacts(
        sessionId,
        candidates.map(({ path }) => `${directory}/${path}`)
    )

    for (const [index, { path, size }] of candidates.entries()) {
        try {
            if (artifacts.length >= MAX_CODE_EXECUTION_ARTIFACTS) {
                throw new Error("Only five artifacts can be exported per execution")
            }
            if (totalBytes + size > MAX_CODE_EXECUTION_ARTIFACT_TOTAL_BYTES) {
                throw new Error("Artifacts exceed the 25 MB aggregate limit")
            }

            const filename = sanitizeCodeExecutionArtifactFilename(path)
            const mediaType = detectCodeExecutionArtifactMediaType(filename, signatures[index])
            if (!mediaType) throw new Error("Unsupported file type or invalid file signature")

            const key = `${CODE_EXECUTION_ARTIFACT_STORAGE_ROOT}/${userId}/${Date.now()}-${crypto.randomUUID()}-${sanitizeCodeExecutionArtifactStorageSegment(filename)}`
            await uploadArtifact(ctx, {
                sessionId,
                path: `${directory}/${path}`,
                key,
                authorId: userId,
                contentLength: size,
                contentType: mediaType
            })
            const url = buildCodeExecutionArtifactPublicUrl(key, process.env.R2_PUBLIC_BASE_URL)
            artifacts.push({ key, filename, mediaType, size, ...(url ? { url } : {}) })
            totalBytes += size
        } catch (error) {
            artifactErrors.push({
                filename: path,
                error: error instanceof Error ? error.message : "Failed to export artifact"
            })
        }
    }

    return { artifacts, artifactErrors }
}

/**
 * Exports whatever a finished command left in its output directory, or removes the directory if it's
 * empty. A failure is reported beside the result, because the command itself has already run.
 */
export const exportSandboxArtifacts = async (
    ctx: ExportCtx,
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
                ? await exportArtifacts(ctx, {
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
