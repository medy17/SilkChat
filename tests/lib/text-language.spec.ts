import { describe, expect, it } from "vitest"
import { detectTextLanguage } from "@/lib/text-language"

describe("detectTextLanguage", () => {
    it.each([
        ["Japanese", "これは注意が必要です。次へ進む前に確認してください。", "ja"],
        ["Japanese with English terms", "React の useEffect は、レンダー後に実行されます。", "ja"],
        ["Simplified Chinese", "这个问题的关键是什么？我们需要先确认数据。", "zh-CN"],
        ["Traditional Chinese", "這個問題的關鍵是什麼？我們需要先確認資料。", "zh-TW"],
        ["Korean", "한국어 문장에서 굵게 표시된 부분과 보통 글자.", "ko"],
        ["Thai", "ภาษาไทยตัวหนาและตัวอักษรปกติ", "th"],
        ["Arabic", "هذه جملة باللغة العربية.", "ar"],
        ["Persian", "این یک جمله فارسی است و گل‌ها زیبا هستند.", "fa"],
        ["Hebrew", "זהו משפט בעברית.", "he"],
        ["Russian", "Это предложение на русском языке.", "ru"],
        ["Ukrainian", "Це речення українською мовою, і воно їхнє.", "uk"],
        ["Greek", "Αυτή είναι μια πρόταση στα ελληνικά.", "el"],
        ["Vietnamese", "Người Việt đọc tiếng Việt hằng ngày.", "vi"],
        ["Urdu", "یہ اردو زبان کا ایک جملہ ہے اور ہم اسے پڑھ رہے ہیں۔", "ur"],
        ["Hindi", "यह हिंदी में एक वाक्य है।", "hi"],
        ["Bengali", "এটি বাংলায় একটি বাক্য।", "bn"],
        ["Tamil", "இது தமிழில் ஒரு வாக்கியம்.", "ta"],
        ["Malayalam", "ഇത് മലയാളത്തിലെ ഒരു വാക്യം.", "ml"],
        ["Gujarati", "આ ગુજરાતીમાં એક વાક્ય છે.", "gu"],
        ["Sinhala", "මෙය සිංහල වාක්‍යයකි.", "si"],
        ["Dhivehi", "މިއީ ދިވެހި ބަހުގެ ޖުމްލައެކެވެ.", "dv"],
        ["Burmese", "ဤသည်မှာ မြန်မာ စာကြောင်း ဖြစ်သည်။", "my"],
        ["Amharic", "ይህ በአማርኛ ዓረፍተ ነገር ነው።", "am"]
    ])("labels %s", (_name, text, language) => {
        expect(detectTextLanguage(text)).toBe(language)
    })

    it("leaves English alone, even with a few words in another script", () => {
        expect(
            detectTextLanguage("The word for thanks in Japanese is ありがとう, said politely.")
        ).toBe(undefined)
        expect(detectTextLanguage("A café in Hà Nội")).toBe(undefined)
        expect(detectTextLanguage("```\n12345\n```")).toBe(undefined)
    })

    it("ignores code and tags when weighing the scripts", () => {
        const code = "```ts\nconst greeting = getLocalizedGreetingFromTheServer()\n```"
        expect(detectTextLanguage(`${code}\n\nこれは挨拶です。`)).toBe("ja")
        expect(
            detectTextLanguage(
                '<roleplay><character id="haruka" name="Haruka"><dialogue>おはよう！</dialogue></character></roleplay>'
            )
        ).toBe("ja")
    })
})
