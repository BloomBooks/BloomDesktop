// A spreadsheet keeps each page's type. More > Export to Spreadsheet... writes the type of each
// page (its label in the Add Page dialog, such as "Image in Middle") in the "[page type]" column,
// and More > Import Content from Spreadsheet... builds the book's pages from those types: imported
// back into the same book, every page keeps its type and its place, and imported into a new blank
// book, the new book gets pages of the same types, in the same order, holding the same text and
// pictures.
//
// Automates the manual test "Spreadsheet Page Type Handling" (Test Case ID 636). Its Notion card
// has no steps, only "Something to test 'Page Type'" and a note quoted from the Bloom docs: "the
// spreadsheet will be imported back into the original book or into a duplicate of the original.
// In this way, the original structure of each page will be maintained. You can also import a
// spreadsheet into a new blank book. In this case, however, the original page structure will not
// be maintained." That note predates the "[page type]" column (John Thomson, BL-11542, 2023):
// since then SpreadsheetImporter.InsertDefaultPageIfNeeded makes each new page from the template
// page whose label the row names, so a new blank book gets the original's page types too. The test
// checks that, as Bloom is meant to work now.
//
// The test has no spreadsheet program to drive, so it changes the text of the spreadsheet by
// rewriting the file (helpers/spreadsheetEditing.ts).

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    findBookFolderById,
    readBookId,
    selectBook,
} from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, picturePixels } from "../helpers/images";
import {
    exportSelectedBookToSpreadsheet,
    importSpreadsheetIntoSelectedBook,
    readSpreadsheetRows,
    type ISpreadsheetProgress,
} from "../helpers/spreadsheet";
import { changeSpreadsheetTexts } from "../helpers/spreadsheetEditing";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "spreadsheet-page-types",
        languages: ["en"],
        // The spreadsheet commands need a Local Community subscription or better.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

/**
 * The pages that the test adds to a new Basic Book, by their label in the Add Page dialog: pages
 * of text only, of a picture only, and of text and a picture laid out in two different ways, so
 * that a page made from the wrong template cannot hold the same boxes by chance.
 */
const kAddedPageTypes = [
    "Just Text",
    "Image in Middle",
    "Just an Image",
    "Basic Text & Image",
];

/** The text boxes of a page, as the Edit tab finds them: those outside a picture's canvas. */
const kTextGroup =
    ".bloom-translationGroup:not(.bloom-canvas .bloom-translationGroup)";

/** The labels of an export's columns, which the import reads (InternalSpreadsheet.cs). */
const kRowTypeColumnLabel = "[row type]";
const kPageContentRowLabel = "[page content]";
const kPageTypeColumnLabel = "[page type]";
const kPageNumberColumnLabel = "(exported page)";

/** The name Bloom gives an image slot that has no picture yet. */
const kPlaceholder = "placeHolder.png";

/** One content page of a book, as its saved file has it. */
interface IPageOnDisk {
    id: string;
    /** The page's label in the Add Page dialog (its English .pageLabel). */
    type: string;
    /** The English text of each of the page's text boxes, in order, "" for an empty one. */
    texts: string[];
    /** The file name of the picture in each of the page's image slots, in order. */
    pictures: string[];
}

/**
 * The content pages of the book in `bookFolder` (front and back matter left out), as its saved
 * file has them. `page` is used only as a DOM parser.
 */
async function readContentPages(
    page: Page,
    bookFolder: string,
): Promise<IPageOnDisk[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, textGroup }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            const tidy = (text: string | null) =>
                (text ?? "").replace(/[ \t\r\n\f]+/g, " ").trim();
            return Array.from(
                dom.querySelectorAll(
                    ".bloom-page:not(.bloom-frontMatter):not(.bloom-backMatter)",
                ),
            ).map((p) => ({
                id: p.id,
                type: tidy(
                    p.querySelector(".pageLabel[lang='en']")?.textContent ?? "",
                ),
                texts: Array.from(p.querySelectorAll(textGroup)).map((group) =>
                    tidy(
                        group.querySelector(".bloom-editable[lang='en']")
                            ?.textContent ?? "",
                    ),
                ),
                pictures: Array.from(
                    p.querySelectorAll(
                        ".bloom-canvas img, .bloom-imageContainer img",
                    ),
                ).map(
                    (img) =>
                        decodeURIComponent(img.getAttribute("src") ?? "")
                            .split("/")
                            .pop()!,
                ),
            }));
        },
        { source: html, textGroup: kTextGroup },
    );
}

