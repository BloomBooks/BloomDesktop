// The reader-tools BloomPacks that the manual test "Decodable Reader and Leveled Reader Quick
// Test" (Test Case ID 414) installs, kept unpacked under fixtures/readerToolsPacks without their
// pictures, and the steps that put one into a test's collection.
//
// Installing a BloomPack for real runs only in a Bloom started with the pack's path. So a test puts
// what the install would give the collection straight into the collection's own folder, where a collection
// keeps them: the pack's reader settings file and Allowed Words folder in the collection folder
// (DecodableReaderToolSettings.CopyRelevantNewReaderSettings copies them there from the installed
// pack), its words file in the collection's Sample Texts folder (ReadersApi.GetSampleTextsList
// copies it there from the installed pack while that folder is empty), and copies of the pack's
// books, standing in for derivatives made from them.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { getWordsMarkedNotDecodable } from "./readerTools";
import { editablePageFrame, editBook } from "./bookMaking";
import { toolboxFrame } from "./toolbox";
import type { IBloomApp } from "../fixtures/bloomTest";
import { expect } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { copyFolder } from "./folders";

/** The packs, by the folder that each one's collection unpacks to. */
export type ReaderToolsPack =
    | "French Decodable Leveled"
    | "Turka Decodable"
    | "English Decodable";

const kPacksFolder = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "readerToolsPacks",
);

/** The folder holding a pack's collection, unpacked as installing the pack would write it. */
export function readerToolsPackFolder(pack: ReaderToolsPack): string {
    return Path.join(kPacksFolder, pack);
}

/**
 * Put a reader-tools pack's reader settings and the named books of its collection into the
 * collection at `collectionDir`, as installing the pack and making a book from each would.
 * Call it while Bloom is closed (inside bloomApp.restart's callback), so that Bloom reads the
 * settings and finds the books when it starts. Returns each book's new folder, in the order given.
 */
export function addReaderToolsPackToCollection(
    collectionDir: string,
    pack: ReaderToolsPack,
    books: string[],
): string[] {
    const packFolder = readerToolsPackFolder(pack);
    for (const name of fs.readdirSync(packFolder)) {
        const from = Path.join(packFolder, name);
        if (/^ReaderToolsSettings-.*\.json$/.test(name))
            fs.copyFileSync(from, Path.join(collectionDir, name));
        else if (/^ReaderToolsWords-.*\.json$/.test(name)) {
            const sampleTexts = Path.join(collectionDir, "Sample Texts");
            fs.mkdirSync(sampleTexts, { recursive: true });
            fs.copyFileSync(from, Path.join(sampleTexts, name));
        } else if (name === "Allowed Words")
            copyFolder(from, Path.join(collectionDir, name));
    }
    return books.map((book) => {
        const from = Path.join(packFolder, book);
        if (!fs.existsSync(from))
            throw new Error(
                `The pack "${pack}" has no book folder "${book}". It has: ${fs
                    .readdirSync(packFolder)
                    .join(", ")}.`,
            );
        const to = Path.join(collectionDir, book);
        copyFolder(from, to);
        return to;
    });
}

/**
 * The words of the page being edited that one of the reader tools' highlights covers, sorted. The
 * tools paint their marks with CSS custom highlights named in readerHighlights.ts, over the text
 * rather than in it.
 */
export async function getWordsInReaderHighlight(
    page: Page,
    highlight:
        | "bloom-reader-word-not-decodable"
        | "bloom-reader-sight-word"
        | "bloom-reader-sentence-too-long"
        | "bloom-reader-word-too-long",
): Promise<string[]> {
    const words = await editablePageFrame(page).evaluate((name) => {
        const ranges = (
            CSS as unknown as {
                highlights?: Map<string, Iterable<Range>>;
            }
        ).highlights?.get(name);
        return ranges ? [...ranges].map((range) => range.toString()) : [];
    }, highlight);
    return words.sort();
}

/**
 * Wait until one of the reader tools' highlights covers exactly these pieces of text, in any
 * order, with runs of white space read as one space. The page may still be reloading when this
 * starts (a reader tool's change of stage or level can reload it), so a read that meets a page
 * being replaced just counts as not there yet.
 */
