// Text that does not fit a table cell (BL-17110). A row whose height was set by dragging its
// boundary keeps that height whatever is put in it, so a second language in a short row has no
// room. Bloom then cuts the text off at the edge of the cell's content area, as it does in a
// split-pane text box, rather than letting it hang over the row below, and marks the cell red.
// When the row is given room again (Expand, Shrink, or a drag), the mark goes. A table's rows never add
// up to more than its own box (BL-17166), so pulling its bottom edge outward neither pushes a row
// past the box nor marks anything. A cell whose text is cut off also gets a scroll bar, however
// little is cut off (BL-17458).
//
// The tests are serial and share one book: each starts from the state the one before it left, so
// the first failure is the one to read. Tables are a Pro-tier feature behind the "tables"
// experiment; see tables-core.spec.ts for why the collection is given both this way.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { waitForPageToSettle } from "../helpers/bookMaking";
import {
    getCanvasRect,
    isCanvasMarkedAsOverflowed,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { bottom } from "../helpers/geometry";
import { fillTextBoxPastItsBottom } from "../helpers/overflowMarks";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    beginBoundaryDrag,
    cellTextBox,
    clickCell,
    clickTableMenuCommand,
    closeAnyMenu,
    dragBoundary,
    dragTableBy,
    endBoundaryDrag,
    expectBoundaryDragDoesNothing,
    expectCellsTile,
    expectOverflowMarksMatchWhatFits,
    expectTableSettlesUnmarked,
    getCellLanguages,
    getCellOverflowMarks,
    getCellTextBottom,
    getCellTextClipping,
    getCellTextCutOffIn,
    getTableShape,
    makeBookWithTableOnCanvasPage,
    measureTable,
    moveBoundaryDragTo,
    openTableMenu,
    setRowSize,
    toggleCellLanguageInCellMenu,
    toggleMenuCellLanguage,
    typeInCell,
    waitForCellOverflowMarks,
} from "../helpers/tables";
import { waitForScrollBarOf } from "../helpers/textBoxScrollBars";
import { undo } from "../helpers/undo";
import { switchTab, withZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-overflow",
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test.describe.configure({ mode: "serial" });

// The cell this file fills: the top row, so that what overflows it would land on the row below.
const ROW = 0;
const COLUMN = 1;

// Far enough to leave a two-language cell too short for both languages, and too short for nothing
// else: a new table's rows are taller than this by a good margin, and one line of text still fits
// in what is left.
const SHRINK_ROW_BY = -50;
// Far enough to give the two languages their room back.
const GROW_ROW_BY = 120;

// One paragraph that wraps onto two lines in a new table's column, which leaves room below it in
// a new table's row. One paragraph, because bloom-player's leniency with a bubble is largest for a
// bubble of one paragraph.
const TWO_LINES = "Two short lines of text.";
// How far, in lines, the scroll-bar test's drag leaves the text running past the bottom of its
// box: well under the half line or more that bloom-player lets a bubble's text run past it without
// a scroll bar, and well over the rounding of a drag to whole pixels.
const LINES_PAST_THE_BOX = 0.3;

/**
 * How far the bottom of a cell's text is below the bottom of its text box, in lines (negative
 * when the text has room to spare), and the height of a line in screen pixels.
 */
async function measureTextPastBox(
    box: Locator,
): Promise<{ linesPast: number; lineHeight: number }> {
    return box.evaluate((element) => {
        const paragraph = element.lastElementChild!;
        const boxRect = element.getBoundingClientRect();
        // The page is scaled, so convert CSS pixels to screen pixels.
        const scale = boxRect.height / (element as HTMLElement).offsetHeight;
        const lineHeight =
            parseFloat(getComputedStyle(paragraph).lineHeight) * scale;
        const past = paragraph.getBoundingClientRect().bottom - boxRect.bottom;
        return { linesPast: past / lineHeight, lineHeight };
    });
}

/**
 * Make a book whose Canvas page holds a new table, showing English and French, and type
 * `english` and a French word into the cell this file fills.
 */
async function makeBookWithTwoLanguageTable(
    page: Page,
    english: string,
): Promise<void> {
    await makeBookWithTableOnCanvasPage(page, ["en"]);
    // A new text cell shows L1 only. Tick L2 for the whole column, since a later test types French
    // into the row below as well.
    await clickCell(page, ROW, COLUMN);
    await openTableMenu(page, "column", COLUMN);
    await toggleMenuCellLanguage(page, "L2");
    await closeAnyMenu(page);
    for (const row of [ROW, ROW + 1])
        expect(
            await getCellLanguages(page, row, COLUMN),
            `The cell in row ${row} should show L1 and L2 once L2 is ticked in its column's menu.`,
        ).toEqual(["en", "fr"]);
    // Text to see: an empty box draws nothing, cut off or not. French first: English that takes
    // several lines can push the French box out of the cell, where a click cannot reach it.
    await typeInCell(page, ROW, COLUMN, "fr", "Français");
    await typeInCell(page, ROW, COLUMN, "en", english);
}

test.describe("text that does not fit a table cell", () => {
    test("a short row cuts off a second language and marks the cell", async ({
        page,
        step,
    }) => {
        // This test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step(
            "Make a book with a table, showing two languages",
            async () => {
                await makeBookWithTwoLanguageTable(page, "English");
            },
        );

        await step("Check the new table's row has room for both", async () => {
            await waitForCellOverflowMarks(page, ROW, COLUMN, false);
            expect(
                (await getCellTextClipping(page, ROW, COLUMN, "fr"))
                    .reachesPastCell,
                "A new table's row should be tall enough for two languages.",
            ).toBe(false);
        });

        await step("Drag the row's bottom boundary up", async () => {
            await dragBoundary(page, "row", ROW, SHRINK_ROW_BY);
        });

        await step(
            "Check L2 is cut off at the cell's edge, and the cell is marked",
            async () => {
                await waitForCellOverflowMarks(page, ROW, COLUMN, true);
                const clipping = await getCellTextClipping(
                    page,
                    ROW,
                    COLUMN,
                    "fr",
                );
                expect(
                    clipping.reachesPastCell,
                    "The short row should leave L2 without room, or this test checks nothing.",
                ).toBe(true);
                expect(
                    clipping.partPastCellShows,
                    "The part of L2 past the cell's edge should be cut off, not drawn over the row below.",
                ).toBe(false);
            },
        );
    });

    test("choosing Expand for the row clears the mark", async ({ page }) => {
        await setRowSize(page, ROW, "Expand");
        await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        expect(
            (await getCellTextClipping(page, ROW, COLUMN, "fr"))
                .reachesPastCell,
        ).toBe(false);
    });

    test("dragging the row's boundary down again clears the mark", async ({
        page,
    }) => {
        await dragBoundary(page, "row", ROW, SHRINK_ROW_BY);
        await waitForCellOverflowMarks(page, ROW, COLUMN, true);

        await dragBoundary(page, "row", ROW, GROW_ROW_BY);
        await waitForCellOverflowMarks(page, ROW, COLUMN, false);
    });

    test("choosing Shrink for the row clears the mark", async ({ page }) => {
        await dragBoundary(page, "row", ROW, -GROW_ROW_BY);
        await waitForCellOverflowMarks(page, ROW, COLUMN, true);

        await setRowSize(page, ROW, "Shrink");
        await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        expect(
            (await getCellTextClipping(page, ROW, COLUMN, "fr"))
                .reachesPastCell,
        ).toBe(false);
    });

    test("pulling the table's bottom edge outward leaves its rows inside its box, and unmarked", async ({
        page,
    }) => {
        const lastRow = 1;
        await typeInCell(page, lastRow, COLUMN, "fr", "Français");

        // The last row's bottom boundary is the table's bottom edge. A table's rows never add up
        // to more than its box (BL-17166), so a full table has nothing to give the last row there.
        await expectBoundaryDragDoesNothing(
            page,
            "row",
            lastRow,
            2 * GROW_ROW_BY,
        );
        await expectCellsTile(page);
        await expectTableSettlesUnmarked(page);

        // The same press, pulled inward, does move the edge: so the outward pull above reached
        // the table's bottom edge and was refused, rather than missing it.
        await dragBoundary(page, "row", lastRow, SHRINK_ROW_BY);
    });
});

