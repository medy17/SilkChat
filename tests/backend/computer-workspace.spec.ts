import { beforeEach, describe, expect, it, vi } from "vitest"

const { sandboxGet, sandboxCreate, driveGet, driveGetOrCreate, getUserIdentity } = vi.hoisted(
    () => ({
        sandboxGet: vi.fn(),
        sandboxCreate: vi.fn(),
        driveGet: vi.fn(),
        driveGetOrCreate: vi.fn(),
        getUserIdentity: vi.fn()
    })
)

vi.mock("@vercel/sandbox", () => ({
    Sandbox: { get: sandboxGet, create: sandboxCreate },
    Drive: { get: driveGet, getOrCreate: driveGetOrCreate }
}))

vi.mock("../../convex/_generated/server", () => ({
    action: (config: unknown) => config,
    internalAction: (config: unknown) => config
}))

vi.mock("../../convex/_generated/api", () => {
    const reference = (path: string): unknown =>
        new Proxy(
            {},
            {
                get: (_target, key) =>
                    key === "toString" || key === Symbol.toPrimitive
                        ? () => path
                        : reference(path ? `${path}.${String(key)}` : String(key))
            }
        )
    return { internal: reference(""), api: reference("") }
})

vi.mock("../../convex/auth", () => ({
    authComponent: {
        adapter: () => () => ({ findOne: async () => null })
    }
}))
vi.mock("../../convex/lib/account_deletion_gate", () => ({
    assertAccountNotDeletingForAction: vi.fn()
}))
vi.mock("../../convex/lib/identity", () => ({ getUserIdentity }))
vi.mock("../../convex/lib/encryption", () => ({ decryptKey: vi.fn(async () => "secret") }))
vi.mock("../../convex/lib/tools/code_execution_node", () => ({
    collectCommandOutput: vi.fn(),
    exportSandboxArtifacts: vi.fn(),
    getVercelSandboxCredentials: () => ({ teamId: "team", projectId: "project", token: "token" })
}))

import {
    type ListComputerDirectoryResult,
    type ReadComputerFileResult,
    listComputerDirectory,
    readComputerFile
} from "../../convex/computers_node"
import {
    COMPUTER_DOWNLOAD_MAX_BYTES,
    COMPUTER_TEXT_PREVIEW_MAX_BYTES,
    decodeUtf8WorkspaceText,
    detectBinaryPreviewMediaType,
    isRealPathWithinWorkspace,
    resolveComputerWorkspacePath,
    sortAndCapWorkspaceEntries
} from "../../convex/lib/computer_workspace"

type Handler<T> = { handler: (ctx: unknown, args: unknown) => Promise<T> }

const callListDir = (ctx: unknown, args: { path?: string; wake?: boolean } = {}) =>
    (listComputerDirectory as unknown as Handler<ListComputerDirectoryResult>).handler(ctx, args)

const callReadFile = (
    ctx: unknown,
    args: { path: string; mode?: "preview" | "download"; wake?: boolean }
) => (readComputerFile as unknown as Handler<ReadComputerFileResult>).handler(ctx, args)

const createStat = (kind: "file" | "dir" | "symlink", size = 12) => ({
    size,
    isFile: () => kind === "file",
    isDirectory: () => kind === "dir",
    isSymbolicLink: () => kind === "symlink"
})

const createDirent = (name: string, kind: "file" | "dir" | "symlink") => ({
    name,
    isFile: () => kind === "file",
    isDirectory: () => kind === "dir",
    isSymbolicLink: () => kind === "symlink"
})

const createStream = (chunks: Buffer[]) =>
    (async function* () {
        for (const chunk of chunks) yield chunk
    })()

