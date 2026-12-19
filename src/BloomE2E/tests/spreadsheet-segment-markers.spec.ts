// A text box recorded as a whole and split into segments with segment markers keeps its markers
// when its book is exported with More > Export to Spreadsheet...: the box's cell in the
// spreadsheet shows each marker as "|", where the Talking Book tool shows it.
//
// Automates the manual test "Segment Markers In Spreadsheet" (Test Case ID 630).
//
// A person records the page with a microphone; the test puts a recording on the box with the
// Talking Book tool's Import Recording, the one way Bloom takes a whole-text-box recording without
// one. Importing a recording for the box is what records it as a whole (data-audiorecordingmode
// "TextBox"), as choosing Whole Text Box mode and recording does.
//
// The text is typed, markers and all, before the Talking Book tool opens, rather than with the
// tool open and its Insert Segment Marker button, as the case has it: typing with the tool open
// can stall the page's updates to Bloom (BL-17186). Opening the tool turns each typed "|" into a
// segment marker as the button does (talking-book-segment-marker.spec.ts checks that).
// spreadsheet-segmented-audio.spec.ts (Test Case ID 631) takes such a book on through an import.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    exportSelectedBookToSpreadsheet,
    readSpreadsheetRows,
} from "../helpers/spreadsheet";
import {
    importNarration,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "spreadsheet-segment-markers",
        languages: ["en"],
        // Recording a whole text box and Import Recording need a Pro subscription, and the
        // spreadsheet commands a Local Community one.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kGroup = ".bloom-translationGroup";

// The case's two sentences, each in a paragraph of its own, with a segment marker before "good",
// "Satyr", "Dionysus" and "to".
const kFirstParagraph = "The Greek king Midas did a |good deed for a |Satyr.";
const kSecondParagraph =
    "This prompted |Dionysus, the god of wine, |to grant him a wish.";

test("segment markers in a text box recorded as a whole are in its exported spreadsheet [Test Case ID 630]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    const page = bloomApp.page;

    const bookFolder = await step(
        "Make a book whose text box has segment markers and is recorded as a whole",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 1);
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await typeInGroup(page, kGroup, "en", kFirstParagraph, 0, false);
            await page.keyboard.press("Enter");
            await page.keyboard.insertText(kSecondParagraph);
            await expect(
                editablePageFrame(page)
                    .locator(`${kGroup} .bloom-editable[lang="en"]`)
                    .first(),
            ).toHaveText(`${kFirstParagraph}\n${kSecondParagraph}`, {
                timeout: slowed(15000),
                useInnerText: true,
            });
            await waitForSnapshotStreamIdle(page);

            await openToolboxWithTalkingBook(page);
            await importNarration(page, folder, kGroup, "en");
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            return folder;
        },
    );
    if (!bookFolder) throw new Error("The book was not made.");

    await step(
        "Check the saved book has four segment markers in a box recorded as a whole",
        () => {
            // Without this the export below could pass on a box that has no markers to export.
            const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
            expect(
                html.match(/class="bloom-audio-split-marker"/g)?.length ?? 0,
                "the saved book should hold the four segment markers",
            ).toBe(4);
            expect(
                html,
                "the saved book's text box should be recorded as a whole",
            ).toMatch(/data-audiorecordingmode="TextBox"/);
        },
    );

    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const spreadsheet = await step("Export it to a spreadsheet", async () => {
        await selectBook(page, bookFolder);
        return exportSelectedBookToSpreadsheet(page, exportFolder);
    });
    if (!spreadsheet) throw new Error("The book was not exported.");

    await step(
        "Check the spreadsheet shows the segment markers in the text box's cell",
        async () => {
            const rows = await readSpreadsheetRows(page, spreadsheet);
            const labels = rows[0] ?? [];
            const textColumn = labels.indexOf("[en]");
            expect(
                textColumn,
                `the spreadsheet should have an "[en]" column; its labels are ${JSON.stringify(labels)}`,
            ).toBeGreaterThanOrEqual(0);
            const boxRows = rows.filter((row) =>
                (row[textColumn] ?? "").includes("Midas"),
            );
            expect(
                boxRows.length,
                `one row should hold the text box's text; the "[en]" column has ${JSON.stringify(rows.map((row) => row[textColumn] ?? ""))}`,
            ).toBe(1);
            expect(
                boxRows[0][textColumn],
                'the text box\'s cell should show each segment marker as "|", where the box has it',
            ).toBe(`${kFirstParagraph}\n${kSecondParagraph}`);
            // The case records the page before it exports: the row carries that recording.
            const audioColumn = labels.indexOf("[audio en]");
            expect(
                audioColumn,
                `the spreadsheet should have an "[audio en]" column; its labels are ${JSON.stringify(labels)}`,
            ).toBeGreaterThanOrEqual(0);
            expect(
                boxRows[0][audioColumn] ?? "",
                "the text box's row should name its recording",
            ).not.toBe("");
        },
    );

    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom should report no problem while it makes and exports the book",
    ).toEqual([]);
});
