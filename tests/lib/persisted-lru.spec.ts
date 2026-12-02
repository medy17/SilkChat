// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest"

import { createPersistedLru } from "@/lib/persisted-lru"

const KEY = "test:persisted-lru"
const STORAGE_KEY = `CVX_DISK_CACHE:${KEY}`
const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === "string")

describe("createPersistedLru", () => {
    beforeEach(() => {
        localStorage.clear()
    })

    it("survives a reload and evicts the least recently used entry", () => {
        const cache = createPersistedLru(KEY, 2, isStringArray)
        cache.set("a", ["1"])
        cache.set("b", ["2"])
        cache.get("a")
        cache.set("c", ["3"])

        const reloaded = createPersistedLru(KEY, 2, isStringArray)
        expect(reloaded.get("b")).toBeUndefined()
        expect(reloaded.get("a")).toEqual(["1"])
        expect(reloaded.get("c")).toEqual(["3"])
    })

    it("forgets entries held in memory once sign-out clears the disk cache", () => {
        const cache = createPersistedLru(KEY, 10, isStringArray)
        cache.set("prompt", ["tags"])
        localStorage.removeItem(STORAGE_KEY)
        expect(cache.get("prompt")).toBeUndefined()
        cache.set("next", ["tags"])
        expect(cache.get("next")).toEqual(["tags"])
    })

    it("ignores corrupt storage and entries of the wrong shape", () => {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify([
                ["ok", ["x"]],
                ["bad", 5],
                [7, ["y"]]
            ])
        )
        const cache = createPersistedLru(KEY, 10, isStringArray)
        expect(cache.get("ok")).toEqual(["x"])
        expect(cache.get("bad")).toBeUndefined()

        localStorage.setItem(STORAGE_KEY, "{not json")
        const fresh = createPersistedLru(KEY, 10, isStringArray)
        expect(fresh.get("ok")).toBeUndefined()
        fresh.set("ok", ["z"])
        expect(fresh.get("ok")).toEqual(["z"])
    })
})
