import { describe, it, expect } from "vitest";
import { theOneLibSynphony, setLangData } from "./synphony_lib";

// A language may use characters that are special in regular expressions as letters.
// Until a stage teaches such a letter, a word that contains it is not decodable, and a
// word made only of taught letters still is. (BL-17378; BL-3971 for * ? +)
function setLanguageLetters(letters: string[]) {
    setLangData({
        LangName: "",
        LangID: "",
        LanguageSortOrder: letters,
        ProductivityGPCSequence: [],
        Numbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        GPCS: letters.map((letter) => ({
            GPC: letter,
            GPCuc: letter.toUpperCase(),
            Grapheme: letter,
            Phoneme: letter,
            Category: "other",
            Combining: "false",
            Frequency: 1,
            TokenFreq: 1,
            IPA: "",
            Alt: [],
        })),
    });
}

describe("Decodable check with a regular-expression character as an untaught letter", () => {
    const taughtLetters = ["v", "w", "x", "y", "z"];

    it.each([".", "^", "$", "{", "}", "-", "*", "?", "+", "[", "(", "|"])(
        "a word of taught letters stays decodable when the language also has %s",
        (special) => {
            setLanguageLetters(["a", "b", "t", ...taughtLetters, special]);
            const results = theOneLibSynphony.checkStory(
                [],
                [],
                taughtLetters,
                "at bat wxy",
                "",
            );
            expect(results.possible_words).toEqual(["wxy"]);
        },
    );
});
