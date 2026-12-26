// A Canvas page goes through a spreadsheet: More > Export to Spreadsheet... writes its picture and
// the text of each canvas element, and More > Import Content from Spreadsheet... brings the page
// back with its speech bubble and caption still canvas elements holding their text, or warns that
// it cannot.
//
// Automates the manual test "Spreadsheet Canvas Page Handling" (Test Case ID 641). The case's
// Notion card has no steps, only its summary: "Canvas pages should be round-tripped (or warned
// about?)". Andrew Polk decided in the Greenhouse that the test imports the spreadsheet both ways
// a person does: into a new blank book, and back into the same book after changing its text in
// the spreadsheet. The import into a new book waits for BL-16813.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import type { StepFunction } from "../helpers/caption";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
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
} from "../helpers/spreadsheet";
import { changeSpreadsheetTexts } from "../helpers/spreadsheetEditing";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "spreadsheet-canvas-page",
        languages: ["en"],
        // Spreadsheet export and import, and canvas elements, need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);
const kBubbleText = "TC-641 what the bubble says";
const kCaptionText = "TC-641 what the caption says";

/** The first column labels of an export, which the import reads (InternalSpreadsheet.cs). */
const kRowTypeColumnLabel = "[row type]";
const kPageContentRowLabel = "[page content]";
const kEnglishColumnLabel = "[en]";

/** One canvas element of a page, as the book's saved file has it. */
interface ICanvasElementOnDisk {
    /** The bubble's shape (its data-bubble "style"), such as "speech" or "caption"; "" for none. */
    shape: string;
    /** The element's place and size on the canvas, from its style. */
    left: string;
    top: string;
    width: string;
    height: string;
    /** The element's English text, "" for one with none. */
    text: string;
    /** The file name of the element's picture, "" for one with none. */
    picture: string;
}