/** The page type that each content page's rows give in the spreadsheet, one per page, in order. */
async function readPageTypesInSpreadsheet(
    page: Page,
    spreadsheetPath: string,
): Promise<string[]> {
    const rows = await readSpreadsheetRows(page, spreadsheetPath);
    const labels = rows[0] ?? [];
    const rowType = labels.indexOf(kRowTypeColumnLabel);
    const pageType = labels.indexOf(kPageTypeColumnLabel);
    const pageNumber = labels.indexOf(kPageNumberColumnLabel);
    expect(
        [rowType, pageType, pageNumber].every((index) => index >= 0),
        `the spreadsheet should have "${kRowTypeColumnLabel}", "${kPageTypeColumnLabel}" and "${kPageNumberColumnLabel}" columns; its labels are ${JSON.stringify(labels)}`,
    ).toBe(true);
    const typeOfPage = new Map<string, string>();
    for (const row of rows.slice(2)) {
        if (row[rowType] !== kPageContentRowLabel) continue;
        const number = row[pageNumber] ?? "";
        if (!typeOfPage.has(number))
            typeOfPage.set(number, row[pageType] ?? "");
    }
    return Array.from(typeOfPage.values());
}

/** Fail with what the import said when it reported an error or a warning. */
function expectCleanImport(progress: ISpreadsheetProgress) {
    expect(
        [...progress.errors, ...progress.warnings],
        `The import said:\n${progress.messages.join("\n")}`,
    ).toEqual([]);
}

/** Fail unless every image slot of `pages`, in the book at `bookFolder`, shows the picture at `picturePath`. */
async function expectEveryPictureToBe(
    page: Page,
    bookFolder: string,
    pages: IPageOnDisk[],
    picturePath: string,
) {
    const expected = await picturePixels(page, picturePath);
    for (const p of pages)
        for (const picture of p.pictures) {
            const path = Path.join(bookFolder, picture);
            expect(
                fs.existsSync(path),
                `the "${p.type}" page shows ${picture}, which should be in the book's folder`,
            ).toBe(true);
            expect(
                await picturePixels(page, path),
                `the "${p.type}" page's ${picture} should be the picture chosen for it`,
            ).toBe(expected);
        }
}

/** What a page should hold after an import, without its id. */
function contentOf(pages: IPageOnDisk[]) {
    return pages.map(({ type, texts, pictures }) => ({
        type,
        texts,
        hasPictures: pictures.map((p) => p !== kPlaceholder),
    }));
}

