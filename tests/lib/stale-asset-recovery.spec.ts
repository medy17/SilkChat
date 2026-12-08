// @vitest-environment jsdom

import { isStaleAssetError, shouldReloadForStaleAsset } from "@/lib/stale-asset-recovery"
import { afterEach, describe, expect, it, vi } from "vitest"

// A reload under way is remembered until the page is gone, so each test starts a fresh page.
const loadRecovery = async () => {
    vi.resetModules()
    return import("@/lib/stale-asset-recovery")
}

const missingChunk = () => new TypeError("Failed to fetch dynamically imported module")

const dispatchPreloadError = () => {
    const event = new Event("vite:preloadError", { cancelable: true }) as Event & {
        payload?: unknown
    }
    event.payload = missingChunk()
    window.dispatchEvent(event)
    return event
}

describe("isStaleAssetError", () => {
    it("matches dynamic import fetch failures", () => {
        expect(
            isStaleAssetError(new TypeError("Failed to fetch dynamically imported module"))
        ).toBe(true)
    })

    it("ignores unrelated errors", () => {
        expect(isStaleAssetError(new Error("Network timeout"))).toBe(false)
    })
})

describe("shouldReloadForStaleAsset", () => {
    it("allows a reload once within the cooldown window", () => {
        const storage = new Map<string, string>()
        const adapter = {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => {
                storage.set(key, value)
            }
        }

        expect(shouldReloadForStaleAsset(adapter, 1_000)).toBe(true)
        expect(shouldReloadForStaleAsset(adapter, 1_500)).toBe(false)
        expect(shouldReloadForStaleAsset(adapter, 62_000)).toBe(true)
    })
})

describe("installStaleAssetRecovery", () => {
    afterEach(() => {
        window.sessionStorage.clear()
        vi.restoreAllMocks()
    })

    it("reloads once for stale preload errors", async () => {
        const { installStaleAssetRecovery } = await loadRecovery()
        const reload = vi.fn()
        const cleanup = installStaleAssetRecovery({ reload, now: () => 5_000 })

        const event = dispatchPreloadError()
        dispatchPreloadError()
        cleanup()

        expect(reload).toHaveBeenCalledTimes(1)
        expect(event.defaultPrevented).toBe(true)
    })

    it("reloads once for stale unhandled import failures", async () => {
        const { installStaleAssetRecovery } = await loadRecovery()
        const reload = vi.fn()
        const cleanup = installStaleAssetRecovery({ reload, now: () => 8_000 })

        const event = new PromiseRejectionEvent("unhandledrejection", {
            cancelable: true,
            promise: new Promise(() => {}),
            reason: new TypeError("Importing a module script failed")
        })

        window.dispatchEvent(event)

        cleanup()

        expect(reload).toHaveBeenCalledTimes(1)
        expect(event.defaultPrevented).toBe(true)
    })

    it("lets the error through when the page has just reloaded for one", async () => {
        const firstPage = await loadRecovery()
        firstPage.reloadForStaleAsset(missingChunk(), { reload: vi.fn(), now: () => 5_000 })

        const { installStaleAssetRecovery } = await loadRecovery()
        const reload = vi.fn()
        const cleanup = installStaleAssetRecovery({ reload, now: () => 6_000 })
        const event = dispatchPreloadError()
        cleanup()

        expect(reload).not.toHaveBeenCalled()
        expect(event.defaultPrevented).toBe(false)
    })

    it("ignores a failed background preload, then reloads once the asset is needed", async () => {
        const { installStaleAssetRecovery, runBackgroundPreload } = await loadRecovery()
        const reload = vi.fn()
        const cleanup = installStaleAssetRecovery({ reload, now: () => 5_000 })

        await expect(
            runBackgroundPreload(async () => {
                dispatchPreloadError()
                throw missingChunk()
            })
        ).rejects.toThrow()
        expect(reload).not.toHaveBeenCalled()

        dispatchPreloadError()
        cleanup()
        expect(reload).toHaveBeenCalledTimes(1)
    })
})
