# UI Copy

Rules for user-facing text: which case to use, and how to write it. App copy is US English, even
when a suggestion arrives in British spelling.

## Which case

**Title Case names a thing or an action.** Use it for:

- Buttons, links that act like buttons, and menu items
- Navigation items, tabs, segmented controls, and select options
- Toggle and switch labels, field labels, and column headers
- Section, card, dialog, drawer, and popover titles
- Tooltips and `aria-label`s that name a control (they match the button: "Copy Code")

**Sentence case tells the user something.** Use it for:

- Descriptions, subtitles, helper text, and body copy
- Status lines: "Loading chats", "Upload failed", "Ends today", "Private viewing enabled"
- Errors, including their headings: "Something went wrong", "This thread is too long"
- Toasts, empty states ("No skills yet"), and confirmations
- Bulleted feature lists, such as plan cards and capability lists ("Use BYOK for unlimited
  usage"), even when the items are short
- Counts and table values: "92 models", "Locked to a single provider"
- Words that open a sentence built in code: a cost level that becomes "Very high estimated model
  cost" stays "Very high"
- Placeholders ("Search themes..."), alt text, and fallback names ("Untitled chat")
- `aria-label`s built from data that read as a description: `` `Remove ${theme.name}` ``

A confirmation title that names the action keeps Title Case with its question mark, matching the
button under it: "Remove Theme?", "Delete 3 Images?", "Discard Changes?". A real question with a
subject stays sentence case: "Are you sure?", "Still using these references?", and FAQ entries such
as "How do I get one?".

A title phrased as a complete sentence stays sentence case ("Your usage has been reset"). The
exception is a group of sibling titles, such as a card grid: they share one case, so a sentence
among names takes Title Case with them.

| Title Case | Sentence case |
| --- | --- |
| Move to Folder | Thread moved |
| Search Chats | Search chats or press Enter to start a new chat... |
| Turn On | Ollama turned on |
| Recent Conversations | No recent conversations |
| Export Your Data | Your export is on its way |

## How to title-case

- Capitalize every word except articles (a, an, the), coordinating conjunctions (and, but, or, nor,
  for, so, yet), and prepositions of four letters or fewer (as, at, by, for, from, in, into, like,
  of, off, on, onto, per, to, up, via, with). Always capitalize the first and last word.
- Capitalize the particle of a phrasal verb, even when it is short: Sign In, Turn On, Zoom In,
  Set Up, Sign Out of All Other Devices.
- Capitalize both halves of a hyphenated word: Built-In, Self-Hosted, Real-Time, Lock-In.
- Decide by what the string is, not how it starts. "Your Skills" is a tab and "Not Now" is a
  button, even though "Your usage has been reset" and "Not set up" stay sentence case.
- Keep brand and acronym casing: SilkScreen, OpenRouter, Markdown, PDF, ZIP, US Cups.
- Drop an article from an action label when the label still reads naturally without it: Create
  Image and Attach Files, not Create an Image and Attach a File. Keep it where dropping it sounds
  clipped: Search the Web.

## End punctuation

- Labels and titles take no period.
- A line that stands on its own takes no period when it is one sentence. That covers status
  lines, empty states, toasts, inline errors, and disabled reasons: "No chats found", "Requires Pro
  plan", "Could not load memories".
- Once a message has two or more sentences, every sentence ends with a period: "Recording failed.
  Please try again."
- Descriptions, helper text, and body copy under a title or field are written as sentences and
  keep their periods. An empty state's heading has no period, and the sentence under it does:
  "No memories yet" over "Ask SilkChat to remember something, or add a memory here."
- In-progress labels end in an ellipsis: "Saving...", "Loading models...".

## Leave alone

- Strings that are data rather than labels: values compared in code, labels the backend also
  writes into stored messages (blocked tool labels), and phrases users must type ("Delete my
  account").
- Content, not chrome: persona text and conversation starters, prompt prefills, model blurbs, and
  skill descriptions.
- Legal pages, emails, and landing headlines written as punctuated slogans ("Every model. One
  thread."). Landing buttons, chips, and card titles still follow this guide.
- Server and API error responses.
