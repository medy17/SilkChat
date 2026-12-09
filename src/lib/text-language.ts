import { maskMarkdownFences } from "@/lib/markdown-scan"

// The page is marked English, so browsers pick fonts for other scripts as if they were. Windows
// then draws Japanese in two fonts and Chinese in a medium weight that hides bold. A reply
// marked with its language gets that language's system font, and screen readers its voice.

// Inline code, and tags such as <roleplay>, which add English letters to any reply.
const NOT_PROSE_PATTERN = /`[^`\n]*`|<[^<>\n]*>/g
const LETTER_PATTERN = /\p{L}/gu
const KANA_PATTERN = /[぀-ヿㇰ-ㇿ]/g
const HAN_PATTERN = /\p{Script=Han}/gu
// Common characters that only one of the two Chinese scripts uses.
const SIMPLIFIED_PATTERN =
    /[这们说会时个国来对学为与还开关问题发现经过动见长门东书车马后里体实应该网络软数据请让认识谢欢迎记读写话语听觉]/g
const TRADITIONAL_PATTERN =
    /[這們說會時個國來對學為與還開關問題發現經過動見長門東書車馬後裡體實應該網絡軟數據請讓認識謝歡迎記讀寫話語聽覺]/g
const SCRIPT_LANGUAGES: Array<[RegExp, (text: string) => string]> = [
    [/\p{Script=Hangul}/gu, () => "ko"],
    [/\p{Script=Thai}/gu, () => "th"],
    [
        /\p{Script=Arabic}/gu,
        (text) => (/[ٹڈڑںے]/.test(text) ? "ur" : /[پچژگ]/.test(text) ? "fa" : "ar")
    ],
    [/\p{Script=Hebrew}/gu, () => "he"],
    [/\p{Script=Cyrillic}/gu, (text) => (/[іїєґІЇЄҐ]/.test(text) ? "uk" : "ru")],
    [/\p{Script=Greek}/gu, () => "el"],
    [/\p{Script=Devanagari}/gu, () => "hi"],
    [/\p{Script=Bengali}/gu, () => "bn"],
    [/\p{Script=Tamil}/gu, () => "ta"],
    [/\p{Script=Malayalam}/gu, () => "ml"],
    [/\p{Script=Gujarati}/gu, () => "gu"],
    [/\p{Script=Sinhala}/gu, () => "si"],
    [/\p{Script=Thaana}/gu, () => "dv"],
    [/\p{Script=Myanmar}/gu, () => "my"],
    [/\p{Script=Ethiopic}/gu, () => "am"]
]
// Letters only Vietnamese uses among Latin-script languages.
const VIETNAMESE_PATTERN = /[ăđơưĂĐƠƯẠ-ỹ]/g

// A script has to carry this share of the letters, so a word or two doesn't relabel a reply.
const MAIN_SCRIPT_SHARE = 0.3
// The opening decides, so a streaming reply keeps its language as it grows.
const SAMPLE_LENGTH = 4000

const countOf = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0

/** The language of text written mainly in a script other than Latin, or Vietnamese. */
export const detectTextLanguage = (markdown: string): string | undefined => {
    const text = maskMarkdownFences(markdown.slice(0, SAMPLE_LENGTH)).replace(
        NOT_PROSE_PATTERN,
        " "
    )
    const letters = countOf(text, LETTER_PATTERN)
    if (letters === 0) return undefined
    const isMainScript = (count: number) => count > 0 && count >= letters * MAIN_SCRIPT_SHARE

    const kana = countOf(text, KANA_PATTERN)
    const han = countOf(text, HAN_PATTERN)
    if (kana > 0 && isMainScript(kana + han)) return "ja"

    for (const [pattern, language] of SCRIPT_LANGUAGES) {
        if (isMainScript(countOf(text, pattern))) return language(text)
    }

    if (isMainScript(han)) {
        return countOf(text, TRADITIONAL_PATTERN) > countOf(text, SIMPLIFIED_PATTERN)
            ? "zh-TW"
            : "zh-CN"
    }

    const vietnamese = countOf(text, VIETNAMESE_PATTERN)
    return vietnamese >= 2 && vietnamese >= letters * 0.02 ? "vi" : undefined
}