// The marks have to be right at every moment, not only once a drag is over: while the mouse button
// is still down on a boundary, and straight after an undo or a row is added or deleted. These
// tests share a second book, whose English text is a sentence, so that it takes more lines in a
// narrower column.
test.describe("overflow marks follow a table as it changes", () => {
    // Enough short words to wrap onto more lines in any narrower column.
    const SENTENCE = "one two three four five six seven eight nine ten";
    // Room left in a row that hugs its text and is then fixed by a drag.
    const ROOM_TO_SPARE = 10;

    /**
     * Hold the mouse button down on a boundary, move it by `tooSmallAt`, check that the cell is
     * marked, move it back to where it started, check that the mark has gone, and only then let
     * go of the button.
     */
    async function expectMarkFollowsDrag(
        page: Page,
        what: "row" | "column",
        index: number,
        tooSmallAt: number,
    ): Promise<void> {
        await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        const drag = await beginBoundaryDrag(page, what, index);
        try {
            await moveBoundaryDragTo(page, drag, tooSmallAt);
            await waitForCellOverflowMarks(page, ROW, COLUMN, true);
            await moveBoundaryDragTo(page, drag, 0);
            await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        } finally {
            await endBoundaryDrag(page);
        }
    }

    test("the mark follows a row's boundary while the mouse button is still down", async ({
        page,
        step,
    }) => {
        // This test also pays for making the second book.
        test.setTimeout(slowed(300000));
        await step("Make a second book with a table", async () => {
            await makeBookWithTwoLanguageTable(page, SENTENCE);
        });
        await step(
            "Give the row a fixed height with a little room to spare",
            async () => {
                await setRowSize(page, ROW, "Shrink");
                await dragBoundary(page, "row", ROW, ROOM_TO_SPARE);
            },
        );
        await step(
            "Drag the row's boundary up and back without letting go",
            async () => {
                await expectMarkFollowsDrag(page, "row", ROW, SHRINK_ROW_BY);
            },
        );
    });

    test("the mark follows a column's boundary while the mouse button is still down", async ({
        page,
        step,
    }) => {
        const narrowBy = await step(
            "Work out how far leaves the column a third as wide",
            async () => {
                const measured = await measureTable(page);
                const width = measured.cells.find(
                    (c) => c.row === ROW && c.column === COLUMN,
                )!.rect.width;
                return -Math.round((width * 2) / 3);
            },
        );
        if (narrowBy === undefined)
            throw new Error("The column was never measured.");
        await step(
            "Drag the column's boundary left and back without letting go",
            async () => {
                // The row keeps its height, so the sentence wraps onto more lines than it has
                // room for.
                await expectMarkFollowsDrag(page, "column", COLUMN, narrowBy);
            },
        );
    });

    test("the marks are right after each Undo", async ({ page, step }) => {
        // The row's recorded height at each stage, to tell what an undo put back.
        const rowHeight = async () =>
            (await getTableShape(page)).rowHeights[ROW];
        const withRoom = await rowHeight();
        const tooShort = await step(
            "Drag the row short, then tall again",
            async () => {
                await dragBoundary(page, "row", ROW, SHRINK_ROW_BY);
                await waitForCellOverflowMarks(page, ROW, COLUMN, true);
                const short = await rowHeight();
                await dragBoundary(page, "row", ROW, GROW_ROW_BY);
                await waitForCellOverflowMarks(page, ROW, COLUMN, false);
                return short;
            },
        );
        await step("Undo: the row is short again, and marked", async () => {
            await undo(page);
            await expect
                .poll(rowHeight, {
                    message:
                        "The undo should have made the row too short again.",
                })
                .toBe(tooShort);
            await waitForCellOverflowMarks(page, ROW, COLUMN, true);
        });
        await step("Undo again: the row has room, and no mark", async () => {
            await undo(page);
            await expect
                .poll(rowHeight, {
                    message:
                        "The second undo should have given the row its room back.",
                })
                .toBe(withRoom);
            await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        });
    });

    // The table keeps its height, so a row added to it takes room from the rows that grow to
    // fill it, and deleting that row gives the room back. Neither is a drag, and neither changes
    // the text, so the marks are right afterwards only if the operation itself has them checked.
    test("the marks are right after a row is added and after one is deleted", async ({
        page,
        step,
    }) => {
        const sentenceCell = { row: ROW, column: COLUMN };
        const rowsBefore = (await getTableShape(page)).rows;
        await step("Let both rows share the table's height", async () => {
            await setRowSize(page, ROW, "Expand");
            expect(
                await expectOverflowMarksMatchWhatFits(page),
                "With the rows sharing the table, only the cell holding the sentence should be too small.",
            ).toEqual([sentenceCell]);
        });
        await step("Add a row above the row that overflows", async () => {
            await clickCell(page, ROW, 0);
            await openTableMenu(page, "row", ROW);
            await clickTableMenuCommand(page, "Add Row Above");
            await expect
                .poll(async () => (await getTableShape(page)).rows)
                .toBe(rowsBefore + 1);
            const marked = await expectOverflowMarksMatchWhatFits(page);
            expect(
                marked,
                "The cell that overflowed is one row lower now, and should still be marked.",
            ).toContainEqual({ row: ROW + 1, column: COLUMN });
            expect(
                marked.length,
                "The new row should have left other cells too small as well, or this test checks nothing.",
            ).toBeGreaterThan(1);
        });
        await step("Delete the new row", async () => {
            await openTableMenu(page, "row", ROW);
            await clickTableMenuCommand(page, "Delete Row");
            await expect
                .poll(async () => (await getTableShape(page)).rows)
                .toBe(rowsBefore);
            expect(
                await expectOverflowMarksMatchWhatFits(page),
                "With the new row gone, only the cell holding the sentence should be too small again.",
            ).toEqual([sentenceCell]);
        });
    });

    test("a BloomPUB cuts off text that does not fit its cell", async ({
        page,
        step,
    }) => {
        await step(
            "Drag the row too short for the second language",
            async () => {
                // Short enough that the French box is left reaching past the cell. A row a little
                // too short only makes the English box shrink, and that box then scrolls.
                await dragBoundary(page, "row", ROW, SHRINK_ROW_BY);
                await waitForCellOverflowMarks(page, ROW, COLUMN, true);
                expect(
                    (await getCellTextClipping(page, ROW, COLUMN, "fr"))
                        .reachesPastCell,
                    "The row should leave the second language without room, or this test checks nothing.",
                ).toBe(true);
            },
        );
        const player = await step("Open the BloomPUB preview", async () => {
            await openPublishDestination(page, "BloomPUB");
            return showBloomPubPreview(page);
        });
        if (!player) throw new Error("The BloomPUB preview never opened.");
        await step("Check the cell cuts off its text there too", async () => {
            const cutOff = await getCellTextCutOffIn(player, ROW, COLUMN);
            expect(
                cutOff.reachesPastCell,
                "The published row should be too short for its text, or this test checks nothing.",
            ).toBe(true);
            expect(
                cutOff.cellCutsItOff,
                "The published cell should cut off the text that does not fit it.",
            ).toBe(true);
        });
        await step("Go back to the Collection tab", async () => {
            await switchTab(page, "collection");
        });
    });
});