describe("computer workspace helpers", () => {
    it("resolves workspace-relative and workspace-absolute paths and rejects traversal", () => {
        expect(resolveComputerWorkspacePath()).toEqual({
            absolutePath: "/vercel/workspace",
            relativePath: "",
            isRoot: true
        })
        expect(resolveComputerWorkspacePath("reports/q1.csv")).toEqual({
            absolutePath: "/vercel/workspace/reports/q1.csv",
            relativePath: "reports/q1.csv",
            isRoot: false
        })
        expect(resolveComputerWorkspacePath("/vercel/workspace/src/../README.md")).toEqual({
            absolutePath: "/vercel/workspace/README.md",
            relativePath: "README.md",
            isRoot: false
        })

        expect(resolveComputerWorkspacePath("../etc/passwd")).toBeNull()
        expect(resolveComputerWorkspacePath("/etc/passwd")).toBeNull()
        expect(resolveComputerWorkspacePath("/vercel/workspace-other/file.txt")).toBeNull()
        expect(resolveComputerWorkspacePath("bad\0name.txt")).toBeNull()
    })

    it("enforces symlink-resolved realpath workspace boundaries", () => {
        expect(
            isRealPathWithinWorkspace("/vercel/workspace", "/vercel/workspace", { allowRoot: true })
        ).toBe(true)
        expect(
            isRealPathWithinWorkspace("/vercel/workspace", "/vercel/workspace", {
                allowRoot: false
            })
        ).toBe(false)
        expect(
            isRealPathWithinWorkspace("/vercel/workspace/a/b.txt", "/vercel/workspace", {
                allowRoot: false
            })
        ).toBe(true)
        expect(
            isRealPathWithinWorkspace("/vercel/workspace-evil/a.txt", "/vercel/workspace", {
                allowRoot: false
            })
        ).toBe(false)
        expect(
            isRealPathWithinWorkspace("/etc/passwd", "/vercel/workspace", { allowRoot: true })
        ).toBe(false)
    })

    it("sorts directories before files and caps entry count", () => {
        const result = sortAndCapWorkspaceEntries(
            [
                { name: "z.txt", path: "z.txt", kind: "file" },
                { name: "src", path: "src", kind: "directory" },
                { name: "a.txt", path: "a.txt", kind: "file" },
                { name: "docs", path: "docs", kind: "directory" }
            ],
            3
        )
        expect(result.truncated).toBe(true)
        expect(result.entries.map((entry) => entry.name)).toEqual(["docs", "src", "a.txt"])
    })

    it("decodes truncated multi-byte UTF-8 text and rejects binary payloads", () => {
        const euroBytes = Buffer.from("hello €", "utf8")
        // Cut right in the middle of the 3-byte € sequence
        const cutBytes = euroBytes.subarray(0, euroBytes.length - 1)
        expect(decodeUtf8WorkspaceText(cutBytes, { truncated: false })).toBeNull()
        expect(decodeUtf8WorkspaceText(cutBytes, { truncated: true })).toBe("hello ")

        const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
        expect(decodeUtf8WorkspaceText(pngHeader)).toBeNull()
        expect(detectBinaryPreviewMediaType(pngHeader)).toBe("image/png")
    })
})

