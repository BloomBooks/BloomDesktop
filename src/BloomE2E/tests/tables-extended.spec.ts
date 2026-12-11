// Tables, beyond the first things a person does with one.
//
// tables-core.spec.ts is the file to read first when tables break: it covers making a table,
// typing in it, changing its shape, saving it and publishing it. This file takes up everything
// else, and most of it is about contention. A table's cells sit inside a canvas element, and a
// canvas element already claims the mouse, the keyboard, a right-click and a floating toolbar of
// its own. So nearly every test here asks the same kind of question: when a person does something
// in a cell, does the cell get it, or does the element around the cell get it?
//
// One book, two pages, one Bloom, in order. The first page is an ordinary content page whose
// layout a person can change, so it can hold a table as one of the page's own sections; the second
// is a Canvas page holding a table that floats. Both are worth having, because the two paths give
// a table a different context: a section's table is laid out by the page, a canvas element's table
// is laid out by the element.
//
// Every step is a helper call. Nothing here knows a selector, an API route or a test id; when a
// step needs a new gesture, it goes in helpers/ and gets its explanation there.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { readBook, waitForBookWithPageCount } from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    clearCanvasElementSelection,
    deleteCanvasElement,
    dragCanvasElementCorner,
    dragPaletteItemOntoCanvas,
    getCanvasElementCount,
    getCanvasElementToolbarRect,
    getCanvasRect,
    openCanvasTool,
} from "../helpers/canvasElements";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    expectNoOverlap,
    expectSameRect,
    kEdgeTolerance,
} from "../helpers/geometry";
import { pressCopyKeys, pressPasteKeys } from "../helpers/clipboard";
import { chooseImageFile } from "../helpers/images";
import { pressKey, pressKeyIn } from "../helpers/keys";
import { realClick } from "../helpers/realClick";
import {
    chooseSectionType,
    findEmptySection,
    getSectionTypesOffered,
    setChangeLayoutMode,
    splitSection,
} from "../helpers/origami";
import {
    getPageIds,
    runPageMenuCommand,
    selectPage,
    waitForPageMenuCommandEnabled,
    waitForPageCount,
} from "../helpers/pageThumbnails";
import {
    addRowFromMenu,
    addRowFromMenuThenUndo,
    cell,
    cellTextBox,
    cellVideoBox,
    clickCell,
    dragAcrossCellText,
    dragBoundary,
    expectCellsTile,
    expectPictureInsideCell,
    getCellLanguages,
    getCellOverflowMarks,
    getCellParagraphCount,
    getCellText,
    getTableCount,
    getTableEditingMarkup,
    getTableShape,
    closeAnyMenu,
    measureChrome,
    measureTable,
    rightClickCell,
    selectTableElement,
    toggleCellLanguageInCellMenu,
    setCellContentType,
    table,
    typeInCell,
    typeInCellKeyByKey,
    waitForNestedTableAttached,
    waitForTableAttached,
    type ITableMeasurement,
} from "../helpers/tables";
import {
    chooseVideoFile,
    getVideoSource,
    SHORT_VIDEO,
} from "../helpers/videos";
import { canUndo, clickUndoButton, undo } from "../helpers/undo";
import { getZoom, setZoom, switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-extended",
        // French as well as English, so the two-languages test has a second language to turn on.
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test.describe.configure({ mode: "serial" });

const IMAGE_FILE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

// Text long enough that no cell of a two-column table can show it all.
const TOO_MUCH_TEXT =
    "This sentence is far longer than the cell it is typed into, and it goes on, and on, " +
    "and on, so that there can be no doubt that it does not fit in the space available.";

// Text that wraps onto a few lines in a narrow cell, but not so many that the row reaches the
// bottom of its section.
const A_FEW_LINES_OF_TEXT = "Apples, pears and plums grow on trees.";

// How tall a row of `measurement` is drawn, read from its first cell.
function rowHeight(measurement: ITableMeasurement, row: number): number {
    const first = measurement.cells.find(
        (c) => c.row === row && c.column === 0,
    );
    if (!first) throw new Error(`The table has no row ${row}.`);
    return first.rect.height;
}

// Undo with `undoOnce` until the table is back to `rows` rows, or ten tries have not got it there.
// CKEditor decides for itself how many snapshots some typing is worth, so the number of undos
// that a row added before typing takes to reach is not fixed.
async function undoUntilRows(
    page: import("@playwright/test").Page,
    rows: number,
    undoOnce: () => Promise<void>,
): Promise<void> {
    for (let attempt = 0; attempt < 10; attempt++) {
        if ((await getTableShape(page)).rows === rows) break;
        await undoOnce();
    }
    await expect
        .poll(async () => (await getTableShape(page)).rows, {
            message:
                "Undoing past the typing should have reached the row added before it.",
        })
        .toBe(rows);
}

// The pages and the book folder, all set by the first test.
let sectionPage: IBookPage;
let canvasPage: IBookPage;
let bookFolder: string;

// Tests tagged [Test Case ID 826] automate Notion test case 826, "Tables on a canvas page
// and in Change Layout"; the others have no card yet.
test.describe("more ways to use a table", () => {
    test("makes a table out of a page section, through Change Layout [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        // This test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step("Make a book and add a text page", async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            // A page whose layout a person is allowed to change; that is what offers the list of
            // section types a table can be chosen from.
            await addPage(page, "Just Text");
            [sectionPage] = await getContentPages(page);
            await goToPage(page, sectionPage.id);
        });

        await step("Split the page in Change Layout mode", async () => {
            await setChangeLayoutMode(page, true);
            // Origami offers the list of types only for a section with nothing in it yet, so make
            // one: split the page's text section and take the empty half. That is also how a
            // person adds a table to a page that already has text on it. Splitting from the top
            // edge puts the empty half above the text, which is where a table belongs on a page
            // that also has text: the table is what the text is about.
            await splitSection(page, "top", 0);
        });

        await step("Choose Table for the empty half", async () => {
            const offered = await getSectionTypesOffered(page, 0);
            expect(
                offered,
                "An empty page section should offer Table among the things it can hold.",
            ).toContain("table");
            await chooseSectionType(page, "table", 0);
            await setChangeLayoutMode(page, false);
            await waitForTableAttached(page);
        });

        await step("Check the new table, and type in it", async () => {
            const shape = await getTableShape(page);
            expect(
                { rows: shape.rows, columns: shape.columns },
                "A new table should be two rows by two columns, however it was made.",
            ).toEqual({ rows: 2, columns: 2 });
            await expectCellsTile(page);
            await clickCell(page, 0, 0);
            await typeInCell(page, 0, 0, "en", "Origami");
        });
    });

    test("keeps the table when its section is split in two [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const before = await measureTable(page);

        await step("Split the table's own section in two", async () => {
            await setChangeLayoutMode(page, true);
            // The table's own section is the top one, and a right split is what takes width away
            // from it; the case below this one is about the table fitting what is left.
            await splitSection(page, "right", 0);
            await setChangeLayoutMode(page, false);
            await waitForTableAttached(page);
        });

        await step("Check the table survived the split", async () => {
            expect(
                await getTableCount(page),
                "Splitting the section should have left the one table, not copied or dropped it.",
            ).toBe(1);
            expect(
                await getCellText(page, 0, 0, "en"),
                "The table should still hold what was typed in it before the split.",
            ).toBe("Origami");
        });

        await step("Check the table is narrower than it was", async () => {
            const after = await measureTable(page);
            expect(
                after.rect.width < before.rect.width,
                `The table should be narrower now that it shares the page with a new section ` +
                    `(it was ${Math.round(before.rect.width)}px wide and is now ` +
                    `${Math.round(after.rect.width)}px).`,
            ).toBe(true);
        });
    });

    // A table has to fit the space its section gives it, and the section here has just lost half
    // its width. The table library answers that on its own: each column keeps a minimum width (an
    // equal share of the table when the minimums will not all fit), and columns with widths in
    // pixels share what the minimums leave in proportion. See buildTrackTemplate in bloom-table's
    // src/table-renderer.ts.
    test("re-fits the table to a section that has been made narrower", async ({
        page,
    }) => {
        await expectCellsTile(page);
    });

    // A table made through Change Layout keeps the table library's own row sizing, rows that hug
    // their text, where a table on a canvas page has rows that share out the height of its box
    // (AttachNewTable and AttachNewTableThatFillsItsSpace in tableEditing.ts). So typing more than
    // fits makes this table's row taller, which is the opposite of what the canvas-page test
    // "marks text that does not fit a cell, without growing the table" expects of its table.
    // The table itself keeps the height of its section: the rows grow into the room the section
    // leaves below them, so it is the row that is measured here, not the table.
    test("grows a row to fit what is typed, in a Change Layout table [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const before = await measureTable(page);
        await step("Type more into a cell than one line can hold", async () => {
            expect(
                await getCellText(page, 0, 1, "en"),
                "Sanity check: the cell should start empty, so its row starts one line tall.",
            ).toBe("");
            await typeInCell(page, 0, 1, "en", A_FEW_LINES_OF_TEXT);
        });

        await step(
            "Check the first row grew and the second did not",
            async () => {
                await expect
                    .poll(async () => rowHeight(await measureTable(page), 0), {
                        message:
                            `The first row of a Change Layout table should grow to fit the text ` +
                            `typed into it; it was ${Math.round(rowHeight(before, 0))}px tall.`,
                    })
                    .toBeGreaterThan(rowHeight(before, 0) + kEdgeTolerance);
                const after = await measureTable(page);
                expect(
                    Math.abs(rowHeight(after, 1) - rowHeight(before, 1)),
                    `The second row should have kept its height of ` +
                        `${Math.round(rowHeight(before, 1))}px, but it is now ` +
                        `${Math.round(rowHeight(after, 1))}px.`,
                ).toBeLessThanOrEqual(kEdgeTolerance);
                await expectCellsTile(page);
            },
        );

        await step(
            "Empty the cell, and check the row shrinks back",
            async () => {
                // So that the tests after this one find the table as the split left it.
                await typeInCell(page, 0, 1, "en", "");
                await expect
                    .poll(
                        async () =>
                            Math.abs(
                                rowHeight(await measureTable(page), 0) -
                                    rowHeight(before, 0),
                            ),
                        {
                            message:
                                `Emptying the cell should have given the first row back its ` +
                                `old height of ${Math.round(rowHeight(before, 0))}px.`,
                        },
                    )
                    .toBeLessThanOrEqual(kEdgeTolerance);
            },
        );
    });

    // tables-core.spec.ts leaves a canvas-page table and checks what was saved; this is the same
    // check for a table that is a section of the page, left with one of its cells selected. The
    // selection is the state that puts the most editing markup on the table (the selected cell's
    // class, the table's, the library's overlays), and all of it has to be stripped before the save.
    test("saves a Change Layout table left with a cell selected, and edits it again on return [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const saved = await step(
            "Select a cell, then leave the page so that Bloom saves it",
            async () => {
                await clickCell(page, 1, 0);
                // Sanity check, so that "nothing reached the book" below cannot pass for want of
                // anything to strip.
                expect(
                    await getTableEditingMarkup(page),
                    "Clicking a cell should have marked it selected in the page being edited.",
                ).toContain(".cell--selected");
                const pages = await getPages(page);
                const cover = pages.find((p) => !p.isContentPage)!;
                await goToPage(page, cover.id);
                const book = await waitForBookWithPageCount(
                    page,
                    bookFolder,
                    pages.filter((p) => p.isContentPage).length,
                );
                return book.pages.find((p) => p.id === sectionPage.id);
            },
        );
        if (!saved) throw new Error("The book was never read back.");

        await step("Check the table was saved as it stood", async () => {
            expect(
                saved.tables.map((t) => ({ rows: t.rows, columns: t.columns })),
                "The saved page should hold its one table, two rows by two columns.",
            ).toEqual([{ rows: 2, columns: 2 }]);
            expect(
                saved.tables[0].cellContentTypes,
                "Every cell of the saved table should still hold text.",
            ).toEqual(["text", "text", "text", "text"]);
        });

        await step("Check no editing markup reached the book", async () => {
            expect(
                saved.editingArtifacts,
                "Leaving the page with a cell selected should save none of the table's " +
                    "editing markup.",
            ).toEqual([]);
        });

        await step("Come back and check the table takes commands", async () => {
            await goToPage(page, sectionPage.id);
            await waitForTableAttached(page);
            expect(
                await getCellText(page, 0, 0, "en"),
                "The table should still hold what was typed in it.",
            ).toBe("Origami");
            await addRowFromMenuThenUndo(
                page,
                "to a Change Layout table after leaving its page and coming back",
            );
        });
    });

    // Change Layout keeps its own undo history of the page's layout (addUndoPoint in origami.ts),
    // and choosing Table for a section is one step of it. Bloom's Undo asks the table library
    // first (handleUndo in workspaceRoot.ts), so this checks that the layout step is the one
    // undone.
    test("undoes choosing Table for a section, in Change Layout [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const emptySection = await step(
            "Choose Table for the page's empty section",
            async () => {
                await setChangeLayoutMode(page, true);
                expect(
                    await getTableCount(page),
                    "Sanity check: the page should start with its one table.",
                ).toBe(1);
                // The split in "keeps the table when its section is split in two" left one
                // section with nothing in it.
                const index = await findEmptySection(page);
                await chooseSectionType(page, "table", index);
                await expect
                    .poll(async () => getTableCount(page), {
                        message:
                            "Choosing Table for the empty section should have made a second " +
                            "table.",
                    })
                    .toBe(2);
                // Change Layout takes typing away from every text box, and a cell of the new
                // table is no exception: Tab must not reach one and let the person type into a
                // table the mode shows as faded.
                const cellText = editablePageFrame(page).locator(
                    ".bloom-table .bloom-editable",
                );
                expect(
                    await cellText.count(),
                    "Sanity check: the tables' cells should hold text boxes.",
                ).toBeGreaterThan(0);
                expect(
                    await editablePageFrame(page)
                        .locator(
                            ".bloom-table .bloom-editable[contenteditable]",
                        )
                        .count(),
                    "No cell of any table should be typable in Change Layout mode.",
                ).toBe(0);
                return index;
            },
        );

        await step("Click Undo in the toolbar", async () => {
            // The toolbar button rather than Ctrl+Z, which is a WinForms accelerator a test's key
            // press never reaches (see clickUndoButton).
            await clickUndoButton(page);
            await expect
                .poll(async () => getTableCount(page), {
                    message:
                        "Undo should have taken away the table that choosing Table made, and " +
                        "only that one.",
                })
                .toBe(1);
            expect(
                await getSectionTypesOffered(page, emptySection),
                "After the undo, the section should be empty again and offer Table once more.",
            ).toContain("table");
        });

        await step(
            "Leave Change Layout mode, and check the first table still works",
            async () => {
                await setChangeLayoutMode(page, false);
                await waitForTableAttached(page);
                expect(
                    await getTableCount(page),
                    "Leaving Change Layout mode should have kept the one table.",
                ).toBe(1);
                expect(
                    await getCellText(page, 0, 0, "en"),
                    "The table that was there before should still hold its text.",
                ).toBe("Origami");
                await addRowFromMenuThenUndo(
                    page,
                    "to the remaining table after the new one was undone",
                );
            },
        );
    });

    // In Change Layout a table is background, like a text box's faded text. The table stays
    // attached to the table library the whole time, and the library notices the mouse by distance
    // rather than by what is under it, so it is Bloom's stylesheet (tableEditing.less) that keeps
    // its buttons out of sight, and tableCanUndo() that keeps the table's history out of Undo.
    test("keeps a table inert in Change Layout", async ({ page, step }) => {
        // The table half of the Undo decision, asked in the page's own frame, where it lives.
        const tableCanUndo = () =>
            editablePageFrame(page).evaluate(() =>
                (
                    window as unknown as {
                        editablePageBundle: { tableCanUndo: () => boolean };
                    }
                ).editablePageBundle.tableCanUndo(),
            );
        const rowsAdded = await step(
            "Add a row, so the table's history has something to undo",
            async () => {
                const rowsBefore = (await getTableShape(page)).rows;
                await addRowFromMenu(page, "before Change Layout");
                expect(
                    await tableCanUndo(),
                    "Sanity check: the table's history should hold the row just added.",
                ).toBe(true);
                return rowsBefore + 1;
            },
        );

        await step(
            "Move the mouse over the table in Change Layout mode",
            async () => {
                await setChangeLayoutMode(page, true);
                const rect = (await measureTable(page)).rect;
                await page.mouse.move(rect.x + 5, rect.y + 5);
                await page.mouse.move(
                    rect.x + rect.width / 2,
                    rect.y + rect.height / 2,
                    { steps: 5 },
                );
                // The library marks the table it finds the mouse near; once it has, it has
                // decided what chrome to show.
                await expect(
                    table(page),
                    "The table library should have noticed the mouse over the table.",
                ).toHaveClass(/\bbloom-pointer-near\b/);
                expect(
                    (await measureChrome(page)).map((piece) => piece.name),
                    "A table in Change Layout should show none of its buttons or menu pills.",
                ).toEqual([]);
            },
        );

        await step("Undo in Change Layout leaves the table alone", async () => {
            expect(
                await tableCanUndo(),
                "In Change Layout the table's history should not offer an Undo.",
            ).toBe(false);
            // handleUndo is the code the toolbar button and Ctrl+Z run. A table undo happens
            // before it returns, so the row count can be read straight after.
            await page.evaluate(() =>
                (
                    window as unknown as {
                        workspaceBundle: { handleUndo: () => void };
                    }
                ).workspaceBundle.handleUndo(),
            );
            expect(
                (await getTableShape(page)).rows,
                "Undo in Change Layout should not have taken away the row added before it.",
            ).toBe(rowsAdded);
            await setChangeLayoutMode(page, false);
            await waitForTableAttached(page);
        });
    });

    test("adds a table to a canvas page [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step("Add a Canvas page", async () => {
            const before = (await getContentPages(page)).map((p) => p.id);
            await addPage(page, "Canvas");
            canvasPage = (await getContentPages(page)).find(
                (p) => !before.includes(p.id),
            )!;
            await goToPage(page, canvasPage.id);
        });

        await step("Drag the Table icon onto the canvas", async () => {
            await openCanvasTool(page);
            await dragPaletteItemOntoCanvas(page, "table");
            await waitForTableAttached(page);
        });

        await step("Type in the new table", async () => {
            await typeInCell(page, 0, 0, "en", "Apple");
            await expectCellsTile(page);
        });
    });

    test("marks text that does not fit a cell, without growing the table [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        // Where the table sits on its canvas, rather than on the screen: in a window shorter than
        // the page, typing in a cell low on the page scrolls it into view, which moves the table
        // on the screen without moving it on the page.
        const tableOnCanvas = async () => {
            const table = (await measureTable(page)).rect;
            const canvas = await getCanvasRect(page);
            return { ...table, x: table.x - canvas.x, y: table.y - canvas.y };
        };
        const before = await tableOnCanvas();

        await step("Type more into a cell than it can hold", async () => {
            // Key by key, because Bloom marks a box as overflowing from a keyup or a paste
            // (OverflowChecker.AddOverflowHandlers), so text put in without keystrokes is never
            // measured and the mark never appears.
            await typeInCellKeyByKey(page, 0, 1, "en", TOO_MUCH_TEXT);
        });

        await step(
            "Check the cell is marked, and the table did not grow",
            async () => {
                expect(
                    await getCellOverflowMarks(page, 0, 1),
                    "Text too big for its cell should be marked as overflowing.",
                ).not.toEqual([]);
                expectSameRect(
                    await tableOnCanvas(),
                    before,
                    "the table after too much text was typed in a cell",
                );
            },
        );

        await step("Empty the cell again", async () => {
            // So that the tests that follow are not working around a cell full of text.
            await typeInCell(page, 0, 1, "en", "");
        });
    });

    test("gives a cell's keyboard to the cell, not to the canvas element", async ({
        page,
        step,
    }) => {
        const elementsBefore = await getCanvasElementCount(page);
        const rectBefore = (await measureTable(page)).rect;

        await step("Press Backspace and Delete in an empty cell", async () => {
            // An empty cell: Backspace and Delete there have nothing of their own to do,
            // which is exactly when the canvas element around it might take them as
            // "delete me".
            const box = await cellTextBox(page, 1, 1, "en");
            await pressKeyIn(
                box,
                "Backspace",
                "the empty cell at row 1, column 1",
            );
            await pressKey(page, "Delete");
            expect(
                await getTableCount(page),
                "Backspace and Delete in an empty cell should leave the table alone.",
            ).toBe(1);
            expect(
                await getCanvasElementCount(page),
                "Backspace and Delete in an empty cell should leave the canvas elements " +
                    "alone.",
            ).toBe(elementsBefore);
        });

        await step("Press the arrow keys in the cell", async () => {
            // The arrow keys move a selected canvas element. With the caret in a cell they belong
            // to the caret, so the table must not move.
            for (const key of [
                "ArrowRight",
                "ArrowDown",
                "ArrowLeft",
                "ArrowUp",
            ])
                await pressKey(page, key);
            expectSameRect(
                (await measureTable(page)).rect,
                rectBefore,
                "the table after the arrow keys were pressed in a cell",
            );
        });

        await step("Press Ctrl+C and Ctrl+V in the cell", async () => {
            // Ctrl+C then Ctrl+V with the caret in a cell copies and pastes text. What it must
            // not do is copy and paste the canvas element the cell is in. The keys reach the
            // page's handlers, and the copy and the paste go through Bloom's clipboard, not the
            // Windows one (helpers/clipboard.ts).
            await pressCopyKeys(page);
            await pressPasteKeys(page);
            expect(
                await getCanvasElementCount(page),
                "Ctrl+C and Ctrl+V with the caret in a cell should not copy the canvas element.",
            ).toBe(elementsBefore);
            expect(
                await getTableCount(page),
                "Ctrl+C and Ctrl+V with the caret in a cell should not copy the table.",
            ).toBe(1);
        });
    });

    test("starts a new paragraph when Enter is pressed in a cell", async ({
        page,
        step,
    }) => {
        await step("Type a word in a cell", async () => {
            await typeInCell(page, 1, 1, "en", "One");
            expect(
                await getCellParagraphCount(page, 1, 1, "en"),
                "A cell's text box should start as one paragraph.",
            ).toBe(1);
        });

        await step("Press Enter there", async () => {
            const box = await cellTextBox(page, 1, 1, "en");
            await pressKeyIn(box, "Enter", "the cell at row 1, column 1");
            await expect
                .poll(async () => getCellParagraphCount(page, 1, 1, "en"), {
                    message:
                        "Enter in a cell should start a second paragraph in that cell.",
                })
                .toBe(2);
            await expect(
                box,
                "The caret should still be in the cell that was typed in.",
            ).toBeFocused();
        });
    });

    // Selecting a few words with the mouse is how a person edits text, so a press inside the cell
    // a person is typing in belongs to that cell's text box: isMouseEventAlreadyHandled in
    // CanvasElementPointerInteractions.ts lets it through, and the browser makes the selection.
    test("selects text when the mouse is dragged across a cell", async ({
        page,
    }) => {
        const rectBefore = (await measureTable(page)).rect;
        const selected = await dragAcrossCellText(page, 0, 0, "en");
        expect(
            selected,
            `Dragging across the text in a cell should select it, but the page reports ` +
                `"${selected}" selected.`,
        ).toContain("Apple");
        expectSameRect(
            (await measureTable(page)).rect,
            rectBefore,
            "the table after a drag across the text in a cell",
        );
    });

    // Both sets of controls sit at the bottom-left of the table, and both have to be clickable:
    // bloom-table draws the table pill and the "Add row at the bottom edge" button in a band just
    // below the table, so Bloom's canvas element toolbar starts below that band rather than
    // directly under the control frame. See kTableChromeBandHeight in CanvasElementSelectionUi.ts.
    test("shows the table's chrome and the element's toolbar without them colliding", async ({
        page,
    }) => {
        await clickCell(page, 0, 0);
        const chrome = await measureChrome(page);
        expect(
            chrome.length,
            "Clicking a cell should show the table's own chrome: the pills and the add buttons.",
        ).toBeGreaterThan(0);
        const pieces = [
            ...chrome,
            {
                name: "the canvas element's toolbar",
                rect: await getCanvasElementToolbarRect(page),
            },
        ];
        expectNoOverlap(
            pieces,
            "the table's chrome and the canvas element's toolbar",
        );
    });

    // The other order, and the one that used to go wrong. The table library's history keeps every
    // structural operation until that operation is undone, so once a row has been added the table
    // always has something to undo; a caller that asks the table first therefore took the row back
    // off however long ago it was added, and the typing that came after it could never be reached
    // at all. Undo now goes to whichever of the two stacks was written to last (undo/changeOrder.ts).
    test("undoes the typing that came after the row, and then the row", async ({
        page,
        step,
    }) => {
        await step("Add a row from the row menu", () =>
            addRowFromMenu(page, "below the second row", 1),
        );

        await step("Type in the new row, key by key", async () => {
            // Key by key because CKEditor's undo stack is built from key events, and the quick
            // way of filling a box in raises none. The new row's own cell, because it is empty:
            // emptying a box that already holds something is select-all and Delete, which
            // CKEditor answers by rebuilding the paragraph, and the box it hands back reports
            // nothing undoable however much is then typed into it.
            await typeInCellKeyByKey(page, 2, 0, "en", "Cherry");
        });

        await step(
            "Undo, and check the typing went rather than the row",
            async () => {
                await undo(page);
                await expect
                    .poll(async () => getCellText(page, 2, 0, "en"), {
                        message:
                            "The first undo should have taken back the typing, which is the more " +
                            "recent of the two things done.",
                    })
                    .not.toBe("Cherry");
                expect(
                    (await getTableShape(page)).rows,
                    "Undoing the typing should have left the row that was added before it.",
                ).toBe(3);
            },
        );

        await step("Keep undoing, and check the row goes too", async () => {
            // Not exactly one more press: CKEditor decides for itself how many snapshots six
            // keystrokes are worth, and every one of them is text the person typed after the row
            // and is entitled to get back first. What matters is that the row is still reachable
            // once the typing is exhausted, rather than stranded behind it.
            for (let press = 0; press < 10; press++) {
                if ((await getTableShape(page)).rows === 2) break;
                if (!(await canUndo(page))) break;
                await undo(page);
            }
            expect(
                (await getTableShape(page)).rows,
                "Undoing past the typing should have reached the row that was added before it.",
            ).toBe(2);
        });
    });

    test("undoes a row that was added through the row menu", async ({
        page,
        step,
    }) => {
        await step("Type in a cell, key by key", async () => {
            // Key by key, because undoing typing is the subject of the case that follows this
            // one: CKEditor's undo stack is built from key events, and the quick way of filling a
            // box in raises none.
            await typeInCellKeyByKey(page, 1, 0, "en", "Banana");
        });

        await step("Add a row from the row menu", () =>
            addRowFromMenu(page, "below the second row", 1),
        );

        await step("Undo, and check the typing is still there", async () => {
            await undo(page);
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message:
                        "The first undo should have taken the row back off.",
                })
                .toBe(2);
            expect(
                await getCellText(page, 1, 0, "en"),
                "Taking the row back off should have left the text that was typed before it.",
            ).toBe("Banana");
        });
    });

    // Undo has to reach past a table's own structural change to the typing that came before it.
    // Text undo belongs to CKEditor and each text box keeps its own stack, so the boxes have to
    // survive the row coming back off: the table library takes the inserted cells out in place
    // rather than rebuilding the table from a snapshot (undoInsertionInPlace in bloom-table's
    // src/structure.ts), which leaves every other box, and its stack, standing.
    test("undoes the typing that came before the row", async ({ page }) => {
        await clickCell(page, 1, 0);
        await undo(page);
        await expect
            .poll(async () => getCellText(page, 1, 0, "en"), {
                message:
                    "The second undo should have taken back the typing that came before the row.",
            })
            .not.toBe("Banana");
    });

    // The cases above undo through the Undo button's code. Ctrl+Z in a cell takes another route:
    // CKEditor claims it there and knows nothing of the table's operations, so the page has to
    // take the key first when the next undo is one (undo/undoKeys.ts in BloomBrowserUI), and the
    // reader tools, which are not open here, must not say the key is theirs (BL-16900).
    test("Ctrl+Z in a cell undoes a row that was added through the row menu", async ({
        page,
        step,
    }) => {
        await step("Add a row from the row menu", () =>
            addRowFromMenu(page, "below the second row", 1),
        );

        await step("Press Ctrl+Z in a cell", async () => {
            await pressKeyIn(
                await cellTextBox(page, 0, 0, "en"),
                "Control+z",
                "the first cell's text box",
            );
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message:
                        "Ctrl+Z in a cell should have taken the row back off.",
                })
                .toBe(2);
        });
    });

    // The keyboard twin of "undoes the typing that came after the row, and then the row": Ctrl+Z
    // has to leave the typing to CKEditor while it is the newer change, and reach the row after.
    test("Ctrl+Z takes back typing in a new row before the row", async ({
        page,
        step,
    }) => {
        await step("Add a row from the row menu", () =>
            addRowFromMenu(page, "below the second row", 1),
        );
        await step("Type in the new row, key by key", async () => {
            await typeInCellKeyByKey(page, 2, 0, "en", "Cherry");
        });

        await step("Press Ctrl+Z in that cell", async () => {
            await pressKeyIn(
                await cellTextBox(page, 2, 0, "en"),
                "Control+z",
                "the new row's text box",
            );
            await expect
                .poll(async () => getCellText(page, 2, 0, "en"), {
                    message:
                        "Ctrl+Z should have taken back the typing, the newer of the two changes.",
                })
                .not.toBe("Cherry");
            expect(
                (await getTableShape(page)).rows,
                "Ctrl+Z took the row as well as the typing in it.",
            ).toBe(3);
        });

        await step("Keep pressing Ctrl+Z, and check the row goes", () =>
            undoUntilRows(page, 2, () => pressKey(page, "Control+z")),
        );
    });

    // CKEditor's side of the undo decision used to ask only the cell with the focus, which had
    // nothing to undo, so the row went with the text typed in it and could not be redone
    // (BL-16900). Now the typing is undone where it was typed, from the keyboard or the button.
    test("undoes typing in a new row before the row, though another cell has the focus", async ({
        page,
        step,
    }) => {
        await step("Add a row from the row menu", () =>
            addRowFromMenu(page, "below the second row", 1),
        );

        await step(
            "Type in the new row, click the first cell, press Ctrl+Z",
            async () => {
                await typeInCellKeyByKey(page, 2, 0, "en", "Cherry");
                await pressKeyIn(
                    await cellTextBox(page, 0, 0, "en"),
                    "Control+z",
                    "the first cell's text box",
                );
                await expect
                    .poll(async () => getCellText(page, 2, 0, "en"), {
                        message:
                            "Ctrl+Z in another cell should have taken back the typing in the new row.",
                    })
                    .not.toBe("Cherry");
                expect(
                    (await getTableShape(page)).rows,
                    "Ctrl+Z in another cell took the row away, with the text typed in it.",
                ).toBe(3);
            },
        );

        await step(
            "Type in the new row again, click the first cell, click Undo",
            async () => {
                await typeInCellKeyByKey(page, 2, 0, "en", "Date");
                await clickCell(page, 0, 0);
                await clickUndoButton(page);
                await expect
                    .poll(async () => getCellText(page, 2, 0, "en"), {
                        message:
                            "The Undo button should have taken back the typing in the new row.",
                    })
                    .not.toBe("Date");
                expect(
                    (await getTableShape(page)).rows,
                    "The Undo button took the row away, with the text typed in it.",
                ).toBe(3);
            },
        );

        await step("Undo until the row goes", () =>
            undoUntilRows(page, 2, () => undo(page)),
        );
    });

    test("re-tiles the cells when the whole table is made wider", async ({
        page,
        step,
    }) => {
        await step("Put a picture in one of the cells", async () => {
            await setCellContentType(page, 1, 1, "image");
            await chooseImageFile(page, IMAGE_FILE, await cell(page, 1, 1));
        });

        await step("Drag the table's corner sideways", async () => {
            await clickCell(page, 0, 0);
            // A table has no side handles, so dragging a corner sideways is how the width
            // alone changes.
            const rowHeightsBefore = (await getTableShape(page)).rowHeights;
            const { before, after } = await dragCanvasElementCorner(
                page,
                "se",
                60,
                0,
            );
            expect(
                after.width > before.width,
                `Dragging the bottom right corner sideways should have made the table wider, ` +
                    `but it went from ${Math.round(before.width)} to ` +
                    `${Math.round(after.width)} wide.`,
            ).toBe(true);
            // The tests after this one are written for the row sizing that the tests before it
            // left; only the corner case near the end of the file changes the height.
            expect(
                (await getTableShape(page)).rowHeights,
                "Making the table wider should have left its row heights as they were.",
            ).toEqual(rowHeightsBefore);
        });

        await step(
            "Check the cells re-tiled and the picture stayed in its cell",
            async () => {
                await expectCellsTile(page);
                await expectPictureInsideCell(page, 1, 1);
            },
        );
    });

    test("keeps the table workable at 150% zoom", async ({ page, step }) => {
        const wasAt = (await getZoom(page)).zoom;
        await step("Zoom the view to 150%", async () => {
            await setZoom(page, 150);
            await waitForTableAttached(page);
        });
        try {
            await step("Check the table's chrome still comes up", async () => {
                await clickCell(page, 0, 0);
                const chrome = await measureChrome(page);
                expect(
                    chrome.length,
                    "The table's chrome should still come up when the view is zoomed.",
                ).toBeGreaterThan(0);
                expectNoOverlap(chrome, "the table's chrome at 150% zoom");
            });

            await step("Drag a column boundary while zoomed", async () => {
                // The chrome is positioned against the table by the browser, so the test of
                // whether it followed the zoom is whether it still works: a boundary drag aimed
                // by the cell's own edge has to land on the boundary.
                const { before, after } = await dragBoundary(
                    page,
                    "column",
                    0,
                    -40,
                );
                expect(
                    after.columnWidths.join(",") !==
                        before.columnWidths.join(","),
                    "Dragging a column boundary at 150% zoom should have changed the recorded " +
                        "widths.",
                ).toBe(true);
                await expectCellsTile(page);
            });
        } finally {
            await step("Put the zoom back", async () => {
                await setZoom(page, wasAt);
                await waitForTableAttached(page);
            });
        }
    });

    test("takes a video in a cell", async ({ page, step }) => {
        test.setTimeout(slowed(300000));
        await step("Turn a cell into a video cell", async () => {
            await setCellContentType(page, 1, 0, "video");
        });

        await step("Import a video into it", async () => {
            const box = await cellVideoBox(page, 1, 0);
            await chooseVideoFile(page, box, SHORT_VIDEO);
            const source = await getVideoSource(box);
            expect(
                source,
                "The cell should hold the video that was imported.",
            ).toContain(".mp4");
            await expectCellsTile(page);
        });

        await step(
            "Rebuild the page, and check the video is still there",
            async () => {
                await reloadPageBeingEdited(page);
                await waitForTableAttached(page);
                expect(
                    await getVideoSource(await cellVideoBox(page, 1, 0)),
                    "The video should still be in the cell after the page is rebuilt.",
                ).toContain(".mp4");
            },
        );
    });

    test("holds a table inside a cell", async ({ page, step }) => {
        await step("Turn a cell into a table", async () => {
            await setCellContentType(page, 0, 1, "table");
            await expect
                .poll(async () => getTableCount(page), {
                    message:
                        "Choosing the table content type should have made a table inside the " +
                        "cell.",
                })
                .toBe(2);
            // The inner table comes second in the document, so it is table 1, and the library
            // rather than Bloom is what attached it.
            await waitForNestedTableAttached(page, 1);
        });

        await step("Check the inner table, and type in it", async () => {
            const inner = await getTableShape(page, 1);
            expect(
                { rows: inner.rows, columns: inner.columns },
                "A table inside a cell should start two by two, like any other.",
            ).toEqual({ rows: 2, columns: 2 });
            await typeInCell(page, 0, 0, "en", "Inner", 1);
            await expectCellsTile(page, 1);
        });

        await step(
            "Rebuild the page, and check the inner table kept its text",
            async () => {
                await reloadPageBeingEdited(page);
                await waitForNestedTableAttached(page, 1);
                expect(
                    await getCellText(page, 0, 0, "en", 1),
                    "The inner table's text should survive the page being rebuilt.",
                ).toBe("Inner");
            },
        );

        // While the outer table is the table library's current one, it gives a single press
        // inside the inner table to the outer cell, and only a double-click goes into the inner
        // table. Bloom must not then put the caret in the inner cell's text itself, which it
        // would do for a press on the text of any selected canvas element (BL-17269).
        await step(
            "Press once on the inner table's text, with the outer table current and selected",
            async () => {
                // A cell of the outer table makes the outer table the current one.
                await clickCell(page, 0, 0);
                // Then a press away from the table, so that the table is no longer being typed
                // in, and a press on its corner to select it again.
                await clearCanvasElementSelection(page);
                await selectTableElement(page);
                const innerBox = await cellTextBox(page, 0, 0, "en", 1);
                await realClick(innerBox);
                await expect(
                    await cell(page, 0, 1),
                    "A single press inside the inner table should select the outer cell that " +
                        "holds it.",
                ).toHaveClass(/\bcell--selected\b/, { timeout: slowed(5000) });
                await expect(
                    innerBox,
                    "A single press inside the inner table should not put the caret in the " +
                        "inner cell; that takes a double-click.",
                ).not.toBeFocused();
            },
        );
    });

    test("answers a right-click in any kind of cell with the Cell menu alone", async ({
        page,
        step,
    }) => {
        // One kind of cell at a time: text, picture, video, and a cell holding a table. Each has
        // its own contender for the right-click -- Bloom's text menu, its picture menu, the video
        // menu -- and the table's own Cell menu has to win in every case.
        for (const [row, column, what] of [
            [0, 0, "a text cell"],
            [1, 1, "a picture cell"],
            [1, 0, "a video cell"],
            [0, 1, "a cell holding a table"],
        ] as const) {
            await step(`Right-click ${what}`, async () => {
                const menus = await rightClickCell(page, row, column);
                expect(
                    {
                        cell: menus.cell,
                        canvasElement: menus.canvasElement,
                        bloomText: menus.bloomText,
                    },
                    `A right-click in ${what} should open the table's Cell menu and nothing ` +
                        `else.`,
                ).toEqual({
                    cell: true,
                    canvasElement: false,
                    bloomText: false,
                });
                await closeAnyMenu(page);
            });
        }

        // There is no further case here for a right-click on the table's own edge, because a table
        // on a canvas page has no edge: it is drawn exactly over its canvas element (measured: both
        // at 193,458 and 201 by 220), and two pixels inside that boundary the topmost thing is the
        // drawing surface, which answers a right-click with no menu at all. The element's own menu
        // is reached from its toolbar instead, which the tests above do.
        await closeAnyMenu(page);
    });

    test("shows a second language in a text cell when L2 is ticked in its Cell menu", async ({
        page,
        step,
    }) => {
        await step("Tick L2 in the cell's menu", async () => {
            // A new text cell shows L1 only; its other languages are chosen in the table's own
            // menus (tables-cell-languages.spec.ts).
            await toggleCellLanguageInCellMenu(page, 0, 0, "L2");
            expect(
                await getCellLanguages(page, 0, 0),
                "A text cell with L2 ticked should show a box for L1 and one for L2.",
            ).toEqual(["en", "fr"]);
        });

        await step("Type in both boxes of one cell", async () => {
            // Both languages are typed here rather than leaning on what an earlier test left in
            // the cell: the tests between have rebuilt this page several times, and the question
            // being asked is only whether the two boxes of one cell are separate.
            await typeInCell(page, 0, 0, "en", "Apple");
            await typeInCell(page, 0, 0, "fr", "Pomme");
            expect(
                await getCellText(page, 0, 0, "fr"),
                "The French box should hold what was typed into it.",
            ).toBe("Pomme");
            expect(
                await getCellText(page, 0, 0, "en"),
                "Typing in the French box should not have touched the English one.",
            ).toBe("Apple");
        });

        await step("Untick L2 again", async () => {
            await toggleCellLanguageInCellMenu(page, 0, 0, "L2");
            expect(await getCellLanguages(page, 0, 0)).toEqual(["en"]);
        });
    });

    test("copies a page with a table into another book", async ({
        page,
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        const sourcePage = await step(
            "Read the page that is about to be copied",
            async () => {
                await goToPage(page, canvasPage.id);
                const source = await readBook(page, bookFolder);
                const found = source.pages.find((p) => p.id === canvasPage.id)!;
                expect(
                    found.tables.length,
                    "The page about to be copied should have its table and the table inside it.",
                ).toBeGreaterThan(1);
                return found;
            },
        );
        if (!sourcePage) throw new Error("The source page was never read.");

        const otherBefore = await step(
            "Make a second book to paste into",
            async () => {
                // The destination is made first, before anything is copied. What Copy Page puts
                // on the clipboard does not survive making a book and adding a page to it, and
                // the failure is a Paste Page command that never comes enabled, which reads as a
                // copy that did not happen. So: build the destination, then copy, then paste.
                //
                // A second book rather than the same one, so the question is a table crossing
                // from one book to another rather than a table copied beside itself.
                await switchTab(page, "collection");
                const madeBook = await makeBookFromTemplate(page, "Basic Book");
                // A new Basic Book has no numbered pages at all: every page the template offers
                // is marked "extra", so Bloom copies the front matter and leaves the first real
                // page to the person. Paste Page is a command on a page's own menu, so give the
                // book a page to paste into.
                await addPage(page, "Just Text");
                // Leaving the Edit tab is what makes Bloom write the book out, so go out and come
                // back before reading the page the paste is aimed at.
                await switchTab(page, "collection");
                return {
                    folder: madeBook,
                    contents: await waitForBookWithPageCount(page, madeBook, 1),
                };
            },
        );
        if (!otherBefore) throw new Error("The second book was never made.");
        const otherBook = otherBefore.folder;

        await step("Copy the page with the table on it", async () => {
            await selectBook(page, bookFolder);
            await switchTab(page, "edit");
            await selectPage(page, canvasPage.id);
            await runPageMenuCommand(page, canvasPage.id, "Copy Page");
            // The page is on Bloom's clipboard once Paste Page is enabled.
            await waitForPageMenuCommandEnabled(
                page,
                canvasPage.id,
                "Paste Page",
            );
        });

        await step("Paste it into the other book", async () => {
            await switchTab(page, "collection");
            await selectBook(page, otherBook);
            await switchTab(page, "edit");
            const otherThumbnails = (await getPageIds(page)).length;
            await selectPage(page, otherBefore.contents.pages[0].id);
            await runPageMenuCommand(
                page,
                otherBefore.contents.pages[0].id,
                "Paste Page",
            );
            await waitForPageCount(page, otherThumbnails + 1);
            await switchTab(page, "collection");
        });

        const pasted = await step(
            "Check the pasted page describes the same tables",
            async () => {
                const otherAfter = await waitForBookWithPageCount(
                    page,
                    otherBook,
                    otherBefore.contents.pages.length + 1,
                );
                const found = otherAfter.pages.find(
                    (p) =>
                        !otherBefore.contents.pages.some(
                            (was) => was.id === p.id,
                        ),
                )!;
                expect(
                    found.tables.map((t) => ({
                        rows: t.rows,
                        columns: t.columns,
                        cellContentTypes: t.cellContentTypes,
                    })),
                    "The pasted page's tables should be described exactly as the original's are.",
                ).toEqual(
                    sourcePage.tables.map((t) => ({
                        rows: t.rows,
                        columns: t.columns,
                        cellContentTypes: t.cellContentTypes,
                    })),
                );
                expect(
                    found.editingArtifacts,
                    "The pasted page should carry no editing-only table markup.",
                ).toEqual([]);
                return found;
            },
        );
        if (!pasted) throw new Error("The pasted page was never found.");

        await step("Check the pasted table works in its new book", async () => {
            // It has to be a working table, not a picture of one.
            await selectBook(page, otherBook);
            await switchTab(page, "edit");
            await goToPage(page, pasted.id);
            await waitForTableAttached(page);
            await clickCell(page, 0, 0);
            expect(
                (await measureChrome(page)).length,
                "Clicking a cell of the pasted table should raise the table's own chrome.",
            ).toBeGreaterThan(0);
        });

        await step("Go back to the book this file works in", async () => {
            await switchTab(page, "collection");
            await selectBook(page, bookFolder);
            await switchTab(page, "edit");
            expect(
                bloomApp.collectionDir.length,
                "The collection folder should be known.",
            ).toBeGreaterThan(0);
        });
    });

    // A corner handle changes a canvas element's width and height at once, which is what a table
    // needs: its rows share out the height the way its columns share out the width. Every cell of
    // a table holds a text box, so a table counts as has-text and would lose its corners with the
    // other text boxes; the `holds-table` class on the control frame is what keeps them (set in
    // CanvasElementSelectionUi.ts, honoured in editMode.less).
    // Second to last, before the deletion: a corner drag gives the table fixed row heights, and
    // the tests above are written for the sizing the ones before them left.
    test("re-tiles the cells when the table is resized by a corner", async ({
        page,
        step,
    }) => {
        let original = { width: 0, height: 0 };
        await step("Drag the bottom right corner out", async () => {
            await goToPage(page, canvasPage.id);
            await waitForTableAttached(page);
            await clickCell(page, 0, 0);
            const { before, after } = await dragCanvasElementCorner(
                page,
                "se",
                60,
                40,
            );
            expect(
                after.width > before.width && after.height > before.height,
                `Dragging the bottom right corner out should have made the table bigger, but it went ` +
                    `from ${Math.round(before.width)}x${Math.round(before.height)} to ` +
                    `${Math.round(after.width)}x${Math.round(after.height)}.`,
            ).toBe(true);
            original = { width: before.width, height: before.height };
            await expectCellsTile(page);
            await expectPictureInsideCell(page, 1, 1);
        });

        await step("Drag it back", async () => {
            // A resize a person cannot reverse by dragging the same handle the other way is a
            // resize they are stuck with.
            const { before, after } = await dragCanvasElementCorner(
                page,
                "se",
                -60,
                -40,
            );
            expect(
                Math.abs(after.width - original.width) < 4 &&
                    Math.abs(after.height - original.height) < 4,
                `Dragging the corner back should have returned the table to its old size of ` +
                    `${Math.round(original.width)}x${Math.round(original.height)}, but it went ` +
                    `from ${Math.round(before.width)}x${Math.round(before.height)} to ` +
                    `${Math.round(after.width)}x${Math.round(after.height)}.`,
            ).toBe(true);
            await expectCellsTile(page);
        });
    });

    test("deletes the table, leaving nothing of it in the book", async ({
        page,
        step,
    }) => {
        await step("Delete the table's canvas element", async () => {
            await goToPage(page, canvasPage.id);
            await waitForTableAttached(page);
            await clickCell(page, 0, 0);
            await deleteCanvasElement(page);
            await expect
                .poll(async () => getTableCount(page), {
                    message:
                        "Deleting the table's canvas element should have taken the table off " +
                        "the page.",
                })
                .toBe(0);
        });

        await step(
            "Leave the page, and check the book keeps nothing of the table",
            async () => {
                // Leaving the page is what makes Bloom save it.
                await goToPage(page, sectionPage.id);
                const saved = await readBook(page, bookFolder);
                const wasTheCanvasPage = saved.pages.find(
                    (p) => p.id === canvasPage.id,
                )!;
                expect(
                    wasTheCanvasPage.tables,
                    "The saved page should describe no table at all.",
                ).toEqual([]);
                expect(
                    wasTheCanvasPage.editingArtifacts,
                    "Deleting a table should leave none of its editing markup behind.",
                ).toEqual([]);
            },
        );

        await step("Go back to the Collection tab", async () => {
            // Leave Bloom where the next file expects to find it.
            await switchTab(page, "collection");
        });
    });
});
