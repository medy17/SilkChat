interface SilkChatBunImage {
    metadata(): Promise<{ width: number; height: number; format: string }>
    resize(width: number): SilkChatBunImage
    avif(options?: { quality?: number }): SilkChatBunImage
    webp(options?: { quality?: number }): SilkChatBunImage
    png(): SilkChatBunImage
    jpeg(options?: { quality?: number }): SilkChatBunImage
    bytes(): Promise<Uint8Array>
    write(path: string): Promise<unknown>
}

type SilkChatBunStdioOption = "inherit" | "ignore" | "pipe"

interface SilkChatBunSubprocess<
    TStdout extends SilkChatBunStdioOption = SilkChatBunStdioOption,
    TStderr extends SilkChatBunStdioOption = SilkChatBunStdioOption
> {
    readonly exitCode: number | null
    readonly exited: Promise<number>
    readonly stdout: TStdout extends "pipe" ? ReadableStream<Uint8Array> : undefined
    readonly stderr: TStderr extends "pipe" ? ReadableStream<Uint8Array> : undefined
    kill(signal?: NodeJS.Signals | number): void
}

interface SilkChatBunSpawnOptions<
    TStdout extends SilkChatBunStdioOption = SilkChatBunStdioOption,
    TStderr extends SilkChatBunStdioOption = SilkChatBunStdioOption
> {
    stdin?: SilkChatBunStdioOption
    stdout?: TStdout
    stderr?: TStderr
    env?: Record<string, string | undefined>
    cwd?: string
    onExit?: (
        subprocess: SilkChatBunSubprocess<TStdout, TStderr>,
        exitCode: number | null,
        signalCode: NodeJS.Signals | number | null,
        error?: Error
    ) => void
}

interface SilkChatBunSyncSubprocess {
    readonly exitCode: number
    readonly stdout: Buffer
    readonly stderr: Buffer
}

interface SilkChatBunBuildPlugin {
    name: string
    setup(build: {
        onResolve(
            options: { filter: RegExp; namespace?: string },
            callback: (args: { path: string }) => { path: string; namespace?: string }
        ): void
        onLoad(
            options: { filter: RegExp; namespace?: string },
            callback: (args: { path: string }) => { contents: string; loader: string }
        ): void
    }): void
}

interface SilkChatBunBuildOutput {
    readonly success: boolean
    readonly logs: ReadonlyArray<unknown>
    readonly outputs: ReadonlyArray<{
        readonly path: string
        text(): Promise<string>
    }>
    readonly metafile?: {
        readonly inputs: Record<string, unknown>
    }
}

declare namespace Bun {
    const Image: {
        new (input: string | Uint8Array | Blob): SilkChatBunImage
    }

    function file(path: string): {
        exists(): Promise<boolean>
        text(): Promise<string>
        image(): SilkChatBunImage
    }

    function write(destination: string, input: string | Uint8Array | ArrayBuffer): Promise<number>

    function serve(options: {
        hostname: string
        port: number
        idleTimeout?: number
        maxRequestBodySize?: number
        fetch(request: Request): Response | Promise<Response>
    }): {
        readonly url: URL
        stop(): void
    }

    function spawn<
        TStdout extends SilkChatBunStdioOption = "ignore",
        TStderr extends SilkChatBunStdioOption = "ignore"
    >(
        cmd: string[],
        options?: SilkChatBunSpawnOptions<TStdout, TStderr>
    ): SilkChatBunSubprocess<TStdout, TStderr>

    function spawnSync(
        cmd: string[],
        options?: {
            stdin?: SilkChatBunStdioOption
            stdout?: SilkChatBunStdioOption
            stderr?: SilkChatBunStdioOption
            env?: Record<string, string | undefined>
            cwd?: string
        }
    ): SilkChatBunSyncSubprocess

    function build(options: {
        entrypoints: string[]
        naming?: string
        target?: "browser" | "bun" | "node"
        format?: "esm" | "cjs" | "iife"
        minify?: boolean
        metafile?: boolean
        define?: Record<string, string>
        plugins?: SilkChatBunBuildPlugin[]
    }): Promise<SilkChatBunBuildOutput>
}