describe("computer workspace actions", () => {
    const record = {
        _id: "computer-1",
        userId: "user-1",
        sandboxName: "sandbox-1",
        driveName: "drive-1",
        status: "ready",
        sessionState: "running"
    }

    const createCtx = (beginResult: Record<string, unknown>) => ({
        auth: {},
        scheduler: { cancel: vi.fn(async () => undefined) },
        runMutation: vi.fn(async (ref: unknown) => {
            if (String(ref).endsWith("beginComputerExecution")) return beginResult
            return true
        }),
        runQuery: vi.fn(async () => [])
    })

    beforeEach(() => {
        vi.clearAllMocks()
        getUserIdentity.mockResolvedValue({ id: "user-1", authId: "auth-1" })
    })

    it("rejects unauthenticated reads", async () => {
        getUserIdentity.mockResolvedValue({ error: "Unauthorized" })
        await expect(callListDir(createCtx({ ok: false, reason: "asleep" }))).rejects.toThrow(
            "Unauthorized"
        )
        await expect(
            callReadFile(createCtx({ ok: false, reason: "asleep" }), { path: "notes.md" })
        ).rejects.toThrow("Unauthorized")
    })

    it("does not wake a sleeping computer when browsing without wake=true", async () => {
        const ctx = createCtx({ ok: false, reason: "asleep" })
        const result = await callListDir(ctx, { path: "" })

        expect(result).toEqual({ status: "asleep" })
        expect(sandboxGet).not.toHaveBeenCalled()
        expect(sandboxCreate).not.toHaveBeenCalled()
        expect(ctx.runMutation).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ allowWake: false })
        )
    })

    it("returns asleep without reading when the session stopped after the last status update", async () => {
        const ctx = createCtx({ ok: true, mode: "join", record })
        sandboxGet.mockResolvedValueOnce({ status: "stopped" })
        expect(await callListDir(ctx)).toEqual({ status: "asleep" })
        expect(sandboxGet).toHaveBeenCalledWith(expect.objectContaining({ resume: false }))
        expect(sandboxCreate).not.toHaveBeenCalled()
    })

    it("lists regular files and directories while omitting symlinks", async () => {
        const ctx = createCtx({ ok: true, mode: "join", record })
        sandboxGet.mockResolvedValue({
            status: "running",
            fs: {
                lstat: vi.fn(async () => createStat("dir")),
                realpath: vi.fn(async (p: string) => p),
                readdir: vi.fn(async () => [
                    createDirent("leak", "symlink"),
                    createDirent("report.md", "file"),
                    createDirent("data", "dir")
                ])
            }
        })

        const result = await callListDir(ctx, { path: "" })
        expect(result).toEqual({
            status: "ready",
            path: "",
            truncated: false,
            entries: [
                { name: "data", path: "data", kind: "directory" },
                { name: "report.md", path: "report.md", kind: "file" }
            ]
        })
    })

    it("blocks reading symlinks and files whose realpath escapes the workspace", async () => {
        const ctx = createCtx({ ok: true, mode: "join", record })

        // Direct symlink
        sandboxGet.mockResolvedValueOnce({
            status: "running",
            fs: {
                lstat: vi.fn(async () => createStat("symlink")),
                realpath: vi.fn(async () => "/etc/passwd")
            }
        })
        expect(await callReadFile(ctx, { path: "secret-link" })).toEqual({
            status: "error",
            message: "Symbolic links cannot be read"
        })

        // Regular file reached via an ancestor symlink escaping workspace
        sandboxGet.mockResolvedValueOnce({
            status: "running",
            fs: {
                lstat: vi.fn(async () => createStat("file", 32)),
                realpath: vi.fn(async (p: string) =>
                    p === "/vercel/workspace" ? "/vercel/workspace" : "/etc/hosts"
                )
            }
        })
        expect(await callReadFile(ctx, { path: "linked-dir/hosts" })).toEqual({
            status: "error",
            message: "File resolves outside the workspace"
        })
    })

    it("truncates oversized text previews and enforces the download byte limit", async () => {
        const ctx = createCtx({ ok: true, mode: "join", record })
        const bigChunk = Buffer.alloc(COMPUTER_TEXT_PREVIEW_MAX_BYTES + 1024, "a")

        sandboxGet.mockResolvedValueOnce({
            status: "running",
            fs: {
                lstat: vi.fn(async () => createStat("file", bigChunk.byteLength)),
                realpath: vi.fn(async (p: string) => p)
            },
            readFile: vi.fn(async () => createStream([bigChunk]))
        })

        const preview = await callReadFile(ctx, { path: "large.log", mode: "preview" })
        expect(preview).toMatchObject({
            status: "ready",
            encoding: "utf8",
            truncated: true,
            previewable: true,
            downloadable: true
        })
        if (preview.status === "ready") {
            expect(preview.content?.length).toBe(COMPUTER_TEXT_PREVIEW_MAX_BYTES)
        }

        sandboxGet.mockResolvedValueOnce({
            status: "running",
            fs: {
                lstat: vi.fn(async () => createStat("file", COMPUTER_DOWNLOAD_MAX_BYTES + 1)),
                realpath: vi.fn(async (p: string) => p)
            },
            readFile: vi.fn()
        })

        const download = await callReadFile(ctx, { path: "huge.bin", mode: "download" })
        expect(download).toMatchObject({
            status: "too_large",
            maxBytes: COMPUTER_DOWNLOAD_MAX_BYTES
        })
    })
})
