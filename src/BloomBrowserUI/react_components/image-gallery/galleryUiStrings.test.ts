import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it, expect } from "vitest";
import { ALL_GALLERY_STRINGS } from "bloom-image-gallery";

// The bloom-image-gallery library asks Bloom to translate every string id in
// ALL_GALLERY_STRINGS each time the Image Chooser opens. An id with no XLF entry
// shows a "Missing l10n" toast in Alpha builds and stays in English for every user,
// and an id whose English differs from the XLF's gets a translation of the wrong
// text. A string the library adds, drops or rewords needs a matching change to
// Bloom's XLF; this test is what notices when the two drift apart.

const englishXlfFolder = path.resolve(
    __dirname,
    "../../../../DistFiles/localization/en",
);

/** Every trans-unit id → its English source, across the English XLF files. */
function readEnglishXlfSources(): Map<string, string> {
    const sources = new Map<string, string>();
    for (const file of fs.readdirSync(englishXlfFolder)) {
        if (!file.endsWith(".xlf")) continue;
        const xml = fs.readFileSync(path.join(englishXlfFolder, file), "utf8");
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        doc.querySelectorAll("trans-unit").forEach((unit) => {
            sources.set(
                unit.getAttribute("id")!,
                unit.querySelector("source")!.textContent!,
            );
        });
    }
    return sources;
}

describe("bloom-image-gallery UI strings", () => {
    it("each has an English XLF entry with the library's English", () => {
        const sources = readEnglishXlfSources();
        // Sanity check that the XLF files were found and read.
        expect(sources.get("Common.OK")).toBe("OK");
        const libraryStrings = Object.entries(ALL_GALLERY_STRINGS);
        expect(libraryStrings.length).toBeGreaterThan(20);

        const problems = libraryStrings.flatMap(([xlfId, english]) => {
            const source = sources.get(xlfId);
            if (source === undefined) return [`${xlfId} is missing`];
            if (source !== english)
                return [
                    `${xlfId} is "${source}" in the XLF but "${english}" in bloom-image-gallery`,
                ];
            return [];
        });
        expect(problems).toEqual([]);
    });
});
