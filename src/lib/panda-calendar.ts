// The days the new chat panda marks. docs/PANDA_CALENDAR.md covers how the days were chosen and
// how to add one.

export type PandaLook = "tired" | "hungover" | "queasy" | "high" | "suspicious" | "solemn"

export type PandaCostume =
    | "party-hat"
    | "santa-hat"
    | "candle"
    | "hood"
    | "horror-doll"
    | "nightmare"

export type PandaMoment = {
    name: string
    // Remembrance beats everything, and a holiday beats a joke. "quiet" says nothing, but keeps
    // the jokes away.
    kind: "remembrance" | "quiet" | "holiday" | "joke"
    // One is picked per new chat. "{name}" is the user's name.
    greetings: string[]
    // The small line under the greeting.
    note?: string
    look?: PandaLook
    costume?: PandaCostume
    // Shown in about half of new chats instead of all of them.
    isMinor?: boolean
    // Hidden by the Commemorative Days setting, as remembrance is.
    isCommemorative?: boolean
}

export type PandaGreeting = {
    text: string
    note?: string
    look?: PandaLook
    costume?: PandaCostume
}

type PandaDay = {
    date: Date
    country: string | undefined
    joinedAt: Date | undefined
}

const holiday = (name: string, greeting = `Happy ${name}, {name}.`): PandaMoment => ({
    name,
    kind: "holiday",
    greetings: [greeting]
})
const party = (name: string, greeting?: string): PandaMoment => ({
    ...holiday(name, greeting),
    costume: "party-hat"
})
const commemoration = (name: string, greeting?: string): PandaMoment => ({
    ...holiday(name, greeting),
    isCommemorative: true
})
const joke = (name: string, greeting: string, look?: PandaLook): PandaMoment => ({
    name,
    kind: "joke",
    greetings: [greeting],
    look
})
const minorJoke = (name: string, greeting: string, look?: PandaLook): PandaMoment => ({
    ...joke(name, greeting, look),
    isMinor: true
})
const remembrance = (name: string, note = `Today is ${name}.`): PandaMoment => ({
    name,
    kind: "remembrance",
    greetings: ["Hello, {name}."],
    note,
    look: "solemn",
    costume: "candle"
})

// Keys are MM-DD.
const FIXED_DAYS: Record<string, PandaMoment> = {
    "01-01": {
        name: "New Year's Day",
        kind: "holiday",
        greetings: ["Not so loud, {name}.", "Happy New Year, {name}. Quietly."],
        look: "hungover",
        costume: "party-hat"
    },
    "01-02": joke("Day after New Year's", "No more bamboo this year, {name}."),
    "01-05": joke("Broken Resolution", "My resolution lasted four days, {name}."),
    "01-27": remembrance("International Holocaust Remembrance Day"),
    "02-02": minorJoke("Groundhog Day", "Didn't we do this yesterday, {name}?"),
    "02-14": joke("Valentine's Day", "You're my type, {name}."),
    "02-15": joke("Day after Valentine's", "Chocolate's half price, {name}."),
    "02-29": joke("Leap Day", "Today doesn't count, {name}."),
    "03-08": commemoration("International Women's Day"),
    "03-14": minorJoke("Pi Day", "What's 3.14159265358979, {name}?"),
    "03-16": joke("National Panda Day", "It's my day, {name}. You may applaud."),
    "03-17": joke("St. Patrick's Day", "I'm Irish today, {name}."),
    "04-01": joke("April Fools' Day", "How can you help me today?"),
    "04-07": remembrance(
        "Rwandan Genocide Remembrance",
        "Today we remember the victims of the 1994 genocide against the Tutsi in Rwanda."
    ),
    "04-20": {
        name: "4/20",
        kind: "joke",
        greetings: [
            "What even is up, {name}?",
            "Am I black with white bits, or white with black bits?",
            "If I only eat bamboo, am I bamboo?",
            "What if the chat is prompting us?"
        ],
        look: "high"
    },
    "04-21": joke("Day after 4/20", "Did I say anything weird yesterday, {name}?", "tired"),
    "04-22": joke("Earth Day", "I'm only 'vulnerable' now, {name}. Thanks."),
    "05-04": {
        name: "May the 4th",
        kind: "joke",
        greetings: ["Use the prompt, {name}.", "May the 4th be with you, {name}."],
        costume: "hood"
    },
    "05-05": joke("Revenge of the Fifth", "Revenge of the Fifth.", "suspicious"),
    "05-25": minorJoke("Towel Day", "Don't panic, {name}."),
    "06-23": minorJoke("Turing's Birthday", "Prove you're human, {name}.", "suspicious"),
    "06-28": commemoration("Pride"),
    "07-11": remembrance(
        "Srebrenica Remembrance",
        "Today we remember the victims of the 1995 genocide in Srebrenica."
    ),
    "08-08": minorJoke("International Cat Day", "Panda is 'bear cat' in Chinese. I'm counting it."),
    "11-01": joke("Day after Halloween", "I ate all of it, {name}.", "queasy"),
    // Shared with Ada Lovelace.
    "12-10": {
        name: "Her Birthday",
        kind: "holiday",
        greetings: [
            "It's my birthday, {name}. Act surprised.",
            "Ada Lovelace and I share a birthday, {name}. No pressure."
        ],
        costume: "party-hat"
    },
    "12-24": {
        ...holiday("Christmas Eve", "What's on your list, {name}?"),
        costume: "santa-hat"
    },
    "12-25": { ...holiday("Christmas", "Merry Christmas, {name}."), costume: "santa-hat" },
    "12-26": joke("Day after Christmas", "There are leftovers, {name}."),
    "12-31": party("New Year's Eve", "See you next year, {name}.")
}

