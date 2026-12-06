import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createRootEnvLocalGuard } from "../../scripts/lib/root-env-local.ts"
import {
    DEV_HOTKEYS,
    createLineCollector,
    formatServiceLogLine,
    getHotkeyAction,
    getHotkeyHelpLines,
    stopChild,
    waitForHttpReady
} from "../../scripts/run-cloud-dev-app.ts"

describe("development runner controls", () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it("maps the required controls to single-key actions", () => {
        expect(
            Object.fromEntries(DEV_HOTKEYS.map(({ key, action }) => [key, action]))
        ).toMatchObject({
            b: "syncBackend",
            f: "restartFrontend",
            i: "restartOptimizer",
            c: "purgeOptimizerCache",
            t: "restartTunnel"
        })
        expect(getHotkeyAction("F")).toBe("restartFrontend")
        expect(getHotkeyAction("x")).toBeNull()
    })

    it("packs the controls within the available terminal width", () => {
        const lines = getHotkeyHelpLines(52)

        expect(lines.length).toBeGreaterThan(1)
        expect(lines.every((line) => line.length <= 52)).toBe(true)
        expect(lines.join(" ")).toContain("[c] Bust Optimiser Cache")
        expect(lines.at(-1)).toContain("[q] Quit")
    })

    it("wraps previously bare child traces with their service and severity", () => {
        expect(
            formatServiceLogLine(
                "tunnel",
                "2026-08-04T19:06:53Z ERR Failed to refresh DNS local resolver"
            )
        ).toBe("[tunnel:error] Failed to refresh DNS local resolver")
        expect(
            formatServiceLogLine("optimiser", "[local-image-optimizer] GET transform 200 HIT")
        ).toBe("[optimiser] GET transform 200 HIT")
        expect(formatServiceLogLine("frontend", "    at render (app.ts:10:2)", "stderr")).toBe(
            "[frontend:error]     at render (app.ts:10:2)"
        )
    })

    it("classifies Convex backend stderr output instead of tagging progress as errors", () => {
        expect(
            formatServiceLogLine(
                "backend",
                "✔ Provisioned a dev deployment and saved its:",
                "stderr"
            )
        ).toBe("[backend] ✔ Provisioned a dev deployment and saved its:")
        expect(formatServiceLogLine("backend", "- Preparing Convex functions...", "stderr")).toBe(
            "[backend] - Preparing Convex functions..."
        )
        expect(formatServiceLogLine("backend", "", "stderr")).toBe("[backend]")
        expect(formatServiceLogLine("backend", "esbuild warning: Unused variable", "stderr")).toBe(
            "[backend:warn] esbuild warning: Unused variable"
        )
        expect(formatServiceLogLine("backend", "✖ Bundling failed", "stderr")).toBe(
            "[backend:error] ✖ Bundling failed"
        )
        expect(
            formatServiceLogLine("backend", "Missing CLOUD_DEV_CONVEX_DEPLOYMENT.", "stderr")
        ).toBe("[backend:error] Missing CLOUD_DEV_CONVEX_DEPLOYMENT.")
        expect(
            formatServiceLogLine(
                "backend",
                "\u001B[31m✖\u001B[39m Schema validation failed",
                "stderr"
            )
        ).toBe("[backend:error] \u001B[31m✖\u001B[39m Schema validation failed")
    })

    it("preserves partial trace lines across output chunks", () => {
        const lines: string[] = []
        const collector = createLineCollector((line) => lines.push(line))

        collector.push("first line\nsecond")
        collector.push(" line\nthird")
        collector.flush()

        expect(lines).toEqual(["first line", "second line", "third"])
    })

    it("streams Bun subprocess byte chunks as terminal lines", () => {
        const lines: string[] = []
        const collector = createLineCollector((line) => lines.push(line))
        const encoder = new TextEncoder()

        collector.push(encoder.encode("frontend ready\noptim"))
        expect(lines).toEqual(["frontend ready"])

        collector.push(encoder.encode("iser ready\n"))
        collector.flush()
        expect(lines).toEqual(["frontend ready", "optimiser ready"])
    })

    it("finishes shutdown after force-stopping an unresponsive child", async () => {
        vi.useFakeTimers()
        const child = {
            exitCode: null as number | null,
            exited: new Promise<number>(() => {}),
            kill: vi.fn<(signal?: NodeJS.Signals | number) => void>()
        }

        const stopped = stopChild(child, 100)
        await vi.advanceTimersByTimeAsync(100)
        await stopped

        expect(child.kill).toHaveBeenNthCalledWith(1, "SIGTERM")
        expect(child.kill).toHaveBeenNthCalledWith(2, "SIGKILL")
    })

    it("waits through a transient connection failure until a service is ready", async () => {
        const fetchMock = vi
            .fn()
            .mockRejectedValueOnce(new Error("connection refused"))
            .mockResolvedValueOnce(new Response(null, { status: 200 }))

        await waitForHttpReady("http://127.0.0.1:43177/health", {
            intervalMs: 0,
            fetchImpl: fetchMock
        })

        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it("restores or removes root .env.local after Convex CLI writes to it", () => {
        const tempDir = mkdtempSync(path.join(os.tmpdir(), "silkchat-env-guard-"))
        const envLocalPath = path.join(tempDir, ".env.local")

        try {
            const absentGuard = createRootEnvLocalGuard(tempDir)
            writeFileSync(envLocalPath, "VITE_CONVEX_URL=https://temp.convex.cloud\n", "utf8")
            expect(absentGuard.restore()).toBe("removed")
            expect(existsSync(envLocalPath)).toBe(false)
            expect(absentGuard.restore()).toBe("unchanged")

            writeFileSync(envLocalPath, "VITE_CUSTOM=keep\n", "utf8")
            const presentGuard = createRootEnvLocalGuard(tempDir)
            writeFileSync(
                envLocalPath,
                "VITE_CONVEX_URL=https://overwritten.convex.cloud\n",
                "utf8"
            )
            expect(presentGuard.restore()).toBe("restored")
            expect(readFileSync(envLocalPath, "utf8")).toBe("VITE_CUSTOM=keep\n")

            unlinkSync(envLocalPath)
            expect(presentGuard.restore()).toBe("restored")
            expect(readFileSync(envLocalPath, "utf8")).toBe("VITE_CUSTOM=keep\n")
            expect(presentGuard.restore()).toBe("unchanged")
        } finally {
            rmSync(tempDir, { recursive: true, force: true })
        }
    })
})