export async function expectReaderHighlight(
    page: Page,
    highlight: Parameters<typeof getWordsInReaderHighlight>[1],
    expected: string[],
    message: string,
): Promise<void> {
    await expect
        .poll(
            async () => {
                try {
                    return (await getWordsInReaderHighlight(page, highlight))
                        .map((text) => text.replace(/\s+/g, " ").trim())
                        .sort();
                } catch (error) {
                    if (/Execution context was destroyed/.test(String(error)))
                        return undefined;
                    throw error;
                }
            },
            { timeout: slowed(15000), message },
        )
        .toEqual([...expected].sort());
}

/** Wait until the Decodable Reader marks exactly these words, in any order, as not decodable. */
export async function expectMarkedNotDecodable(
    page: Page,
    words: string[],
    message: string,
): Promise<void> {
    await expect
        .poll(async () => getWordsMarkedNotDecodable(page), {
            timeout: slowed(15000),
            message,
        })
        .toEqual([...words].sort());
}

/**
 * Restart Bloom with a reader-tools pack's settings and one of its books added to the collection
 * (see addReaderToolsPackToCollection), and open that book in the Edit tab. Returns the restarted
 * Bloom's page, which replaces the `page` fixture, and the book's folder.
 */
export async function openReaderToolsPackBook(
    bloomApp: IBloomApp,
    pack: ReaderToolsPack,
    book: string,
): Promise<{ page: Page; book: string }> {
    let folder = "";
    const page = await bloomApp.restart(() => {
        [folder] = addReaderToolsPackToCollection(
            bloomApp.collectionDir,
            pack,
            [book],
        );
    });
    await editBook(page, folder);
    return { page, book: folder };
}

/** The figures of the Leveled Reader's panel that a test of a whole book compares. */
export interface ILeveledReaderStats {
    wordsThisPage?: string;
    longestSentenceThisPage?: string;
    longestWordThisPage?: string;
    sentencesThisPage?: string;
    wordsInBook?: string;
    wordsPerPageInBook?: string;
    uniqueWordsInBook?: string;
    longestSentenceInBook?: string;
    averageWordsPerSentence?: string;
    averageWordsPerPage?: string;
    longestWordInBook?: string;
    averageLettersPerWord?: string;
    sentencesInBook?: string;
    averageSentencesPerPage?: string;
}

const kStatTestIds: { [key in keyof ILeveledReaderStats]-?: string } = {
    wordsThisPage: "leveled-reader-words-this-page",
    longestSentenceThisPage: "leveled-reader-longest-sentence-this-page",
    longestWordThisPage: "leveled-reader-longest-word-this-page",
    sentencesThisPage: "leveled-reader-sentences-this-page",
    wordsInBook: "leveled-reader-words-in-book",
    wordsPerPageInBook: "leveled-reader-words-per-page-in-book",
    uniqueWordsInBook: "leveled-reader-unique-words-in-book",
    longestSentenceInBook: "leveled-reader-longest-sentence-in-book",
    averageWordsPerSentence: "leveled-reader-average-words-per-sentence",
    averageWordsPerPage: "leveled-reader-average-words-per-page",
    longestWordInBook: "leveled-reader-longest-word-in-book",
    averageLettersPerWord: "leveled-reader-average-letters-per-word",
    sentencesInBook: "leveled-reader-sentences-in-book",
    averageSentencesPerPage: "leveled-reader-average-sentences-per-page",
};

/**
 * Read the named figures (the Actual column) from the Leveled Reader's panel. The panel has to be
 * showing; see expandReaderTool.
 */
export async function readLeveledReaderStats(
    page: Page,
    which: (keyof ILeveledReaderStats)[],
): Promise<ILeveledReaderStats> {
    const stats: ILeveledReaderStats = {};
    for (const key of which)
        stats[key] =
            (
                await toolboxFrame(page)
                    .getByTestId(kStatTestIds[key])
                    .textContent()
            )?.trim() ?? "";
    return stats;
}

/** Wait until the Leveled Reader's panel shows exactly these figures. */
export async function expectLeveledReaderStats(
    page: Page,
    expected: ILeveledReaderStats,
    message: string,
): Promise<void> {
    const which = Object.keys(expected) as (keyof ILeveledReaderStats)[];
    await expect
        .poll(async () => readLeveledReaderStats(page, which), {
            timeout: slowed(15000),
            message,
        })
        .toEqual(expected);
}