// Keys are ISO country codes, then MM-DD.
const COUNTRY_DAYS: Record<string, Record<string, PandaMoment>> = {
    AE: { "12-02": party("National Day") },
    AR: { "07-09": party("Independence Day") },
    AT: { "10-26": party("National Day") },
    AU: { "04-25": remembrance("Anzac Day"), "12-26": holiday("Boxing Day") },
    BD: { "03-26": party("Independence Day") },
    BE: { "07-21": party("National Day") },
    BR: { "09-07": party("Independence Day") },
    CA: {
        "07-01": party("Canada Day"),
        "09-30": remembrance(
            "Truth and Reconciliation Day",
            "Today is the National Day for Truth and Reconciliation."
        ),
        "11-11": remembrance("Remembrance Day"),
        "12-26": holiday("Boxing Day")
    },
    CH: { "08-01": party("National Day") },
    CL: { "09-18": party("Independence Day") },
    CO: { "07-20": party("Independence Day") },
    CZ: { "10-28": party("Independence Day") },
    DE: { "10-03": party("Unity Day") },
    DK: { "06-05": party("Constitution Day") },
    DZ: { "07-05": party("Independence Day") },
    FI: { "12-06": party("Independence Day") },
    FR: { "07-14": party("Bastille Day") },
    GB: {
        "07-04": joke("American Independence Day", "They'll be back, {name}."),
        "11-11": remembrance("Remembrance Day"),
        "12-26": holiday("Boxing Day")
    },
    GH: { "03-06": party("Independence Day") },
    GR: { "03-25": party("Independence Day") },
    ID: { "08-17": party("Independence Day") },
    IE: { "03-17": party("St. Patrick's Day") },
    IN: { "01-26": party("Republic Day"), "08-15": party("Independence Day") },
    IS: { "06-17": party("National Day") },
    IT: { "06-02": party("Republic Day") },
    JO: { "05-25": party("Independence Day") },
    KE: { "12-12": party("Jamhuri Day") },
    KR: { "08-15": party("Liberation Day") },
    KW: { "02-25": party("National Day") },
    LB: { "11-22": party("Independence Day") },
    LK: { "02-04": party("Independence Day") },
    MA: { "11-18": party("Independence Day") },
    MX: { "09-16": party("Independence Day") },
    MY: { "08-31": party("Merdeka Day"), "09-16": party("Malaysia Day") },
    NG: { "10-01": party("Independence Day") },
    NL: {
        "05-04": remembrance("Remembrance Day"),
        "05-05": party("Liberation Day")
    },
    NO: { "05-17": party("Constitution Day") },
    NZ: { "04-25": remembrance("Anzac Day"), "12-26": holiday("Boxing Day") },
    PE: { "07-28": party("Independence Day") },
    PH: { "06-12": party("Independence Day") },
    PK: { "08-14": party("Independence Day") },
    PL: { "11-11": party("Independence Day") },
    PS: { "11-15": party("Independence Day") },
    PT: { "06-10": party("Portugal Day") },
    QA: { "12-18": party("National Day") },
    RO: { "12-01": party("National Day") },
    SA: { "09-23": party("National Day") },
    SE: { "06-06": party("National Day") },
    SG: { "08-09": party("National Day") },
    TN: { "03-20": party("Independence Day") },
    TR: { "10-29": party("Republic Day") },
    TZ: {
        "01-12": {
            ...party("Revolution Day"),
            greetings: ["Happy Revolution Day, {name}.", "Heri ya Siku ya Mapinduzi, {name}."]
        },
        "04-26": {
            ...party("Union Day"),
            greetings: ["Happy Union Day, {name}.", "Heri ya Siku ya Muungano, {name}."]
        },
        "12-09": {
            ...party("Independence Day"),
            greetings: ["Happy Independence Day, {name}.", "Heri ya Siku ya Uhuru, {name}."]
        }
    },
    UA: { "08-24": party("Independence Day") },
    US: {
        "06-19": commemoration("Juneteenth"),
        "07-04": party("Fourth of July", "Happy Fourth, {name}."),
        "09-11": remembrance("September 11", "Today we remember the victims of September 11.")
    },
    VN: { "09-02": party("National Day") },
    ZA: { "04-27": party("Freedom Day") }
}