/** One content page of a book, as its saved file has it. */
interface IPageOnDisk {
    id: string;
    /** The template page it was made from (data-pagelineage). */
    lineage: string;
    canvasElements: ICanvasElementOnDisk[];
    /** The English text of every box of the page that is not in a canvas element. */
    otherTexts: string[];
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
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        const tidy = (text: string | null) =>
            (text ?? "").replace(/[ \t\r\n\f]+/g, " ").trim();
        const englishText = (within: Element) =>
            Array.from(within.querySelectorAll(".bloom-editable[lang='en']"))
                .map((box) => tidy(box.textContent))
                .filter((text) => text !== "")
                .join(" ");
        return Array.from(
            dom.querySelectorAll(
                ".bloom-page:not(.bloom-frontMatter):not(.bloom-backMatter)",
            ),
        ).map((p) => {
            const elements = Array.from(
                p.querySelectorAll<HTMLElement>(".bloom-canvas-element"),
            );
            return {
                id: p.id,
                lineage: p.getAttribute("data-pagelineage") ?? "",
                canvasElements: elements.map((element) => {
                    // data-bubble is Comical's JSON-ish spec, with ` for quotes.
                    const bubble = (
                        element.getAttribute("data-bubble") ?? ""
                    ).replace(/`/g, '"');
                    let shape = "";
                    try {
                        shape = bubble ? (JSON.parse(bubble).style ?? "") : "";
                    } catch {
                        shape = `unreadable data-bubble ${bubble}`;
                    }
                    return {
                        shape,
                        left: element.style.left,
                        top: element.style.top,
                        width: element.style.width,
                        height: element.style.height,
                        text: englishText(element),
                        picture: decodeURIComponent(
                            element.querySelector("img")?.getAttribute("src") ??
                                "",
                        ),
                    };
                }),
                otherTexts: Array.from(
                    p.querySelectorAll(".bloom-editable[lang='en']"),
                )
                    .filter((box) => !box.closest(".bloom-canvas-element"))
                    .map((box) => tidy(box.textContent))
                    .filter((text) => text !== ""),
            };
        });
    }, html);
}

/** What the book that the test makes holds, and the spreadsheet exported from it. */
interface IExportedCanvasBook {
    bookId: string;
    original: IPageOnDisk;
    spreadsheet: string;
}

/**
 * Make a book whose one content page is a Canvas page with a picture, a speech bubble and a
 * caption, check it, and export it to a spreadsheet, as the steps of both tests begin.
 */
async function makeAndExportCanvasBook(
    bloomApp: IBloomApp,
    step: StepFunction,
    exportFolder: string,
): Promise<IExportedCanvasBook> {
    const page = bloomApp.page;
    const bookId = await step(
        "Make a book with a Canvas page holding a picture, a speech bubble and a caption",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Canvas");
            const [canvasPage] = await getContentPages(page);
            await goToPage(page, canvasPage.id);
            await chooseImageFile(page, kPicture);
            const bubble = await dragPaletteItemOntoCanvas(page, "speech", {
                xFraction: 0.3,
                yFraction: 0.3,
            });
            await selectCanvasElement(page, bubble);
            await typeInCanvasElement(page, kBubbleText);
            const caption = await dragPaletteItemOntoCanvas(page, "caption", {
                xFraction: 0.6,
                yFraction: 0.8,
            });
            await selectCanvasElement(page, caption);
            await typeInCanvasElement(page, kCaptionText);
            // Leaving the Edit tab saves the page.
            await switchTab(page, "collection");
            return readBookId(folder);
        },
    );
    if (!bookId) throw new Error("The book was never made.");

    const original = await step(
        "Check the book holds the Canvas page",
        async () => {
            const pages = await readContentPages(
                page,
                findBookFolderById(bloomApp.collectionDir, bookId),
            );
            expect(
                pages.map((p) => ({
                    elements: p.canvasElements.map((e) => ({
                        shape: e.shape,
                        text: e.text,
                        picture: e.picture,
                    })),
                    otherTexts: p.otherTexts,
                })),
                "Sanity check: the book's one content page should hold the picture, the bubble and the caption as canvas elements",
            ).toEqual([
                {
                    elements: [
                        {
                            shape: "none",
                            text: "",
                            picture: "house-landscape.png",
                        },
                        { shape: "speech", text: kBubbleText, picture: "" },
                        { shape: "caption", text: kCaptionText, picture: "" },
                    ],
                    otherTexts: [],
                },
            ]);
            return pages[0];
        },
    );
    if (!original) throw new Error("The book has no Canvas page.");

    const spreadsheet = await step("Export it to a spreadsheet", async () => {
        await selectBook(
            page,
            findBookFolderById(bloomApp.collectionDir, bookId),
        );
        return exportSelectedBookToSpreadsheet(page, exportFolder);
    });
    if (!spreadsheet) throw new Error("The book was not exported.");

    await step(
        "Check the spreadsheet holds the bubble's and the caption's text",
        async () => {
            const rows = await readSpreadsheetRows(page, spreadsheet);
            const labels = rows[0] ?? [];
            const rowType = labels.indexOf(kRowTypeColumnLabel);
            const english = labels.indexOf(kEnglishColumnLabel);
            expect(
                [rowType, english].every((column) => column >= 0),
                `the spreadsheet should have "${kRowTypeColumnLabel}" and "${kEnglishColumnLabel}" columns; its labels are ${JSON.stringify(labels)}`,
            ).toBe(true);
            expect(
                rows
                    .filter((row) => row[rowType] === kPageContentRowLabel)
                    .map((row) => row[english])
                    .filter((text) => text),
                "the page content rows should hold the bubble's and the caption's text",
            ).toEqual([kBubbleText, kCaptionText]);
        },
    );
    return { bookId, original, spreadsheet };
}

// Waits for BL-16813 (round-trip canvas pages through spreadsheets): an import into a new book puts
// the bubble's and the caption's text on new Just Text pages and does not warn.
test.fixme(
    "a Canvas page imported from a spreadsheet into a new blank book keeps its speech bubble and caption, or the import warns [Test Case ID 641]",
    async ({ bloomApp, step }, testInfo) => {
        test.setTimeout(slowed(600000));
        const page = bloomApp.page;
        const exportFolder = testInfo.outputPath("spreadsheets");
        fs.mkdirSync(exportFolder, { recursive: true });
        const { original, spreadsheet } = await makeAndExportCanvasBook(
            bloomApp,
            step,
            exportFolder,
        );

        const newBookId = await step("Make a new blank book", async () => {
            const id = readBookId(
                await makeBookFromTemplate(page, "Basic Book"),
            );
            await switchTab(page, "collection");
            return id;
        });
        if (!newBookId) throw new Error("No new book was made.");

        const progress = await step(
            "Import the spreadsheet into the new book",
            async () => {
                await selectBook(
                    page,
                    findBookFolderById(bloomApp.collectionDir, newBookId),
                );
                return importSpreadsheetIntoSelectedBook(page, spreadsheet);
            },
        );
        if (!progress) throw new Error("The spreadsheet was not imported.");

        await step(
            "Check the new book's Canvas page has the picture, the bubble and the caption, or the import warned",
            async () => {
                expect(
                    [...progress.errors],
                    `The import said:\n${progress.messages.join("\n")}`,
                ).toEqual([]);
                const imported = findBookFolderById(
                    bloomApp.collectionDir,
                    newBookId,
                );
                const pages = await readContentPages(page, imported);
                const canvasPages = pages.filter(
                    (p) => p.lineage === original.lineage,
                );
                expect(
                    canvasPages.length,
                    "the new book should have one page made from the Canvas template page",
                ).toBe(1);
                const [canvasPage] = canvasPages;
                const picture = canvasPage.canvasElements.find(
                    (e) => e.picture,
                );
                expect(
                    picture,
                    "the Canvas page should have the picture",
                ).toBeDefined();
                expect(
                    await picturePixels(
                        page,
                        Path.join(imported, picture!.picture),
                    ),
                    "the Canvas page's picture should be the original's",
                ).toBe(await picturePixels(page, kPicture));

                const textElements = canvasPage.canvasElements
                    .filter((e) => !e.picture)
                    .map((e) => ({ shape: e.shape, text: e.text }));
                const roundTripped =
                    JSON.stringify(textElements) ===
                    JSON.stringify([
                        { shape: "speech", text: kBubbleText },
                        { shape: "caption", text: kCaptionText },
                    ]);
                // The case accepts either: the bubble and the caption come back on the Canvas page,
                // or the import warns that they did not.
                expect(
                    roundTripped || progress.warnings.length > 0,
                    `The new book's Canvas page should hold the speech bubble and the caption with their text, or the import should warn that it could not keep them. Its canvas elements hold ${JSON.stringify(textElements)}; the book's other boxes hold ${JSON.stringify(pages.flatMap((p) => p.otherTexts))}; the import said:\n${progress.messages.join("\n")}`,
                ).toBe(true);
            },
        );
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem during the export and import",
        ).toEqual([]);
    },
);

test("a Canvas page imported from its edited spreadsheet back into the same book keeps its speech bubble and caption, with the new text [Test Case ID 641]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    const page = bloomApp.page;
    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const { bookId, original, spreadsheet } = await makeAndExportCanvasBook(
        bloomApp,
        step,
        exportFolder,
    );

    const editedBubbleText = `${kBubbleText}, changed in the spreadsheet`;
    const editedCaptionText = `${kCaptionText}, changed in the spreadsheet`;
    const edited = Path.join(Path.dirname(spreadsheet), "edited.xlsx");
    await step(
        "Change the bubble's and the caption's text in the spreadsheet",
        () =>
            changeSpreadsheetTexts(
                spreadsheet,
                {
                    [kBubbleText]: editedBubbleText,
                    [kCaptionText]: editedCaptionText,
                },
                edited,
            ),
    );

    const progress = await step(
        "Import the changed spreadsheet back into the same book",
        async () => {
            await selectBook(
                page,
                findBookFolderById(bloomApp.collectionDir, bookId),
            );
            return importSpreadsheetIntoSelectedBook(page, edited);
        },
    );
    if (!progress) throw new Error("The spreadsheet was not imported.");

    await step(
        "Check the import reported no problem and the book still has one page",
        () => {
            expect(
                [...progress.errors, ...progress.warnings],
                `The import said:\n${progress.messages.join("\n")}`,
            ).toEqual([]);
            expect(
                bloomApp.takeNonFatalProblems(),
                "Bloom should report no problem during the export and import",
            ).toEqual([]);
        },
    );

    await step(
        "Check the Canvas page still has the picture, the bubble and the caption in their places, with the new text",
        async () => {
            const book = findBookFolderById(bloomApp.collectionDir, bookId);
            const pages = await readContentPages(page, book);
            expect(
                pages.map((p) => p.id),
                "the import should update the Canvas page, adding no page",
            ).toEqual([original.id]);
            const [canvasPage] = pages;
            const placed = (e: ICanvasElementOnDisk) => ({
                shape: e.shape,
                left: e.left,
                top: e.top,
                width: e.width,
                height: e.height,
                text: e.text,
            });
            const [originalPicture, originalBubble, originalCaption] =
                original.canvasElements;
            expect(
                canvasPage.canvasElements.slice(1).map(placed),
                "the bubble and the caption should be where they were, with the text from the spreadsheet",
            ).toEqual([
                { ...placed(originalBubble), text: editedBubbleText },
                { ...placed(originalCaption), text: editedCaptionText },
            ]);
            const picture = canvasPage.canvasElements[0];
            expect(
                { shape: picture.shape, text: picture.text },
                "the picture should still be the page's first canvas element",
            ).toEqual({ shape: originalPicture.shape, text: "" });
            expect(
                await picturePixels(page, Path.join(book, picture.picture)),
                "the Canvas page's picture should still be the original's",
            ).toBe(await picturePixels(page, kPicture));
            expect(
                canvasPage.otherTexts,
                "no text should land outside the canvas elements",
            ).toEqual([]);
        },
    );
});
