import { describe, it, expect, beforeEach } from "vitest";
import {
    theOneLibSynphony,
    ResetLanguageDataInstance,
    theOneLanguageDataInstance,
} from "./synphony_lib";
import "./bloomSynphonyExtensions";

// BL-10922: a ReaderToolsWords-<lang>.json in Sample Texts stores each word already split into
// graphemes. When the alphabet later gains a digraph ("th"), words loaded from that file must be
// split again with the current alphabet, or they count as decodable once "t" and "h" are taught,
// before "th" is.
describe("sample words loaded from a ReaderToolsWords json", () => {
    // A word list saved while the alphabet had no "th": "moth" was split m-o-t-h.
    const savedBeforeDigraph = JSON.stringify({
        LangName: "English",
        LangID: "en",
        LanguageSortOrder: ["m", "o", "t", "h", "e", "r"],
        ProductivityGPCSequence: [],
        Numbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        GPCS: [],
        VocabularyGroupsDescriptions: [],
        VocabularyGroups: 1,
        group1: [
            {
                Name: "moth",
                GPCForm: ["m", "o", "t", "h"],
                Count: 1,
                Syllables: 1,
            },
        ],
    });

    beforeEach(() => {
        ResetLanguageDataInstance();
        // The alphabet as it is now, with the digraph.
        theOneLanguageDataInstance.addGrapheme([
            "m",
            "o",
            "t",
            "h",
            "th",
            "e",
            "r",
        ]);
    });

    function decodableWith(known: string[]): string[] {
        return theOneLibSynphony.selectGPCWordNamesWithArrayCompare(
            known,
            known,
            true,
            false,
            [1, 2, 3],
            ["group1"],
            [],
        );
    }

    it("a word typed as a sample word is not decodable before th is taught (control)", () => {
        theOneLanguageDataInstance.addWord("moth");
        theOneLibSynphony.processVocabularyGroups();
        expect(decodableWith(["m", "o", "t", "h"])).not.toContain("moth");
        expect(decodableWith(["m", "o", "th"])).toContain("moth");
    });

    it("a word from a saved json is not decodable before th is taught", () => {
        theOneLibSynphony.langDataFromString(savedBeforeDigraph);
        expect(decodableWith(["m", "o", "t", "h"])).not.toContain("moth");
        expect(decodableWith(["m", "o", "th"])).toContain("moth");
    });
});