// Festivals no built-in calendar gets right. India's is a solar one, and the Chinese one is a day
// off in some years. Extend these before 2032.
const PUBLISHED_DATES: { moment: PandaMoment; lastsDays?: number; dates: string[] }[] = [
    {
        moment: holiday("Lunar New Year"),
        dates: ["2027-02-06", "2028-01-26", "2029-02-13", "2030-02-03", "2031-01-23"]
    },
    {
        // Published dates differ by a day.
        moment: holiday("Holi"),
        lastsDays: 2,
        dates: ["2027-03-22", "2028-03-10", "2029-02-28", "2030-03-19", "2031-03-09"]
    },
    {
        moment: holiday("Mid-Autumn Festival"),
        dates: ["2027-09-15", "2028-10-03", "2029-09-22", "2030-09-12", "2031-10-01"]
    },
    {
        moment: holiday("Diwali"),
        dates: ["2027-10-29", "2028-10-17", "2029-11-05", "2030-10-26", "2031-11-14"]
    }
]

const NUMBER_WORDS = [
    "Zero",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten"
]

// Hebrew days begin at sunset, so their holidays start the evening before.
const EVENING_HOUR = 17

const addDays = (date: Date, days: number) =>
    new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() + days,
        date.getHours(),
        date.getMinutes()
    )

const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

const isEvening = (date: Date) => date.getHours() >= EVENING_HOUR

/** Whether two times fall on the same day in every calendar she goes by. */
export const isSamePandaDay = (a: Date, b: Date) => isSameDay(a, b) && isEvening(a) === isEvening(b)