// Where a canvas element is decides whether its text runs past the picture it is on, so Bloom checks
// the text again when the element is moved with the mouse, as soon as the button is let go.
test.describe("moving a canvas element checks its text again", () => {
    // The table's last row, whose text is taken past the bottom of the picture.
    const LAST_ROW = 1;
    // How far past the picture's bottom edge the last row's text is taken.
    const PAST_THE_PICTURE_BY = 40;
    // A zoom at which the whole of a Canvas page's picture fits the nightly window.
    const ZOOM_TO_SEE_THE_WHOLE_PICTURE = 60;

    test("a table moved back inside the picture loses the marks of the rows that ran past it", async ({
        page,
        step,
    }) => {
        // This test also pays for making a third book.
        test.setTimeout(slowed(300000));
        await step(
            "Make a book with a table, showing two languages",
            async () => {
                await makeBookWithTwoLanguageTable(page, "English");
                await typeInCell(page, LAST_ROW, COLUMN, "fr", "Français");
            },
        );
        // At the nightly window size the bottom of the picture is below the window at 100%, and a
        // drag cannot take the table past what the window shows. Zoomed out, the whole picture shows.
        await withZoom(page, ZOOM_TO_SEE_THE_WHOLE_PICTURE, async () => {
            await step(
                "Move the table down until its last row's text runs past the bottom of the picture",
                async () => {
                    // Moving the table, not dragging the row: with two languages showing, a
                    // cell's text boxes keep their own height, so a taller row does not take the
                    // text any lower.
                    const canvasBottom = bottom(await getCanvasRect(page));
                    const textBottom = await getCellTextBottom(
                        page,
                        LAST_ROW,
                        COLUMN,
                    );
                    await dragTableBy(
                        page,
                        0,
                        0,
                        canvasBottom - textBottom + PAST_THE_PICTURE_BY,
                    );
                    expect(
                        await getCellTextBottom(page, LAST_ROW, COLUMN),
                        "The last row's text should now reach past the picture, or this tests nothing.",
                    ).toBeGreaterThan(bottom(await getCanvasRect(page)));
                },
            );
            await step(
                "Check the text past the picture is marked, and the picture too",
                async () => {
                    await waitForCellOverflowMarks(
                        page,
                        LAST_ROW,
                        COLUMN,
                        true,
                    );
                    expect(
                        await getCellOverflowMarks(page, LAST_ROW, COLUMN),
                    ).toContain("thisOverflowingParent");
                    expect(await isCanvasMarkedAsOverflowed(page)).toBe(true);
                    // Nothing else is going to clear them: only the move below should.
                    await waitForPageToSettle(page);
                    expect(
                        await getCellOverflowMarks(page, LAST_ROW, COLUMN),
                        "The marks should stay until the table is moved.",
                    ).toContain("thisOverflowingParent");
                },
            );
            await step(
                "Move the table up until all of it is inside the picture",
                async () => {
                    const measured = await measureTable(page);
                    const lowestCell = Math.max(
                        ...measured.cells.map((c) => bottom(c.rect)),
                    );
                    const canvasRect = await getCanvasRect(page);
                    const upBy =
                        lowestCell - bottom(canvasRect) + PAST_THE_PICTURE_BY;
                    expect(
                        measured.rect.y - upBy,
                        "There should be room above the table to move it up that far, or this tests nothing.",
                    ).toBeGreaterThan(canvasRect.y);
                    await dragTableBy(page, 0, 0, -upBy);
                    const after = await measureTable(page);
                    expect(
                        Math.max(...after.cells.map((c) => bottom(c.rect))),
                        "Every row should now be inside the picture.",
                    ).toBeLessThan(bottom(await getCanvasRect(page)));
                },
            );
            await step(
                "Check the marks went when the mouse was let go",
                async () => {
                    await waitForCellOverflowMarks(
                        page,
                        LAST_ROW,
                        COLUMN,
                        false,
                    );
                    await expect
                        .poll(() => isCanvasMarkedAsOverflowed(page), {
                            message:
                                "The picture should no longer be marked as overflowed.",
                        })
                        .toBe(false);
                },
            );
        });
    });
});

