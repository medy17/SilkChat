import { getPandaGreeting, getPandaMoments } from "@/lib/panda-calendar"
import { describe, expect, it } from "vitest"

const FIRST_ROLLS = { moment: 0, greeting: 0, minor: 0 }

const on = (
    date: string,
    {
        country,
        joinedAt,
        name = "Ahmed",
        rolls = FIRST_ROLLS,
        showsCommemorativeDays = true
    }: {
        country?: string
        joinedAt?: Date
        name?: string | null
        rolls?: typeof FIRST_ROLLS
        showsCommemorativeDays?: boolean
    } = {}
) =>
    getPandaGreeting(
        getPandaMoments({
            date: new Date(date.includes("T") ? date : `${date}T12:00`),
            country,
            joinedAt
        }),
        { name, rolls, showsCommemorativeDays }
    )

describe("panda calendar", () => {
    it("has nothing to say on an ordinary day", () => {
        expect(on("2027-08-18")).toBeNull()
    })

    it("reads naturally with and without a name", () => {
        expect(on("2027-12-25", { name: "$& Co" })?.text).toBe("Merry Christmas, $& Co.")
        expect(on("2027-12-25", { name: null })?.text).toBe("Merry Christmas.")
        expect(on("2027-04-20", { name: null })?.text).toBe("What even is up?")
    })

    it.each([
        ["2027-03-09", "Eid Mubarak, Ahmed."],
        ["2028-02-28", "Eid Mubarak, Ahmed."],
        ["2027-05-16", "Eid Mubarak, Ahmed."],
        ["2027-02-08", "Ramadan Mubarak, Ahmed."],
        ["2027-03-21", "Nowruz Mubarak, Ahmed."],
        ["2027-03-28", "Happy Easter, Ahmed."],
        ["2027-02-06", "Happy Lunar New Year, Ahmed."],
        ["2029-03-01", "Happy Holi, Ahmed."],
        ["2027-10-29", "Happy Diwali, Ahmed."]
    ])("finds the holiday that moves to %s", (date, text) => {
        expect(on(date)?.text).toBe(text)
    })

    it("starts Jewish holidays the evening before", () => {
        expect(on("2027-04-21T12:00")?.text).toBe("Did I say anything weird yesterday, Ahmed?")
        expect(on("2027-04-21T18:00")?.text).toBe("Happy Passover, Ahmed.")
        expect(on("2028-12-12T12:00")).toBeNull()
        expect(on("2028-12-12T18:00")?.text).toBe("Happy Hanukkah, Ahmed.")
        expect(on("2028-12-20T12:00")?.text).toBe("Happy Hanukkah, Ahmed.")
        expect(on("2028-12-20T18:00")).toBeNull()
    })

    it("keeps national days to their own country", () => {
        expect(on("2027-07-04", { country: "US" })?.text).toBe("Happy Fourth, Ahmed.")
        expect(on("2027-07-04", { country: "GB" })?.text).toBe("They'll be back, Ahmed.")
        expect(on("2027-07-04", { country: "FR" })).toBeNull()
        expect(on("2027-11-25", { country: "US" })?.text).toBe("Happy Thanksgiving, Ahmed.")
        expect(on("2027-10-11", { country: "CA" })?.text).toBe("Happy Thanksgiving, Ahmed.")
    })

    it("moves King's Day off a Sunday", () => {
        expect(on("2027-04-27", { country: "NL" })?.text).toBe("Happy King's Day, Ahmed.")
        expect(on("2031-04-26", { country: "NL" })?.text).toBe("Happy King's Day, Ahmed.")
        expect(on("2031-04-27", { country: "NL" })).toBeNull()
    })

    it("lets a holiday beat a joke, and shares the day between holidays", () => {
        // Eid al-Adha and Revenge of the Fifth.
        expect(on("2028-05-05")?.text).toBe("Eid Mubarak, Ahmed.")
        const texts = [0, 0.99].map(
            (moment) => on("2027-12-25", { rolls: { ...FIRST_ROLLS, moment } })?.text
        )
        expect(texts).toEqual(["Merry Christmas, Ahmed.", "Happy Hanukkah, Ahmed."])
    })

    it("lets remembrance beat everything, and never turns it into a joke", () => {
        expect(on("2027-05-04", { country: "US" })?.text).toBe("Use the prompt, Ahmed.")
        expect(on("2027-05-04", { country: "NL" })).toEqual({
            text: "Hello, Ahmed.",
            note: "Today is Remembrance Day.",
            look: "solemn",
            costume: "candle"
        })
        expect(on("2027-05-04", { country: "NL", showsCommemorativeDays: false })).toBeNull()
        expect(on("2027-05-04", { country: "IL" })).toBeNull()
    })

    it("hides commemorative days, but not holidays, when they are turned off", () => {
        const off = { country: "US", showsCommemorativeDays: false }
        expect(on("2027-01-27", off)).toBeNull()
        expect(on("2027-06-28", off)).toBeNull()
        expect(on("2027-01-18", off)).toBeNull()
        expect(on("2027-01-18", { country: "US" })?.text).toBe("Happy MLK Day, Ahmed.")
        expect(on("2027-12-25", off)?.text).toBe("Merry Christmas, Ahmed.")
    })

    it("leaves minor days out of half of new chats", () => {
        expect(on("2027-05-25", { rolls: { ...FIRST_ROLLS, minor: 0.4 } })).not.toBeNull()
        expect(on("2027-05-25", { rolls: { ...FIRST_ROLLS, minor: 0.6 } })).toBeNull()
    })

    it("marks each year since someone joined, and not the day they did", () => {
        const joinedAt = new Date("2025-08-18T23:30")
        expect(on("2025-08-18", { joinedAt })).toBeNull()
        expect(on("2026-08-18", { joinedAt })?.text).toBe("One year together, Ahmed.")
        expect(on("2027-08-18", { joinedAt })?.text).toBe("Two years together, Ahmed.")
    })
})
