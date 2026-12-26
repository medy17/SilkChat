import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select"
import { useDevOverridesStore } from "@/lib/dev-overrides"
import { getPandaMoments } from "@/lib/panda-calendar"
import { getUserCountry } from "@/lib/user-country"
import { useMemo, useState } from "react"

const DAYS_LISTED = 366

/** The next year of days she marks in a country, each on the evening it first shows. */
const listDays = (country: string | undefined) => {
    const days: { value: string; label: string }[] = []
    let previousNames: string[] = []
    const now = new Date()
    for (let offset = 0; offset < DAYS_LISTED; offset++) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 18)
        const names = getPandaMoments({ date, country, joinedAt: undefined }).map(
            (moment) => moment.name
        )
        if (names.some((name) => !previousNames.includes(name))) {
            const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
            const pad = (value: number) => String(value).padStart(2, "0")
            days.push({
                value: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T18:00`,
                label: `${day}: ${names.join(", ")}`
            })
        }
        previousNames = names
    }
    return days
}

/** Shows the new chat panda as she'd be on another day, or in another country. */
export function PandaDayControls({ disabled }: { disabled: boolean }) {
    const date = useDevOverridesStore((state) => state.pandaDate)
    const setDate = useDevOverridesStore((state) => state.setPandaDate)
    const country = useDevOverridesStore((state) => state.pandaCountry)
    const setCountry = useDevOverridesStore((state) => state.setPandaCountry)
    const reroll = useDevOverridesStore((state) => state.rerollPanda)
    const [countryDraft, setCountryDraft] = useState(country ?? "")
    const actualCountry = getUserCountry()
    const days = useMemo(() => listDays(country ?? actualCountry), [country, actualCountry])

    const updateCountry = (value: string) => {
        const code = value.toUpperCase()
        setCountryDraft(code)
        // A half-typed code would match no country.
        if (code.length !== 1) setCountry(code || null)
    }

    return (
        <div className="space-y-2 border-t pt-2">
            <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                    <p className="font-medium text-xs">Panda Calendar</p>
                    <p className="text-muted-foreground text-xs">Preview her on another day.</p>
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 rounded-[var(--radius-md)] text-xs"
                    disabled={disabled}
                    onClick={() => {
                        setDate(null)
                        updateCountry("")
                    }}
                >
                    Reset
                </Button>
            </div>
            <Select value={date ?? ""} disabled={disabled} onValueChange={setDate}>
                <SelectTrigger size="sm" aria-label="Panda Day" className="h-8 w-full text-xs">
                    <SelectValue placeholder="Pick a day..." />
                </SelectTrigger>
                <SelectContent>
                    {days.map(({ value, label }) => (
                        <SelectItem key={value} value={value} className="text-xs">
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <div className="flex items-center gap-2">
                <Input
                    type="datetime-local"
                    aria-label="Panda Date"
                    value={date ?? ""}
                    disabled={disabled}
                    className="h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] text-xs"
                    onChange={(event) => setDate(event.target.value || null)}
                />
                <Input
                    aria-label="Panda Country Code"
                    placeholder={actualCountry ?? "US"}
                    maxLength={2}
                    value={countryDraft}
                    disabled={disabled}
                    className="h-8 w-14 rounded-[var(--radius-sm)] text-xs"
                    onChange={(event) => updateCountry(event.target.value)}
                />
            </div>
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 w-full rounded-[var(--radius-md)] text-xs"
                disabled={disabled || (!date && !country)}
                onClick={reroll}
            >
                Reroll Greeting
            </Button>
        </div>
    )
}