// Bloom checks a text box for overflow as it is typed in, and that has to hold for a box the
// page did not have, or did not show, when it loaded: a language ticked in a cell's Languages
// menu, and a new row's cells. These tests share a fourth book, which shows only Language 1 to
// start with.
test.describe("a box added or shown after the page loaded is checked as it is typed in", () => {
    // The cell whose Language 2 the first test fills.
    const languageCell = { row: ROW, column: COLUMN };

    test("typing more than fits into a language ticked in a cell's menu marks the cell", async ({
        page,
        step,
    }) => {
        // This test also pays for making a fourth book.
        test.setTimeout(slowed(300000));
        await step(
            "Make a book with a table, showing one language",
            async () => {
                await makeBookWithTableOnCanvasPage(page, ["en"]);
            },
        );
        await step("Tick Language 2 in the cell's Languages menu", async () => {
            expect(await getCellLanguages(page, ROW, COLUMN)).toEqual(["en"]);
            await toggleCellLanguageInCellMenu(page, ROW, COLUMN, "L2");
            expect(await getCellLanguages(page, ROW, COLUMN)).toEqual([
                "en",
                "fr",
            ]);
            await waitForCellOverflowMarks(page, ROW, COLUMN, false);
        });
        await step(
            "Type in the Language 2 box until its text does not fit",
            async () => {
                await fillTextBoxPastItsBottom(
                    page,
                    await cellTextBox(page, ROW, COLUMN, "fr"),
                );
            },
        );
        await step("Check that cell is marked, and no other", async () => {
            await waitForCellOverflowMarks(page, ROW, COLUMN, true);
            expect(await expectOverflowMarksMatchWhatFits(page)).toEqual([
                languageCell,
            ]);
        });
    });

    test("typing more than fits into a new row's cell marks the cell", async ({
        page,
        step,
    }) => {
        const newRow = await step(
            "Add a row below the last one from the row menu",
            async () => {
                const rowsBefore = (await getTableShape(page)).rows;
                const lastRow = rowsBefore - 1;
                await clickCell(page, lastRow, 0);
                await openTableMenu(page, "row", lastRow);
                await clickTableMenuCommand(page, "Add Row Below");
                await expect
                    .poll(async () => (await getTableShape(page)).rows)
                    .toBe(rowsBefore + 1);
                return lastRow + 1;
            },
        );
        if (newRow === undefined) throw new Error("No row was added.");
        await step(
            "Type in the new row's cell until its text does not fit",
            async () => {
                await waitForCellOverflowMarks(page, newRow, COLUMN, false);
                await fillTextBoxPastItsBottom(
                    page,
                    await cellTextBox(page, newRow, COLUMN, "en"),
                );
            },
        );
        await step("Check that cell is marked, and no other", async () => {
            await waitForCellOverflowMarks(page, newRow, COLUMN, true);
            expect(await expectOverflowMarksMatchWhatFits(page)).toEqual([
                languageCell,
                { row: newRow, column: COLUMN },
            ]);
        });
    });

    // A table is a canvas element, and bloom-player, which draws the scroll bars, is lenient with
    // the text of a speech bubble, which is sized to fit its text: a bubble gets no scroll bar until
    // its text runs more than about half a line past it. A cell is sized like any other text box,
    // so its text gets a scroll bar as soon as any of it is cut off (BL-17458). Last in the file,
    // because the drag marks a cell that the tests above do not expect.
    test("a cell whose text runs a little past it gets a scroll bar", async ({
        page,
        step,
    }) => {
        // A cell no test above has typed in, in a row with no other text.
        const scrollCell = { row: ROW + 1, column: 0 };
        const box = await cellTextBox(
            page,
            scrollCell.row,
            scrollCell.column,
            "en",
        );
        const fit = await step(
            "Fill the cell with text that fits, with no scroll bar",
            async () => {
                await typeInCell(
                    page,
                    scrollCell.row,
                    scrollCell.column,
                    "en",
                    TWO_LINES,
                );
                const measured = await measureTextPastBox(box);
                expect(
                    measured.linesPast,
                    "test setup: a new table's row should have room for the text",
                ).toBeLessThan(0);
                await waitForScrollBarOf(
                    box,
                    false,
                    "The text box of a cell whose text fits",
                );
                return measured;
            },
        );
        if (fit === undefined) throw new Error("The cell was never measured.");
        const { linesPast, lineHeight } = fit;
        await step(
            "Drag the row's bottom boundary up into the text",
            async () => {
                await dragBoundary(
                    page,
                    "row",
                    scrollCell.row,
                    Math.round((linesPast - LINES_PAST_THE_BOX) * lineHeight),
                );
                const after = await measureTextPastBox(box);
                expect(
                    after.linesPast,
                    "test setup: the drag should leave a little of the text past the box",
                ).toBeGreaterThan(LINES_PAST_THE_BOX / 2);
                expect(
                    after.linesPast,
                    "test setup: the drag should leave less than half a line past the box, or a bubble would get a scroll bar too",
                ).toBeLessThan(0.5);
            },
        );
        await step("Check the cell has a scroll bar", async () => {
            await waitForScrollBarOf(
                box,
                true,
                "The text box of a cell whose text runs a little past it",
            );
        });
    });
});
