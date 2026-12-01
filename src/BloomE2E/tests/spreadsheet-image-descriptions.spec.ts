// A picture's descriptions in two languages, each with its recording, come through a spreadsheet:
// the book is exported with More > Export to Spreadsheet..., then the spreadsheet is imported with
// More > Import Content from Spreadsheet... into a new blank book, whose picture has the same
// description in each language, each sentence with the recording it had.
//
// Automates the manual test "Spreadsheet Preserves Image Descriptions" (Test Case ID 627).
//
// A person records with a microphone; the test gives each sentence the Talking Book tool marked a
// recording file, as a recording would (addNarration in helpers/talkingBook.ts), a different one
// for each sentence so that recordings swapped between sentences or languages show.
//
// Bloom opens the exported spreadsheet in the machine's spreadsheet program and brings it to the
// front, under --dont-disturb too, so the test does not run where it would take a developer's
// keyboard; see "Export to Spreadsheet opens the spreadsheet" in AUTOMATION-DEBT.md.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    editBook,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import {
    findBookFolderById,
    readBookId,
    selectBook,
} from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    exportSelectedBookToSpreadsheet,
    importSpreadsheetIntoSelectedBook,
} from "../helpers/spreadsheet";
import {
    addNarration,
    narrationFilePath,
    sampleNarrationFile,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "spreadsheet-image-descriptions",
        languages: ["en", "fr"],
        // The spreadsheet commands need a Local Community subscription or better.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.skip(
    launchWithDontDisturb(),
    "Bloom opens the exported spreadsheet in the machine's spreadsheet program and brings it to " +
        "the front, which would take the keyboard. Run with BLOOM_E2E_DONT_DISTURB=0.",
);

const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

/** The picture's description in each language, two sentences each, so each has two recordings. */
const kDescriptions: Record<string, string[]> = {
    en: ["A small bird sits on a branch.", "It looks at the sky."],
    fr: ["Un petit oiseau est sur une branche.", "Il regarde le ciel."],
};
const kLanguages = Object.keys(kDescriptions);

/** One language's description of the content page's picture, as a saved book file has it. */
interface IDescriptionOnDisk {
    text: string;
    /** The id and text of each sentence the Talking Book tool marked for recording. */
    sentences: { id: string; text: string }[];
}

/**
 * The description in each language of the picture of the one content page of the book in
 * `bookFolder`, as its saved file has it: a map from language tag to description, holding every
 * language that has a description box with text. `page` is used only as a DOM parser.
 */
async function readSavedDescriptions(
    page: Page,
    bookFolder: string,
): Promise<Record<string, IDescriptionOnDisk>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const found = await page.evaluate(
        ({ source, group }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            const groups = Array.from(
                dom.querySelectorAll(
                    `.bloom-page:not(.bloom-frontMatter):not(.bloom-backMatter) .bloom-canvas ${group}`,
                ),
            );
            if (groups.length !== 1)
                return `${groups.length} picture description groups`;
            const normalize = (text: string) =>
                text
                    .replace(/[​﻿]/g, "")
                    .replace(/[ \t\r\n\f]+/g, " ")
                    .trim();
            const result: Record<
                string,
                { text: string; sentences: { id: string; text: string }[] }
            > = {};
            for (const box of Array.from(
                groups[0].querySelectorAll<HTMLElement>(
                    ".bloom-editable[lang]",
                ),
            )) {
                const text = normalize(box.textContent ?? "");
                if (!text) continue;
                result[box.getAttribute("lang")!] = {
                    text,
                    sentences: Array.from(
                        box.querySelectorAll(".audio-sentence[id]"),
                    ).map((s) => ({
                        id: s.id,
                        text: normalize(s.textContent ?? ""),
                    })),
                };
            }
            return result;
        },
        { source: html, group: kImageDescriptionGroup },
    );
    if (typeof found === "string")
        throw new Error(
            `The book in ${bookFolder} should have one content page with one described picture; it has ${found}.`,
        );
    return found as Record<string, IDescriptionOnDisk>;
}

/** A SHA-1 of the file's bytes, or a note that it is missing, for a message to name. */
function fileHash(path: string): string {
    if (!fs.existsSync(path)) return `missing: ${path}`;
    return crypto
        .createHash("sha1")
        .update(fs.readFileSync(path))
        .digest("hex");
}

/** A hash of each sentence's recording, by language, in sentence order. */
function recordingHashes(
    bookFolder: string,
    descriptions: Record<string, IDescriptionOnDisk>,
): Record<string, string[]> {
    return Object.fromEntries(
        Object.entries(descriptions).map(([lang, description]) => [
            lang,
            description.sentences.map((s) =>
                fileHash(narrationFilePath(bookFolder, s.id)),
            ),
        ]),
    );
}

