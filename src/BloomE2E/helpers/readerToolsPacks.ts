// The reader-tools BloomPacks that the manual test "Decodable Reader and Leveled Reader Quick
// Test" (Test Case ID 414) installs, kept unpacked under fixtures/readerToolsPacks without their
// pictures, and the steps that put one into a test's collection.
//
// Installing a BloomPack for real runs only in a Bloom started with the pack's path, and writes
// into the machine's own %LOCALAPPDATA%\SIL\Bloom (the pack's collection under Collections, its
// reader settings beside them), which the developer's Bloom shares. So a test puts what the
// install would give the collection straight into the collection's own folder: the pack's reader
// settings files and Allowed Words folder, where a collection keeps them
// (DecodableReaderToolSettings.CopyRelevantNewReaderSettings copies them there from the installed
// pack), and copies of the pack's books, standing in for derivatives made from them.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { getWordsMarkedNotDecodable } from "./readerTools";
import { editablePageFrame, editBook } from "./bookMaking";
import type { IBloomApp } from "../fixtures/bloomTest";
import { expect } from "@playwright/test";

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
    const packFolder = Path.join(kPacksFolder, pack);
    for (const name of fs.readdirSync(packFolder)) {
        const from = Path.join(packFolder, name);
        if (/^ReaderTools.*\.json$/.test(name))
            fs.copyFileSync(from, Path.join(collectionDir, name));
        else if (name === "Allowed Words")
            fs.cpSync(from, Path.join(collectionDir, name), {
                recursive: true,
            });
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
        fs.cpSync(from, to, { recursive: true });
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

/** Wait until the Decodable Reader marks exactly these words, in any order, as not decodable. */
export async function expectMarkedNotDecodable(
    page: Page,
    words: string[],
    message: string,
): Promise<void> {
    await expect
        .poll(async () => getWordsMarkedNotDecodable(page), {
            timeout: 15000,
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
