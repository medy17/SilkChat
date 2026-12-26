import { countryForTimeZone } from "@/lib/user-country"
import { describe, expect, it, onTestFinished, vi } from "vitest"

describe("countryForTimeZone", () => {
    it.each([
        ["Asia/Kuala_Lumpur", "MY"],
        ["Asia/Kuching", "MY"],
        ["Europe/London", "GB"],
        ["America/Los_Angeles", "US"],
        // The same zone under the name each engine generation prefers.
        ["Asia/Kolkata", "IN"],
        ["Asia/Calcutta", "IN"],
        ["US/Pacific", "US"],
        // Zones that also belong to countries that no longer exist.
        ["Europe/Berlin", "DE"],
        ["Asia/Riyadh", "SA"]
    ])("maps %s to %s", (timeZone, country) => {
        expect(countryForTimeZone(timeZone)).toBe(country)
    })

    it("doesn't need the browser to know a country's time zones", async () => {
        const { prototype } = Intl.Locale
        for (const key of ["getTimeZones", "timeZones"]) {
            const original = Object.getOwnPropertyDescriptor(prototype, key)
            if (!original) continue
            Reflect.deleteProperty(prototype, key)
            onTestFinished(() => void Object.defineProperty(prototype, key, original))
        }
        vi.resetModules()
        const fresh = await import("@/lib/user-country")
        expect(fresh.countryForTimeZone("Europe/Amsterdam")).toBe("NL")
    })

    it.each(["UTC", "Etc/GMT+8", "Not/AZone"])("finds no country for %s", (timeZone) => {
        expect(countryForTimeZone(timeZone)).toBeUndefined()
    })
})