test("a picture's descriptions in two languages keep their text and recordings through a spreadsheet [Test Case ID 627]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(600000);
    const page = bloomApp.page;

    const original = await step(
        "Make a book whose page has a picture described in English and French, and record both descriptions",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await enableToolForBook(page, bookFolder, "imageDescription");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await setContentLanguages(page, kLanguages);
            await chooseImageFile(page, PICTURE);
            await openImageDescriptionTool(page);
            for (const lang of kLanguages)
                await typeInGroup(
                    page,
                    kImageDescriptionGroup,
                    lang,
                    kDescriptions[lang].join(" "),
                );
            await waitForSnapshotStreamIdle(page);

            // Recording needs a microphone, which a test has not got: addNarration puts a
            // recording under each id the tool gave a sentence, where Bloom's own would go.
            await expandToolByHeader(page, "talkingBook");
            for (const lang of kLanguages) {
                const ids = await waitForSentencesMarked(
                    page,
                    kImageDescriptionGroup,
                    lang,
                    kDescriptions[lang],
                );
                const narrated = await addNarration(page, bookFolder, lang);
                expect(
                    [...narrated].sort(),
                    `test setup: every ${lang} recording on the page is the description's`,
                ).toEqual([...ids].sort());
            }
            // Each sentence a recording of its own, so that recordings swapped between sentences
            // or languages show: the sample played once, twice, three times and four times.
            const ids = await editablePageFrame(page)
                .locator(`${kImageDescriptionGroup} .audio-sentence[id]`)
                .evaluateAll((elements) => elements.map((e) => e.id));
            const sample = fs.readFileSync(Path.resolve(sampleNarrationFile));
            ids.forEach((id, index) =>
                fs.writeFileSync(
                    narrationFilePath(bookFolder, id),
                    Buffer.concat(Array(index + 1).fill(sample)),
                ),
            );
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            return bookFolder;
        },
    );
    if (!original) throw new Error("The book was not made.");
    const originalDescriptions = await readSavedDescriptions(page, original);
    const originalRecordings = recordingHashes(original, originalDescriptions);

    await step(
        "Check the saved book has both descriptions, each sentence with its own recording",
        () => {
            // Without this the round trip below could pass on a book that never had them.
            expect(
                Object.fromEntries(
                    Object.entries(originalDescriptions).map(([lang, d]) => [
                        lang,
                        d.sentences.map((s) => s.text),
                    ]),
                ),
                "the saved picture should be described in English and French, each marked as two recorded sentences",
            ).toEqual(kDescriptions);
            const all = Object.values(originalRecordings).flat();
            for (const hash of all) expect(hash).not.toMatch(/^missing/);
            expect(
                new Set(all).size,
                "each description sentence should have a recording of its own",
            ).toBe(all.length);
        },
    );

    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const spreadsheet = await step("Export it to a spreadsheet", async () => {
        await switchTab(page, "collection");
        await selectBook(page, original);
        return exportSelectedBookToSpreadsheet(page, exportFolder);
    });
    if (!spreadsheet) throw new Error("The book was not exported.");

    const newBookId = await step("Make a new blank book", async () => {
        return readBookId(await makeBookFromTemplate(page, "Basic Book"));
    });
    if (!newBookId) throw new Error("No new book was made.");

    const progress = await step(
        "Import the spreadsheet into the new book",
        async () => {
            await switchTab(page, "collection");
            await selectBook(
                page,
                findBookFolderById(bloomApp.collectionDir, newBookId),
            );
            return importSpreadsheetIntoSelectedBook(page, spreadsheet);
        },
    );
    if (!progress) throw new Error("The spreadsheet was not imported.");

    await step("Check the import reported no problem", () => {
        expect(
            [...progress.errors, ...progress.warnings],
            `The import said:\n${progress.messages.join("\n")}`,
        ).toEqual([]);
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem during the round trip",
        ).toEqual([]);
    });

    await step(
        "Check the new book's picture has both descriptions with the same recordings",
        async () => {
            const imported = findBookFolderById(
                bloomApp.collectionDir,
                newBookId,
            );
            const importedDescriptions = await readSavedDescriptions(
                page,
                imported,
            );
            expect(
                Object.fromEntries(
                    Object.entries(importedDescriptions).map(([lang, d]) => [
                        lang,
                        d.text,
                    ]),
                ),
                "the new book's picture should have the same description in each language",
            ).toEqual(
                Object.fromEntries(
                    Object.entries(originalDescriptions).map(([lang, d]) => [
                        lang,
                        d.text,
                    ]),
                ),
            );
            for (const lang of kLanguages)
                expect(
                    importedDescriptions[lang].sentences.map((s) => s.text),
                    `the new book's ${lang} description should be marked as the same recorded sentences`,
                ).toEqual(kDescriptions[lang]);
            expect(
                recordingHashes(imported, importedDescriptions),
                "each description sentence of the new book should play the recording it had in the original",
            ).toEqual(originalRecordings);
        },
    );

    await step(
        "Open the new book's page and check the Image Description tool shows both descriptions",
        async () => {
            const imported = findBookFolderById(
                bloomApp.collectionDir,
                newBookId,
            );
            await editBook(page, imported);
            await enableToolForBook(page, imported, "imageDescription");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await setContentLanguages(page, kLanguages);
            await openImageDescriptionTool(page);
            for (const lang of kLanguages)
                await expect(
                    editablePageFrame(page).locator(
                        `${kImageDescriptionGroup} .bloom-editable[lang="${lang}"]`,
                    ),
                    `the new book's page should show the ${lang} description`,
                ).toHaveText(kDescriptions[lang].join(" "), {
                    timeout: 30000,
                    useInnerText: true,
                });
        },
    );
});
