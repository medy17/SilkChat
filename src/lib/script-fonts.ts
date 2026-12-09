import nastaliqUrl from "@fontsource-variable/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-wght-normal.woff2?url"
import thaanaUrl from "@fontsource-variable/noto-sans-thaana/files/noto-sans-thaana-thaana-wght-normal.woff2?url"

// Fonts for languages whose system fonts don't serve them: Windows draws Urdu in Naskh, not the
// Nastaliq its readers expect, and Dhivehi in a handwriting font without a bold. Each covers only
// its own script, so English words in the reply keep the theme font. globals.css puts them first
// for replies in that language.
const SCRIPT_FONTS: Record<string, { family: string; url: string; unicodeRange: string }> = {
    ur: {
        family: "Urdu Nastaliq",
        url: nastaliqUrl,
        unicodeRange: "U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC"
    },
    dv: {
        family: "Thaana",
        url: thaanaUrl,
        unicodeRange: "U+060C,U+061B-061C,U+061F,U+0660-066C,U+0780-07B1,U+200C-200F,U+FDF2,U+FDFD"
    }
}

const registered = new Set<string>()

/** Registers the language's font the first time a reply needs it. Browsers fetch it on first use. */
export const registerScriptFont = (language: string | undefined) => {
    const font = language ? SCRIPT_FONTS[language] : undefined
    if (!font || registered.has(font.family) || typeof document === "undefined") return

    registered.add(font.family)
    document.fonts.add(
        new FontFace(font.family, `url(${font.url}) format("woff2")`, {
            unicodeRange: font.unicodeRange,
            weight: "100 900",
            display: "swap"
        })
    )
}