const monthAndDay = (date: Date) =>
    `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

/** Whether the date is, say, the third Monday of January: `isNthWeekday(date, 1, 1, 3)`. */
const isNthWeekday = (date: Date, month: number, weekday: number, nth: number) =>
    date.getMonth() === month - 1 &&
    date.getDay() === weekday &&
    Math.ceil(date.getDate() / 7) === nth

type BuiltInCalendar = "islamic-umalqura" | "hebrew" | "persian"

const calendarFormats = new Map<BuiltInCalendar, Intl.DateTimeFormat | null>()

/** The date in another calendar, or null where the browser doesn't have that calendar. */
const inCalendar = (calendar: BuiltInCalendar, date: Date) => {
    let format = calendarFormats.get(calendar)
    if (format === undefined) {
        const candidate = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, {
            day: "numeric",
            // Hebrew months are numbered differently in leap years, so they go by name.
            month: calendar === "hebrew" ? "long" : "numeric"
        })
        format = candidate.resolvedOptions().calendar === calendar ? candidate : null
        calendarFormats.set(calendar, format)
    }
    if (!format) return null

    const parts = format.formatToParts(date)
    return {
        month: parts.find((part) => part.type === "month")?.value,
        day: Number(parts.find((part) => part.type === "day")?.value)
    }
}

const getEaster = (year: number) => {
    // The Meeus/Jones/Butcher algorithm.
    const a = year % 19
    const b = Math.floor(year / 100)
    const c = year % 100
    const d = Math.floor(b / 4)
    const e = b % 4
    const f = Math.floor((b + 8) / 25)
    const g = Math.floor((b - f + 1) / 3)
    const h = (19 * a + b - d - g + 15) % 30
    const i = Math.floor(c / 4)
    const k = c % 4
    const l = (32 + 2 * e + 2 * i - h - k) % 7
    const m = Math.floor((a + 11 * h + 22 * l) / 451)
    const month = Math.floor((h + l - 7 * m + 114) / 31)
    const day = ((h + l - 7 * m + 114) % 31) + 1
    return new Date(year, month - 1, day)
}

const getIslamicHoliday = (date: Date): PandaMoment | undefined => {
    const islamic = inCalendar("islamic-umalqura", date)
    if (!islamic) return
    // Each lasts more than a day because local moon sightings can move the start by one.
    if (islamic.month === "9" && islamic.day <= 2) {
        return holiday("Ramadan", "Ramadan Mubarak, {name}.")
    }
    if (islamic.month === "10" && islamic.day <= 3) {
        return holiday("Eid al-Fitr", "Eid Mubarak, {name}.")
    }
    if (islamic.month === "12" && islamic.day >= 10 && islamic.day <= 12) {
        return holiday("Eid al-Adha", "Eid Mubarak, {name}.")
    }
}

const getJewishHoliday = (date: Date): PandaMoment | undefined => {
    const day = isEvening(date) ? addDays(date, 1) : date
    const hebrew = inCalendar("hebrew", day)
    if (!hebrew) return
    if (hebrew.month === "Nisan" && hebrew.day === 15) return holiday("Passover")

    const dayOfHanukkah = [0, 1, 2, 3, 4, 5, 6, 7].find((offset) => {
        const start = inCalendar("hebrew", addDays(day, -offset))
        return start?.month === "Kislev" && start.day === 25
    })
    if (dayOfHanukkah === undefined) return
    return { ...holiday("Hanukkah"), isMinor: dayOfHanukkah > 0 }
}

const isKingsDay = (date: Date) => {
    // April 27, or the day before when that's a Sunday.
    const birthday = new Date(date.getFullYear(), 3, 27)
    return isSameDay(date, birthday.getDay() === 0 ? addDays(birthday, -1) : birthday)
}

const getHalloween = (year: number): PandaMoment => {
    // Her costume changes every year, and the greeting with it.
    return year % 2 === 1
        ? { ...joke("Halloween", "Wanna play, {name}?"), costume: "horror-doll" }
        : { ...joke("Halloween", "Don't fall asleep, {name}."), costume: "nightmare" }
}

const getAnniversary = (date: Date, joinedAt: Date): PandaMoment | undefined => {
    const years = date.getFullYear() - joinedAt.getFullYear()
    const anniversary = new Date(date.getFullYear(), joinedAt.getMonth(), joinedAt.getDate())
    if (years < 1 || !isSameDay(date, anniversary)) return
    const count = NUMBER_WORDS[years] ?? years
    return party(
        "SilkChat Anniversary",
        `${count} ${years === 1 ? "year" : "years"} together, {name}.`
    )
}

/** Everything that falls on a day, before any of it is ruled out. */
export const getPandaMoments = ({ date, country, joinedAt }: PandaDay): PandaMoment[] => {
    const year = date.getFullYear()
    const today = monthAndDay(date)
    const yesterday = addDays(date, -1)
    const moments: (PandaMoment | undefined)[] = [
        FIXED_DAYS[today],
        country ? COUNTRY_DAYS[country]?.[today] : undefined,
        getIslamicHoliday(date),
        getJewishHoliday(date),
        joinedAt && getAnniversary(date, joinedAt)
    ]

    for (const { moment, lastsDays = 1, dates } of PUBLISHED_DATES) {
        const isOn = dates.some((start) => {
            const [startYear, month, day] = start.split("-").map(Number)
            const first = new Date(startYear, month - 1, day)
            return Array.from({ length: lastsDays }).some((_, i) =>
                isSameDay(date, addDays(first, i))
            )
        })
        if (isOn) moments.push(moment)
    }

    const persian = inCalendar("persian", date)
    if (persian?.month === "1" && persian.day === 1) {
        moments.push(holiday("Nowruz", "Nowruz Mubarak, {name}."))
    }
    if (isSameDay(date, getEaster(year))) moments.push(holiday("Easter"))
    if (today === "10-31") moments.push(getHalloween(year))
    if (date.getDate() === 13 && date.getDay() === 5) {
        moments.push(
            minorJoke("Friday the 13th", "Nothing bad will happen today, {name}. Probably.")
        )
    }

    const noon = new Date(year, date.getMonth(), date.getDate(), 12)
    if (noon.getTimezoneOffset() < addDays(noon, -1).getTimezoneOffset()) {
        moments.push(joke("Clocks Go Forward", "Who took my hour, {name}?", "tired"))
    }

    if (country === "US") {
        if (isNthWeekday(date, 1, 1, 3)) {
            moments.push(commemoration("Martin Luther King Jr. Day", "Happy MLK Day, {name}."))
        }
        if (isNthWeekday(date, 11, 4, 4)) moments.push(holiday("Thanksgiving"))
        if (isNthWeekday(yesterday, 11, 4, 4)) {
            moments.push(joke("Day after Thanksgiving", "I bought things, {name}."))
        }
    }
    if (country === "CA" && isNthWeekday(date, 10, 1, 2)) moments.push(holiday("Thanksgiving"))

    if (country === "NL" && isKingsDay(date)) moments.push(party("King's Day"))

    if (country === "IL") {
        // Yom HaShoah is on 27 Nisan, or a day either side to keep clear of the Sabbath.
        const hebrew = inCalendar("hebrew", date)
        if (hebrew?.month === "Nisan" && hebrew.day >= 26 && hebrew.day <= 28) {
            moments.push({ name: "Yom HaShoah", kind: "quiet", greetings: [] })
        }
    }

    return moments.filter((moment) => moment !== undefined)
}

/** Three numbers from 0 up to 1, drawn once per new chat so the greeting holds still. */
export type PandaRolls = { moment: number; greeting: number; minor: number }

export const rollPandaGreeting = (): PandaRolls => ({
    moment: Math.random(),
    greeting: Math.random(),
    minor: Math.random()
})

const pick = <T>(items: T[], roll: number) => items[Math.floor(roll * items.length)]

const withName = (greeting: string, name: string | null) =>
    name ? greeting.replace("{name}", () => name) : greeting.replace(", {name}", "")

/** What she says today, or null for an ordinary day. */
export const getPandaGreeting = (
    moments: PandaMoment[],
    {
        name,
        rolls,
        showsCommemorativeDays
    }: { name: string | null; rolls: PandaRolls; showsCommemorativeDays: boolean }
): PandaGreeting | null => {
    let candidates = moments.filter((moment) => moment.kind === "remembrance")
    if (candidates.length > 0) {
        // Turned off, the day is an ordinary one. It never becomes a joke.
        if (!showsCommemorativeDays) return null
    } else {
        if (moments.some((moment) => moment.kind === "quiet")) return null

        const allowed = moments.filter(
            (moment) => showsCommemorativeDays || !moment.isCommemorative
        )
        const holidays = allowed.filter((moment) => moment.kind === "holiday")
        const ranked = holidays.length > 0 ? holidays : allowed
        const major = ranked.filter((moment) => !moment.isMinor)
        candidates = major.length > 0 ? major : ranked
    }

    const moment = pick(candidates, rolls.moment)
    if (!moment || (moment.isMinor && rolls.minor >= 0.5)) return null
    return {
        text: withName(pick(moment.greetings, rolls.greeting), name),
        note: moment.note,
        look: moment.look,
        costume: moment.costume
    }
}
