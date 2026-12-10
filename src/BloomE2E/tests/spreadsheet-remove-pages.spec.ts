// Pages go from a book when their rows go from its spreadsheet. A book of four pages of text is
// exported with More > Export to Spreadsheet..., the rows of its second and third pages are
// deleted from the spreadsheet, and the spreadsheet is imported into the same book with More >
// Import Content from Spreadsheet...: the book is left with two pages, which hold the text of the
// first and the fourth.
//
// Automates the manual test "Remove Pages Via Spreadsheet" (Test Case ID 635).
//
// The test has no spreadsheet program to drive, so it deletes the rows by rewriting the file
// (helpers/spreadsheetEditing.ts).

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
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
import {
    exportSelectedBookToSpreadsheet,
    importSpreadsheetIntoSelectedBook,
    readSpreadsheetRows,
} from "../helpers/spreadsheet";
import { deleteSpreadsheetPageRows } from "../helpers/spreadsheetEditing";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "spreadsheet-remove-pages",
        languages: ["en"],
        // The spreadsheet commands need a Local Community subscription or better.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** What the test types on each page of its book, in order. */
const kPageTexts = [
    "The first page stays",
    "The second page goes",
    "The third page goes",
    "The fourth page stays",
];
/** Which of those pages, counted from 0, have their rows deleted from the spreadsheet. */
const kRemoved = [1, 2];

/** The label of the export's column of page numbers, which the import reads (InternalSpreadsheet.cs). */
const kPageNumberColumnLabel = "(exported page)";

/** One content page of a book, as its saved file has it. */
interface ITextPage {
    /** The page's number, which the spreadsheet's "(exported page)" column gives it. */
    pageNumber: string;
    /** The page's English text. */
    text: string;
}

/** The content pages of the book in `bookFolder`, as its saved file has them. `page` is used only as a DOM parser. */
async function readTextPages(
    page: Page,
    bookFolder: string,
): Promise<ITextPage[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(
            dom.querySelectorAll(
                ".bloom-page:not(.bloom-frontMatter):not(.bloom-backMatter)",
            ),
        ).map((bloomPage) => ({
            pageNumber: bloomPage.getAttribute("data-page-number") ?? "",
            text: Array.from(
                bloomPage.querySelectorAll<HTMLElement>(
                    '.bloom-translationGroup .bloom-editable[lang="en"]',
                ),
            )
                .map((box) =>
                    (box.textContent ?? "").replace(/\s+/g, " ").trim(),
                )
                .filter((text) => text !== "")
                .join(" | "),
        }));
    }, html);
}

/**
 * The page numbers that the rows of the spreadsheet at `spreadsheetPath` belong to, each once, in
 * the order of the rows. Front matter rows have no page number and are left out.
 */
async function readPageNumbersInSpreadsheet(
    page: Page,
    spreadsheetPath: string,
): Promise<string[]> {
    const rows = await readSpreadsheetRows(page, spreadsheetPath);
    const pageColumn = (rows[0] ?? []).indexOf(kPageNumberColumnLabel);
    expect(
        pageColumn,
        `the spreadsheet should have a "${kPageNumberColumnLabel}" column; its labels are ${JSON.stringify(rows[0])}`,
    ).toBeGreaterThanOrEqual(0);
    // The first row holds the columns' labels and the second their names for a person.
    const numbers = rows
        .slice(2)
        .map((row) => row[pageColumn] ?? "")
        .filter((number) => number !== "");
    return Array.from(new Set(numbers));
}

test("pages whose rows were deleted from a book's spreadsheet are removed from the book on import [Test Case ID 635]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    const page = bloomApp.page;

    const bookId = await step(
        "Make a book with four pages of text",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", kPageTexts.length, "Basic Book");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "Sanity check: the book should have the pages the test added",
            ).toBe(kPageTexts.length);
            for (const [index, contentPage] of contentPages.entries()) {
                await goToPage(page, contentPage.id);
                await typeInGroup(
                    page,
                    ".bloom-translationGroup",
                    "en",
                    kPageTexts[index],
                );
            }
            return readBookId(folder);
        },
    );
    if (!bookId) throw new Error("The book was never made.");
    const book = () => findBookFolderById(bloomApp.collectionDir, bookId);

    const original = await step(
        "Check the saved book has the four pages",
        async () => {
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            const pages = await readTextPages(page, book());
            expect(
                pages.map((p) => p.text),
                "Sanity check: each page should hold the text typed on it",
            ).toEqual(kPageTexts);
            return pages;
        },
    );
    if (!original) throw new Error("The book's pages were not read.");

    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const spreadsheet = await step("Export it to a spreadsheet", async () => {
        await selectBook(page, book());
        return exportSelectedBookToSpreadsheet(page, exportFolder);
    });
    if (!spreadsheet) throw new Error("The book was not exported.");

    await step(
        "Check the spreadsheet has rows for all four pages",
        async () => {
            expect(
                await readPageNumbersInSpreadsheet(page, spreadsheet),
            ).toEqual(original.map((p) => p.pageNumber));
        },
    );

    await step(
        "Delete the rows of the second and third pages from the spreadsheet",
        async () => {
            for (const index of kRemoved)
                deleteSpreadsheetPageRows(
                    spreadsheet,
                    Number(original[index].pageNumber),
                    spreadsheet,
                );
            expect(
                await readPageNumbersInSpreadsheet(page, spreadsheet),
                "the spreadsheet should have rows only for the first and fourth pages",
            ).toEqual(
                original
                    .filter((_, index) => !kRemoved.includes(index))
                    .map((p) => p.pageNumber),
            );
        },
    );

    await step("Import the spreadsheet into the same book", async () => {
        await selectBook(page, book());
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem while the book is made and exported",
        ).toEqual([]);
        const progress = await importSpreadsheetIntoSelectedBook(
            page,
            spreadsheet,
        );
        expect(
            [...progress.errors, ...progress.warnings],
            `The import said:\n${progress.messages.join("\n")}`,
        ).toEqual([]);
        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem during the import",
        ).toEqual([]);
    });

    await step(
        "Check the book has only the first and fourth pages' text",
        async () => {
            const after = await readTextPages(page, book());
            expect(
                after.map((p) => p.text),
                "the book should have two pages, with the text of the pages whose rows stayed",
            ).toEqual(
                kPageTexts.filter((_, index) => !kRemoved.includes(index)),
            );
        },
    );
});
