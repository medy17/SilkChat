# The Panda's Calendar

On some days the panda in a new chat greets people differently, and sometimes looks different too.
She's hungover on New Year's Day, high on 4/20, and quiet on Holocaust Remembrance Day. The days live
in `src/lib/panda-calendar.ts`, her looks in `src/components/panda-mascot.tsx`.

## Which days

Everything goes by the date on the person's device.

- **Fixed days** are in `FIXED_DAYS`, for everyone.
- **Country days** are in `COUNTRY_DAYS`, or in `getPandaMoments` when the date moves. The country
  comes from the device's time zone (`src/lib/user-country.ts`), without an IP lookup.
- **Eid, Ramadan, Passover, Hanukkah, and Nowruz** are read from the browser's own Hijri, Hebrew, and
  Persian calendars. Eid lasts three days and the start of Ramadan two, because local moon sightings
  can move them by one. Passover and Hanukkah start the evening before.
- **Diwali, Holi, Lunar New Year, and the Mid-Autumn Festival** are in `PUBLISHED_DATES`, because no
  built-in calendar gets them right. **The dates run out after 2031.**
- **Her birthday is December 10,** shared with Ada Lovelace.
- **Religious holidays are for everyone.** She never guesses someone's religion.

Easter is the Western date only. Orthodox Easter and Christmas aren't covered.

## Which one wins

1. **Remembrance** beats everything. May 4 is the Netherlands' Remembrance Day, and nobody there should
   get a Star Wars joke.
2. **A holiday** beats a joke. Two holidays on one day take turns between new chats.
3. **Minor days**, such as Pi Day, show in about half of new chats, and only when nothing bigger is on.

Incognito chats and chats with a persona keep their own heading.

## What we mark

These are our choices, and the Commemorative Days setting in Look & Feel lets people turn off the
heavier ones: remembrance, plus MLK Day, Juneteenth, International Women's Day, and Pride. Turned
off, those are ordinary days. A remembrance day never turns into a joke instead.

Left out on purpose:

- **Mother's Day and Father's Day.** People who are grieving would see them before they could turn
  them off.
- **Contested national days**, such as January 26 in Australia. It's a celebration to some and a day of
  mourning to others. Tanzania's Revolution Day is in on purpose, so leave it there.
- **Israel's national days.** Holocaust Remembrance Day is marked for everyone, and jokes stay away
  from Yom HaShoah there.
- **Current events.** She remembers people. She doesn't comment on the news.

## Writing for her

- One short line, with `{name}` where it reads naturally. It is dropped along with its comma when
  there is no name.
- A joke has to work alone. Most people won't have seen her the day before.
- Religious holidays and commemorations get a sincere greeting. Jokes are about her, never about the
  day or the people who keep it.
- Remembrance is "Hello, {name}." with the day named underneath.
- Nothing names a drug, a brand, or a film character.

## Looks

| Look | Days | What she does |
|---|---|---|
| `hungover` | New Year's Day | Asleep until a click or a key, then heavy lids. One poke makes her dizzy. |
| `high` | 4/20 | Pink eyes, heavy lids, a smile. Blinks out of step and reacts a second late. |
| `tired` | April 21, clocks going forward | Heavy lids |
| `queasy` | Day after Halloween | Heavy lids and a frown. One poke makes her dizzy. |
| `suspicious` | May 5, Turing's birthday | The incognito glare, without the costume |
| `solemn` | Remembrance | Looks down. No reactions or glances, and she stays awake. |

Only her everyday pose wears a look.

## Costumes

| Costume | Days | Stays on when she listens or takes a photo |
|---|---|---|
| `party-hat` | Her birthday, New Year's Eve and Day, national days, anniversaries | Yes |
| `santa-hat` | December 24 and 25 | Yes |
| `candle` | Remembrance | No |
| `hood` | May 4 | No |
| `horror-doll` | Halloween in odd years | No |
| `nightmare` | Halloween in even years, with the hat from incognito | No |

A costume's files load only on its day. The candle's flame is drawn in the component, so it can
flicker. Incognito wears none of them. [ARTWORK.md](./ARTWORK.md#the-puppet) covers painting and
cutting a new one.

## Trying a day

In the dev dock, switch to Dev and open Tools, then Panda Calendar. It lists the coming year's days for
a country. Pick one, or type any date, time, and country code. Reroll Greeting draws again.
