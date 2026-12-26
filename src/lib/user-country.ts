// The user's country, read from the device's time zone. It needs no IP lookup and no
// permission, and unlike the browser language it follows where the device is set up.

import { TIME_ZONES_BY_COUNTRY } from "@/lib/time-zone-countries"

let countriesByTimeZone: Map<string, string> | undefined

const getCountriesByTimeZone = () => {
    countriesByTimeZone ??= new Map(
        Object.entries(TIME_ZONES_BY_COUNTRY).flatMap(([country, timeZones]) =>
            timeZones.map((timeZone) => [timeZone, country] as const)
        )
    )
    return countriesByTimeZone
}

const canonicalTimeZone = (timeZone: string) => {
    try {
        return new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone
    } catch {
        return undefined
    }
}

export const countryForTimeZone = (timeZone: string): string | undefined => {
    const countries = getCountriesByTimeZone()
    // Old aliases such as US/Pacific are only found under the name they stand for.
    return countries.get(timeZone) ?? countries.get(canonicalTimeZone(timeZone) ?? "")
}

let userCountry: string | undefined | null = null

export const getUserCountry = () => {
    if (userCountry === null) {
        try {
            userCountry = countryForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
        } catch {
            userCountry = undefined
        }
    }
    return userCountry
}
