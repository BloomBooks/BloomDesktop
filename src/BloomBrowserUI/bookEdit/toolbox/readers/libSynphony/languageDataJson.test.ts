import { describe, it, expect } from "vitest";
import { LanguageData, theOneLibSynphony } from "./synphony_lib";

// ReaderToolsModel.beginSetTextsList posts theOneLanguageDataInstance to
// readers/io/synphonyLanguageData, and axios turns the object into the request body with
// JSON.stringify. Bloom writes that body to ReaderToolsWords-<lang>.json, which a Reader
// Template Bloom Pack carries to other computers as their sample words (BL-17555).
describe("LanguageData as JSON", () => {
    it("JSON.stringify keeps the words, so that they can be read back as sample words", () => {
        const langData = new LanguageData();
        langData.addWord(["ear", "era", "rare"]);
        expect(langData.group1.map((w) => w.Name)).toEqual([
            "ear",
            "era",
            "rare",
        ]);

        const json = JSON.stringify(langData);

        // ReaderToolsModel.addWordsFromFile reads a file as language data only when it
        // starts this way; anything else it reads as a list of words.
        expect(json.substring(0, 12)).toBe('{"LangName":');
        const readBack = theOneLibSynphony.parseLangDataString(json);
        expect(readBack.group1.map((w) => w.Name)).toEqual([
            "ear",
            "era",
            "rare",
        ]);
    });
});