test("pages keep their page types through a spreadsheet, imported into the same book or into a new blank book [Test Case ID 636]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(900000));
    const page = bloomApp.page;

    const bookId = await step(
        "Make a book with pages of several types, and fill in their text and pictures",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            for (const type of kAddedPageTypes)
                await addPage(page, type, 1, "Basic Book");
            const contentPages = await getContentPages(page);
            for (const [pageIndex, contentPage] of contentPages.entries()) {
                await goToPage(page, contentPage.id);
                const frame = editablePageFrame(page);
                const boxes = await frame.locator(kTextGroup).count();
                for (let box = 0; box < boxes; box++)
                    await typeInGroup(
                        page,
                        kTextGroup,
                        "en",
                        `TC-636 page ${pageIndex + 1} box ${box + 1}`,
                        box,
                    );
                if ((await frame.locator(".bloom-canvas img").count()) > 0)
                    await chooseImageFile(page, kPicture);
            }
            return readBookId(folder);
        },
    );
    if (!bookId) throw new Error("The book was never made.");
    const book = () => findBookFolderById(bloomApp.collectionDir, bookId);

    const original = await step(
        "Check the saved book has the pages of each type, with their text and pictures",
        async () => {
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            const pages = await readContentPages(page, book());
            const types = pages.map((p) => p.type);
            for (const type of kAddedPageTypes)
                expect(
                    types,
                    `Sanity check: the book should have the "${type}" page the test added`,
                ).toContain(type);
            expect(
                new Set(types).size,
                `Sanity check: the book's pages should be of several types, so that a page of the wrong type would show; they are ${JSON.stringify(types)}`,
            ).toBeGreaterThanOrEqual(kAddedPageTypes.length);
            for (const p of pages) {
                expect(
                    p.texts.every((text) => text !== "") ||
                        p.pictures.length > 0,
                    `Sanity check: the "${p.type}" page should hold something`,
                ).toBe(true);
                expect(
                    p.texts.every((text) => text.startsWith("TC-636 ")),
                    `Sanity check: every text box of the "${p.type}" page should hold the text typed in it; they hold ${JSON.stringify(p.texts)}`,
                ).toBe(true);
                expect(
                    p.pictures.every((picture) => picture !== kPlaceholder),
                    `Sanity check: every image slot of the "${p.type}" page should hold the picture chosen for it; they hold ${JSON.stringify(p.pictures)}`,
                ).toBe(true);
            }
            expect(
                pages.some((p) => p.pictures.length > 0) &&
                    pages.some((p) => p.pictures.length === 0),
                "Sanity check: the book should have pages with and without a picture",
            ).toBe(true);
            return pages;
        },
    );
    if (!original) throw new Error("The book's pages were not read.");

    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const spreadsheet = await step("Export it to a spreadsheet", async () => {
        await selectBook(page, book());
        const path = await exportSelectedBookToSpreadsheet(page, exportFolder);
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem while the book is made and exported",
        ).toEqual([]);
        return path;
    });
    if (!spreadsheet) throw new Error("The book was not exported.");

    await step(
        "Check the spreadsheet gives each page's type in its Page Type column",
        async () => {
            expect(await readPageTypesInSpreadsheet(page, spreadsheet)).toEqual(
                original.map((p) => p.type),
            );
        },
    );

    const newBookId = await step("Make a new blank book", async () => {
        const id = readBookId(await makeBookFromTemplate(page, "Basic Book"));
        await switchTab(page, "collection");
        return id;
    });
    if (!newBookId) throw new Error("No new book was made.");
    const newBook = () => findBookFolderById(bloomApp.collectionDir, newBookId);

    await step("Import the spreadsheet into the new book", async () => {
        await selectBook(page, newBook());
        expectCleanImport(
            await importSpreadsheetIntoSelectedBook(page, spreadsheet),
        );
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem during the import into the new book",
        ).toEqual([]);
    });

    await step(
        "Check the new book has pages of the original's types, in its order, with its text and pictures",
        async () => {
            const imported = await readContentPages(page, newBook());
            expect(
                imported.map((p) => p.type),
                "the new book's pages should have the original's page types, in its order",
            ).toEqual(original.map((p) => p.type));
            expect(
                contentOf(imported),
                "each of the new book's pages should hold the original page's text, and a picture in each of its image slots",
            ).toEqual(contentOf(original));
            await expectEveryPictureToBe(page, newBook(), imported, kPicture);
        },
    );

    // Change every text, so that the check below can tell imported text from the text the book
    // already had.
    const changedTexts: Record<string, string> = {};
    for (const p of original)
        for (const text of p.texts)
            changedTexts[text] = text.replace("TC-636 ", "TC-636 changed ");
    await step("Change the text in the spreadsheet", async () => {
        changeSpreadsheetTexts(spreadsheet, changedTexts, spreadsheet);
    });

    await step(
        "Import the spreadsheet back into the original book",
        async () => {
            await selectBook(page, book());
            expectCleanImport(
                await importSpreadsheetIntoSelectedBook(page, spreadsheet),
            );
            expect(
                bloomApp.takeNonFatalProblems(),
                "Bloom should report no problem during the import into the original book",
            ).toEqual([]);
        },
    );

    await step(
        "Check the original book still has the same pages, each of its type, with the changed text",
        async () => {
            const after = await readContentPages(page, book());
            expect(
                after.map((p) => ({ id: p.id, type: p.type })),
                "the original book should still have its own pages, each of the type it had, in the same order",
            ).toEqual(original.map((p) => ({ id: p.id, type: p.type })));
            expect(
                after.map((p) => p.texts),
                "each page should hold the text changed in the spreadsheet",
            ).toEqual(
                original.map((p) => p.texts.map((text) => changedTexts[text])),
            );
            // The import copies each picture in from the spreadsheet's folder under a new name
            // (bird3.png for bird.png), so the check is on what each slot shows.
            expect(
                contentOf(after).map((p) => p.hasPictures),
                "each page should still have a picture in each of its image slots",
            ).toEqual(contentOf(original).map((p) => p.hasPictures));
            await expectEveryPictureToBe(page, book(), after, kPicture);
        },
    );
});
