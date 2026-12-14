import * as fs from "node:fs";
import * as path from "node:path";
import { expect } from "vitest";

// For tests of a library that Bloom hosts (bloom-table, bloom-image-gallery). Such a library
// shows whatever Bloom's XLF holds for each of its string ids. A string the library adds in a
// later version, or whose English it changes, must get an XLF entry here, or Bloom shows it in
// English to every user (and a "Missing l10n" toast in Alpha builds); an id whose English
// differs gets a translation of the wrong text.

const englishXlfFolder = path.resolve(
    __dirname,
    "../../../DistFiles/localization/en",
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

/**
 * Expect every one of `libraryStrings` (XLF id → the library's English) to have a trans-unit
 * in the English XLF with the same English. `minimumCount` guards against a table that was
 * not read at all.
 */
export function expectXlfMatches(
    libraryStrings: Record<string, string>,
    libraryName: string,
    minimumCount: number,
): void {
    const entries = Object.entries(libraryStrings);
    expect(entries.length).toBeGreaterThan(minimumCount);
    const sources = readEnglishXlfSources();
    // Sanity check that the XLF files were found and read.
    expect(sources.get("Common.OK")).toBe("OK");
    const mismatches = entries.flatMap(([xlfId, english]) => {
        const source = sources.get(xlfId);
        if (source === undefined) return [`${xlfId} is missing`];
        if (source !== english)
            return [
                `${xlfId} is "${source}" in the XLF but "${english}" in ${libraryName}`,
            ];
        return [];
    });
    expect(mismatches).toEqual([]);
}
