// Making and editing a table on a canvas page: the path a person takes the first time, from
// dragging the Table icon out of the Canvas tool to seeing the finished table in a BloomPUB
// preview. Tests tagged [Test Case ID 826] automate Notion test case 826, "Tables on a
// canvas page and in Change Layout"; the BloomPUB preview tests have no card yet.
//
// This is the file to read first when tables break. It covers only the steps that have to work for
// the feature to be usable at all; the content types, the layout paths and the contention between a
// cell's own behaviour and the canvas element's are in tables-extended.spec.ts.
//
// Two things about the setup are load-bearing:
//
//  - Tables are a Pro-tier feature behind the "tables" experiment, so the collection is given both.
//    The tier comes from a real subscription code written into the .bloomCollection, because Bloom
//    reads the tier as it opens the collection and then keeps it; the experiment comes from the
//    --experimental-features argument, which Bloom accepts only beside --e2e, rather than the saved
//    setting, which would outlive the run. See kEnterpriseSubscriptionCode in
//    helpers/collectionSettings.ts and ExperimentalFeatures.cs.
//  - The tests are serial and share one book: each starts from the state the one before it left.
//    So a failure part way through leaves the later tests failing on setup, and the first failure
//    is the one to read.
//
// Every assertion about how the table looks is relative: cells tile each other, widths sum, rects
// lie inside rects. Nothing here compares a size with a pixel count, because the suite runs at
// whatever window size the machine has. See helpers/geometry.ts.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    type IBookPage,
} from "../helpers/bookMaking";
import { waitForBookWithPageCount } from "../helpers/bookHtml";
import {
    closeCanvasElementMenu,
    duplicateCanvasElement,
    dragPaletteItemOntoCanvas,
    getCanvasElementCount,
    getCanvasElementMenuItems,
    clearCanvasElementSelection,
    getCanvasRect,
    openCanvasTool,
} from "../helpers/canvasElements";
import { bottom, describeRect, right } from "../helpers/geometry";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import {
    getInlineImageInEveryLanguage,
    nudgeInlineImageDown,
    pastePictureIntoText,
} from "../helpers/inlineImages";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
} from "../helpers/collectionSettings";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    cell,
    cellTextBox,
    clickAddButton,
    countCellPictures,
    countDrawingSurfacesInCells,
    dragBoundary,
    dragTableBy,
    clickCell,
    clickCellPicture,
    clickCellText,
    clickTableMenuCommand,
    expectCellsTile,
    expectFormatGearInsideCell,
    expectPictureInsideCell,
    expectTableInsideCanvas,
    expectTablesRenderAsGrids,
    getCellText,
    getTableCount,
    getTableShape,
    tableElement,
    measureTable,
    openTableMenu,
    rightClickCell,
    setCellContentType,
    typeInCell,
    waitForTableAttached,
} from "../helpers/tables";
import { realClick } from "../helpers/realClick";
import { undo } from "../helpers/undo";
import { copyToClipboard } from "../helpers/clipboard";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-core",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test.describe.configure({ mode: "serial" });

// The picture a cell gets. Small, and shipped with the suite, so the test needs nothing from
// outside this folder.
const IMAGE_FILE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

// The canvas page the table goes on, and the book folder, both set by the first test.
let canvasPage: IBookPage;
let bookFolder: string;

test.describe("a table on a canvas page", () => {
    test("appears when the Table icon is dragged onto the canvas [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        // This test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step("Check that this collection may use tables", async () => {
            // Sanity check the two gates on tables before anything depends on them, so that a
            // missing Table icon later is not mistaken for a broken palette. `enabled` is the
            // subscription tier and `visible` the experiment, so a failure here says which of the
            // two is missing.
            const tableFeature = await getFeatureStatus(page, "table");
            expect(
                {
                    enabled: tableFeature.enabled,
                    visible: tableFeature.visible,
                },
                `Tables need the Pro tier (enabled) and the "tables" experiment (visible); ` +
                    `Bloom says they are not both in place, so nothing below can work. Bloom's ` +
                    `whole answer: ${JSON.stringify(tableFeature)}`,
            ).toEqual({ enabled: true, visible: true });
        });

        await step("Make a book and add a Canvas page", async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Canvas");
            [canvasPage] = await getContentPages(page);
            await goToPage(page, canvasPage.id);
        });

        await step("Check the Canvas page starts out empty", async () => {
            // So that a later failure cannot be blamed on a page that already had something on it.
            await openCanvasTool(page);
            expect(
                await getCanvasElementCount(page),
                "The Canvas page should start with just its background image.",
            ).toBe(1);
            expect(
                await getTableCount(page),
                "The Canvas page should start with no table.",
            ).toBe(0);
        });

        await step("Drag the Table icon onto the canvas", async () => {
            // Into the upper left of the canvas rather than the middle, which is where a drop
            // lands by default. A later test duplicates this table, and the copy is placed below
            // and to the right of it; from the middle of the page that copy falls off the right
            // edge and is clipped.
            await dragPaletteItemOntoCanvas(page, "table", {
                xFraction: 0.3,
                yFraction: 0.25,
            });
            expect(
                await getTableCount(page),
                "Dragging the Table icon onto the canvas should have made one table.",
            ).toBe(1);
            await waitForTableAttached(page);
            await expectTableInsideCanvas(page);
        });

        await step(
            "Check the new table is two rows by two columns",
            async () => {
                const shape = await getTableShape(page);
                expect(
                    { rows: shape.rows, columns: shape.columns },
                    "A new table should be two rows by two columns.",
                ).toEqual({ rows: 2, columns: 2 });
                await expectCellsTile(page);
            },
        );

        await step("Check every cell is a text box", async () => {
            for (let row = 0; row < 2; row++)
                for (let column = 0; column < 2; column++) {
                    const target = await cell(page, row, column);
                    await expect(
                        target,
                        `The cell at row ${row}, column ${column} should hold text.`,
                    ).toHaveAttribute("data-content-type", "text");
                    await expect(
                        target.locator('.bloom-editable[lang="en"]'),
                        `The cell at row ${row}, column ${column} should have an English text ` +
                            `box.`,
                    ).toHaveCount(1);
                }
        });
    });

    test("takes typing in a cell, with the format gear inside the cell [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step("Type in the first cell", async () => {
            await typeInCell(page, 0, 0, "en", "Apple");
            expect(
                await getCellText(page, 0, 0, "en"),
                "The cell should hold what was typed in it.",
            ).toBe("Apple");
        });

        await step("Check the format gear sits inside the cell", async () => {
            // The gear belongs to the cell, not to the page: a gear drawn outside its cell is how
            // a person sees that Bloom has placed it against the wrong box.
            await expectFormatGearInsideCell(page, 0, 0);
        });
    });

    // A table's canvas element answers a press on its text the way every text canvas element does:
    // the first press selects the element, and may drag it, without putting the caret in the text;
    // a press on the text of the selected element puts the caret there (BL-17269).
    test("is selected, not edited, by a first click on a cell's text, and can be dragged by it", async ({
        page,
        step,
    }) => {
        const textBox = await cellTextBox(page, 1, 1, "en");
        // The middle of the cell's text box, in the window's coordinates.
        const middleOfText = async () => {
            const box = await textBox.boundingBox();
            if (!box)
                throw new Error(
                    "The text box in the cell at row 1, column 1 has no box on screen.",
                );
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };

        await step("Click once on the text of a cell", async () => {
            await clearCanvasElementSelection(page);
            await realClick(textBox);
            await expect(
                tableElement(page),
                "The first click on a cell's text should have selected the table.",
            ).toHaveAttribute("data-bloom-active", "true", {
                timeout: slowed(15000),
            });
            await expect(
                textBox,
                "The first click on a cell's text should select the table, not put the caret " +
                    "in the cell.",
            ).not.toBeFocused();
        });

        await step("Drag the table by the text of a cell", async () => {
            await clearCanvasElementSelection(page);
            const there = await dragTableBy(
                page,
                0,
                40,
                30,
                await middleOfText(),
            );
            // Not the exact distance: Bloom snaps a dragged element to a grid in the page's own
            // pixels, which the zoom scales. Moving right and down by a good part of the drag is
            // what shows the press started a move rather than a text selection.
            expect(
                {
                    right: there.after.x - there.before.x > 20,
                    down: there.after.y - there.before.y > 15,
                },
                "Dragging from the text of a cell of an unselected table should have moved the " +
                    `table right and down, from ${describeRect(there.before)} to ` +
                    `${describeRect(there.after)}.`,
            ).toEqual({ right: true, down: true });
            await expect(
                textBox,
                "Dragging the table should not have put the caret in the cell.",
            ).not.toBeFocused();
            await expectTableInsideCanvas(page);

            // Back to where it was, because a later test duplicates this table and the copy goes
            // below and to the right of it. The table is selected now, and a drag from a cell's
            // text moves a selected table that is not being typed in, too.
            const back = await dragTableBy(
                page,
                0,
                -40,
                -30,
                await middleOfText(),
            );
            expect(
                Math.abs(back.after.x - there.before.x) <= 15 &&
                    Math.abs(back.after.y - there.before.y) <= 15,
                "Dragging the selected table back by the text of a cell should have put it " +
                    `about where it started, ${describeRect(there.before)}, but it is at ` +
                    `${describeRect(back.after)}.`,
            ).toBe(true);
            await expect(
                textBox,
                "Dragging the selected table should not have put the caret in the cell.",
            ).not.toBeFocused();
        });

        await step(
            "Click the text of the cell in the selected table",
            async () => {
                await expect(
                    tableElement(page),
                    "The table should still be selected after it was dragged.",
                ).toHaveAttribute("data-bloom-active", "true");
                // clickCellText presses once, now that the table is selected, and fails unless
                // that press puts the caret in the cell.
                await clickCellText(page, 1, 1, "en");
            },
        );
    });

    // A press on an inline picture in a cell's text belongs to the picture, which the person is
    // dragging along the text; it must not also start dragging the table, even when the table is
    // not selected and so a press on the text around the picture would.
    test("drags a picture in a cell's text without moving the table", async ({
        page,
        step,
    }) => {
        // The first cell's text group. A cell's place among the table's children is its place
        // in the grid, and this page has one table, so this finds one group.
        const group =
            ".bloom-table > .bloom-cell:nth-child(1 of .bloom-cell) .bloom-translationGroup";
        let imageId = "";
        await step("Put a picture in the text of a cell", async () => {
            await clickCellText(page, 0, 0, "en");
            // Pasted, because a right-click in a cell opens the Cell menu, which has no Insert Image.
            // Not IMAGE_FILE: a later test chooses that for a picture cell and expects its own name,
            // which a copy already in the book folder would make Bloom change.
            await copyToClipboard(page, {
                picture: Path.resolve(
                    Path.dirname(IMAGE_FILE),
                    "blue-square.png",
                ),
            });
            imageId = await pastePictureIntoText(page, group, "en");
        });

        await step(
            "Drag the picture along the text of the unselected table",
            async () => {
                await clearCanvasElementSelection(page);
                const before = (await measureTable(page)).rect;
                // Whether the picture can move down this short text is not what this checks.
                await nudgeInlineImageDown(page, group, "en", imageId, 20);
                const after = (await measureTable(page)).rect;
                expect(
                    { x: after.x, y: after.y },
                    "Dragging a picture in a cell's text should not have moved the table, which " +
                        `was at ${describeRect(before)} and is now at ${describeRect(after)}.`,
                ).toEqual({ x: before.x, y: before.y });
            },
        );

        await step("Take the picture out again", async () => {
            // Later tests save, duplicate and publish this table, and expect no picture in it.
            // Undone, because a right-click on the picture opens the Cell menu, which has no
            // Delete for it. The paste is the oldest change here, so undoing it is the last
            // undo; the picture's move along the text may be one more before it.
            const picturesInCell = async () =>
                (await getInlineImageInEveryLanguage(page, group, imageId))
                    .length;
            for (let undos = 0; undos < 3; undos++) {
                await undo(page);
                const gone = await expect
                    .poll(picturesInCell, { timeout: slowed(5000) })
                    .toBe(0)
                    .then(
                        () => true,
                        () => false,
                    );
                if (gone) break;
            }
            expect(
                await picturesInCell(),
                `Undo did not take picture ${imageId} out of the cell again.`,
            ).toBe(0);
        });
    });

    // The table's "+" button for a new row sits just under its bottom edge, in the same band as
    // the table pill. Bloom's canvas element toolbar starts below that whole band, so a press
    // aimed at the "+" reaches the "+" rather than the toolbar's Delete button.
    test("gains a row from the bottom + button [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step(
            "Press the + button under the table's bottom edge",
            async () => {
                await clickCell(page, 0, 0);
                const grown = await clickAddButton(page, "row");
                expect(
                    grown.rows,
                    "The + button should have added a third row.",
                ).toBe(3);
                await expectCellsTile(page);
            },
        );

        await step("Take the new row off again", async () => {
            // The tests in this file share one table, and the ones after this expect the two rows
            // it started with.
            await openTableMenu(page, "row", 2);
            await clickTableMenuCommand(page, "Delete Row");
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message:
                        "Delete Row should have taken the table back to two rows.",
                })
                .toBe(2);
        });
    });

    test("gains a column from the right + button, and a row and back from the row menu [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step(
            "Add a column with the + button on the right edge",
            async () => {
                await clickCell(page, 0, 0);
                const widened = await clickAddButton(page, "column");
                expect(
                    widened.columns,
                    "The + button on the right edge should have added a third column.",
                ).toBe(3);
                await expectCellsTile(page);
            },
        );

        await step("Delete that column from the column menu", async () => {
            await openTableMenu(page, "column", 2);
            await clickTableMenuCommand(page, "Delete Column");
            await expect
                .poll(async () => (await getTableShape(page)).columns, {
                    message:
                        "Delete Column should have taken the table back to two columns.",
                })
                .toBe(2);
        });

        await step("Add a row from the row menu", async () => {
            // The row menu, which inserts below the row it was opened on, rather than the bottom
            // "+", which always appends at the far edge. The test above covers the "+".
            await openTableMenu(page, "row", 1);
            await clickTableMenuCommand(page, "Add Row Below");
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message: "Add Row Below should have made a third row.",
                })
                .toBe(3);
            await expectCellsTile(page);
        });

        await step("Type in the new row", async () => {
            // A row that cannot be typed in is not a row.
            await typeInCell(page, 2, 0, "en", "Cherry");
            expect(await getCellText(page, 2, 0, "en")).toBe("Cherry");
        });

        await step("Delete that row from the row menu", async () => {
            await openTableMenu(page, "row", 2);
            await clickTableMenuCommand(page, "Delete Row");
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message:
                        "Delete Row should have taken the table back to two rows.",
                })
                .toBe(2);
            await expectCellsTile(page);
            expect(
                await getCellText(page, 0, 0, "en"),
                "Deleting the third row should have left the first row's text alone.",
            ).toBe("Apple");
        });
    });

    test("undoes a row addition [Test Case ID 826]", async ({ page, step }) => {
        await step("Add a row from the row menu", async () => {
            await clickCell(page, 0, 0);
            await openTableMenu(page, "row", 1);
            await clickTableMenuCommand(page, "Add Row Below");
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message: "Sanity check: the row was added.",
                })
                .toBe(3);
        });

        await step("Undo, and check the row has gone", async () => {
            await undo(page);
            await expect
                .poll(async () => (await getTableShape(page)).rows, {
                    message: "Undo should have taken the added row away again.",
                })
                .toBe(2);
            await expectCellsTile(page);
        });
    });

    test("resizes a column when its boundary is dragged [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const before = await step("Measure the columns", async () => {
            await clickCell(page, 0, 0);
            const measurement = await measureTable(page);
            expect(
                measurement.shape.columnWidths.every(
                    (width) => width === "fill",
                ),
                `A new table's columns should both fill the space, but they are ` +
                    `${measurement.shape.columnWidths.join(", ")}.`,
            ).toBe(true);
            return measurement;
        });
        if (!before) throw new Error("The table was never measured.");
        const leftBefore = before.cells.find(
            (c) => c.row === 0 && c.column === 0,
        )!;
        const rightBefore = before.cells.find(
            (c) => c.row === 0 && c.column === 1,
        )!;

        await step("Drag the boundary between them to the left", async () => {
            // A quarter of the left column: far enough to be unmistakable, and nowhere near
            // either edge, where the drag would meet a minimum width.
            const distance = -Math.round(leftBefore.rect.width / 4);
            await dragBoundary(page, "column", 0, distance);
        });

        const after = await measureTable(page);
        const leftAfter = after.cells.find(
            (c) => c.row === 0 && c.column === 0,
        )!;
        const rightAfter = after.cells.find(
            (c) => c.row === 0 && c.column === 1,
        )!;

        await step(
            "Check one column gained what the other lost, and the table kept its width",
            async () => {
                expect(
                    leftAfter.rect.width,
                    "Dragging the boundary left should have narrowed the left column.",
                ).toBeLessThan(leftBefore.rect.width);
                expect(
                    rightAfter.rect.width,
                    "Dragging the boundary left should have widened the right column.",
                ).toBeGreaterThan(rightBefore.rect.width);
                // What the left column lost, the right column gained: the table is not resized by
                // a boundary drag, only divided differently.
                const lost = leftBefore.rect.width - leftAfter.rect.width;
                const gained = rightAfter.rect.width - rightBefore.rect.width;
                expect(
                    Math.abs(lost - gained),
                    `The left column lost ${Math.round(lost)}px but the right column gained ` +
                        `${Math.round(gained)}px; a boundary drag should move the boundary, not ` +
                        `resize the table.`,
                ).toBeLessThanOrEqual(2);
                expect(
                    Math.abs(right(after.rect) - right(before.rect)),
                    "The table itself should not have changed width.",
                ).toBeLessThanOrEqual(2);
                // A dragged column is no longer sharing the space equally, so the table records a
                // size for it rather than "fill".
                expect(
                    after.shape.columnWidths.some((width) => /px$/.test(width)),
                    `After a boundary drag the table should record a fixed column width, but it ` +
                        `records ${after.shape.columnWidths.join(", ")}.`,
                ).toBe(true);
                await expectCellsTile(page);
            },
        );
    });

    // A dragged boundary gives the left column a width in pixels while the right one still fills
    // what is left, so the table's width is no longer the sum of fixed columns. The canvas element
    // keeps its own width in the saved page, and the table should still fill it when the page is
    // loaded again.
    test("keeps its width when the page is left and come back to, after a column was resized [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const before = await measureTable(page);

        await step("Leave the page and come back to it", async () => {
            const cover = (await getPages(page)).find((p) => !p.isContentPage)!;
            await goToPage(page, cover.id);
            await goToPage(page, canvasPage.id);
            await waitForTableAttached(page);
        });

        await step("Check the table is the size it was", async () => {
            const after = await measureTable(page);
            expect(
                after.shape.columnWidths,
                "The table should have kept the column widths it had before the page was left.",
            ).toEqual(before.shape.columnWidths);
            expect(
                Math.abs(after.rect.width - before.rect.width),
                `The table was ${Math.round(before.rect.width)}px wide before the page was ` +
                    `left and is ${Math.round(after.rect.width)}px wide after coming back.`,
            ).toBeLessThanOrEqual(2);
            expect(
                Math.abs(after.rect.height - before.rect.height),
                `The table was ${Math.round(before.rect.height)}px tall before the page was ` +
                    `left and is ${Math.round(after.rect.height)}px tall after coming back.`,
            ).toBeLessThanOrEqual(2);
            await expectCellsTile(page);
        });
    });

    test("turns a text cell into a picture cell and takes a picture [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step(
            "Right-click a cell and check only the Cell menu opens",
            async () => {
                const menus = await rightClickCell(page, 1, 1);
                expect(
                    menus.cell,
                    "Right-clicking a cell should open the table's Cell menu.",
                ).toBe(true);
                // The canvas element around the table and Bloom's own text menu both listen for
                // this same right-click. Two menus at once, or the wrong one, is the failure
                // worth catching.
                expect(
                    {
                        canvasElement: menus.canvasElement,
                        bloomText: menus.bloomText,
                    },
                    "Right-clicking a cell should open the Cell menu and nothing else.",
                ).toEqual({ canvasElement: false, bloomText: false });
            },
        );

        await step("Turn the cell into a picture cell", async () => {
            await setCellContentType(page, 1, 1, "image");
            await expect(
                (await cell(page, 1, 1)).locator(".bloom-imageContainer img"),
                "A picture cell should hold a picture box.",
            ).toHaveCount(1);
        });

        await step(
            "Press the picture, and check its own toolbar offers Choose image",
            async () => {
                // Another cell first: the Cell menu that made the picture cell left it selected,
                // and a press on a cell that is already selected proves nothing.
                await clickCell(page, 0, 0);
                // The press has to reach the picture's own canvas, which makes the picture the
                // selected canvas element. The canvas the table sits on used to take it and select
                // the table, so the picture's controls could not be reached at all.
                await clickCellPicture(page, 1, 1);
                const commands = await getCanvasElementMenuItems(page);
                expect(
                    commands.find((c) => c.id === "EditTab.Image.ChooseImage"),
                    `The picture's menu should offer Choose image. It offers: ` +
                        commands.map((c) => c.id).join(", "),
                ).toEqual({ id: "EditTab.Image.ChooseImage", enabled: true });
                await closeCanvasElementMenu(page);
            },
        );

        await step("Choose a picture for the cell", async () => {
            const target = await cell(page, 1, 1);
            await chooseImageFile(page, IMAGE_FILE, target);
            const placement = await getImagePlacement(page, target);
            expect(
                placement.fileName,
                "The cell should show the picture that was chosen.",
            ).toBe("bird.png");
        });

        await step("Check the picture stays inside its cell", async () => {
            const measurement = await measureTable(page);
            const pictureCell = measurement.cells.find(
                (c) => c.row === 1 && c.column === 1,
            )!;
            expect(
                pictureCell.contentType,
                "The cell should record that it holds a picture.",
            ).toBe("image");
            await expectCellsTile(page);
            // The picture has to stay in its cell. Nothing here says how big it should be.
            await expectPictureInsideCell(page, 1, 1);
        });

        await step(
            "Press a text cell once, and check it takes typing",
            async () => {
                // One press, not clickCell's retries: after a picture went into a cell, a press on
                // another cell's text used to start dragging the table instead of putting the caret
                // there.
                await clickCellText(page, 0, 1, "en");
                await typeInCell(page, 0, 1, "en", "Pear");
                expect(
                    await getCellText(page, 0, 1, "en"),
                    "After the picture went in, a text cell should still take typing.",
                ).toBe("Pear");
            },
        );
    });

    // Everything a table's size depends on is saved (the canvas element's own width and height, the
    // column widths), so a rebuilt page should show the table as wide as it was. Selecting a canvas
    // element fits it to the proportions of a picture it holds (adjustContainerAspectRatio in
    // CanvasElementManager.ts), and a table must be exempt: its picture is in a cell, not the
    // element's own. So the table is selected after the rebuild, which is when that would happen.
    test("keeps its width when the page is rebuilt with a picture in a cell [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const before = await measureTable(page);
        expect(
            before.cells.find((c) => c.row === 1 && c.column === 1)
                ?.contentType,
            "Sanity check: the test before this one should have left a picture in a cell.",
        ).toBe("image");

        await step("Rebuild the page, then select the table", async () => {
            await reloadPageBeingEdited(page);
            await waitForTableAttached(page);
            await clickCell(page, 0, 0);
        });

        await step("Check the table is the size it was", async () => {
            const after = await measureTable(page);
            expect(
                Math.abs(after.rect.width - before.rect.width),
                `The table was ${Math.round(before.rect.width)}px wide before the page was ` +
                    `rebuilt and is ${Math.round(after.rect.width)}px wide after it was selected.`,
            ).toBeLessThanOrEqual(2);
            expect(
                Math.abs(after.rect.height - before.rect.height),
                `The table was ${Math.round(before.rect.height)}px tall before the page was ` +
                    `rebuilt and is ${Math.round(after.rect.height)}px tall after it was selected.`,
            ).toBeLessThanOrEqual(2);
            expect(
                after.shape.columnWidths,
                "Rebuilding the page should have kept the table's column widths.",
            ).toEqual(before.shape.columnWidths);
        });
    });

    test("duplicates the whole table as one canvas element [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        await step("Duplicate the table's canvas element", async () => {
            await clickCell(page, 0, 0);
            await duplicateCanvasElement(page);
            await expect
                .poll(async () => getTableCount(page), {
                    message:
                        "Duplicating the table element should have made a second table.",
                })
                .toBe(2);
            await waitForTableAttached(page, 1);
        });

        await step(
            "Move the copy so that both tables are wholly on the page",
            async () => {
                // Bloom places a copy below and to the right of the original, which for a table wide
                // enough to matter puts part of it past the right edge of the page, where it is
                // clipped. So the copy is moved under the original, and clamped to the canvas in case
                // there is not room for the gap.
                const canvasRect = await getCanvasRect(page);
                const original = (await measureTable(page, 0)).rect;
                const copy = (await measureTable(page, 1)).rect;
                const gap = 8;
                const x = Math.max(
                    canvasRect.x + gap,
                    Math.min(original.x, right(canvasRect) - copy.width - gap),
                );
                const y = Math.max(
                    canvasRect.y + gap,
                    Math.min(
                        bottom(original) + gap,
                        bottom(canvasRect) - copy.height - gap,
                    ),
                );
                await dragTableBy(page, 1, x - copy.x, y - copy.y);
            },
        );

        await step("Check neither table is clipped by the page", async () => {
            // A table hanging over the page boundary cannot be seen or clicked in the part that
            // is cut off, and every measurement of it afterwards is of what survived.
            await expectTableInsideCanvas(page, 0);
            await expectTableInsideCanvas(page, 1);
        });

        await step(
            "Check the copy has the original's shape and text",
            async () => {
                const copy = await getTableShape(page, 1);
                expect(
                    { rows: copy.rows, columns: copy.columns },
                    "The copy should have the same shape as the original.",
                ).toEqual({ rows: 2, columns: 2 });
                expect(
                    await getCellText(page, 0, 0, "en", 1),
                    "The copy should carry the original's text.",
                ).toBe("Apple");
                await expectCellsTile(page, 1);
            },
        );
    });

    // The copy has to be a working table, not just drawn as one. Duplicating a canvas element
    // clones the table's markup, and until the clone cleanup dropped it, the copy carried the
    // data-table-attached="1" Bloom writes on a table it has wired up, so attachSingleTable in
    // tableEditing.ts skipped it and none of its commands reached the table library.
    test("the duplicated table takes commands of its own [Test Case ID 826]", async ({
        page,
    }) => {
        await clickCell(page, 0, 0, 1);
        await openTableMenu(page, "row", 1, 1);
        await clickTableMenuCommand(page, "Add Row Below");
        const rowsOfEach = async () => ({
            original: (await getTableShape(page, 0)).rows,
            copy: (await getTableShape(page, 1)).rows,
        });
        // Both tables, because the row menu serves whichever table is current, and a command that
        // went to the wrong one is the failure worth seeing.
        await expect
            .poll(rowsOfEach, {
                message:
                    "The copy's own row menu should have added a row to the copy alone.",
            })
            .toEqual({ original: 2, copy: 3 });
        await openTableMenu(page, "row", 2, 1);
        await clickTableMenuCommand(page, "Delete Row");
        await expect
            .poll(rowsOfEach, {
                message:
                    "Deleting the copy's third row should have left both tables at two rows.",
            })
            .toEqual({ original: 2, copy: 2 });
    });

    test("saves both tables to the book, with no editing markup [Test Case ID 826]", async ({
        page,
        step,
    }) => {
        const saved = await step(
            "Leave the page, so that Bloom saves the book",
            async () => {
                const pages = await getContentPages(page);
                const other = pages.find((p) => p.id !== canvasPage.id);
                await goToPage(page, other ? other.id : canvasPage.id);
                const book = await waitForBookWithPageCount(
                    page,
                    bookFolder,
                    pages.length,
                );
                return book.pages.find((p) => p.id === canvasPage.id)!;
            },
        );
        if (!saved) throw new Error("The book was never read back.");

        await step("Check both tables were saved as they stood", async () => {
            expect(
                saved.tables.length,
                "The saved page should describe both tables.",
            ).toBe(2);
            for (const description of saved.tables) {
                expect(
                    { rows: description.rows, columns: description.columns },
                    "Each saved table should be two rows by two columns.",
                ).toEqual({ rows: 2, columns: 2 });
                expect(
                    /px/.test(description.columnWidths),
                    `The saved table should keep the dragged column width, but records ` +
                        `"${description.columnWidths}".`,
                ).toBe(true);
            }
            expect(
                saved.tables.flatMap((t) => t.imageSources),
                "One cell in each table should hold the picture.",
            ).toEqual(["bird.png", "bird.png"]);
            expect(
                saved.tables.flatMap((t) => t.cellContentTypes).sort(),
                "Each table should have three text cells and one picture cell.",
            ).toEqual([
                "image",
                "image",
                "text",
                "text",
                "text",
                "text",
                "text",
                "text",
            ]);
        });

        await step("Check no editing markup reached the book", async () => {
            // The editing chrome must never be written into the book: it would confuse a later
            // load and reach the reader.
            expect(
                saved.editingArtifacts,
                "The saved page should carry no editing-only table markup.",
            ).toEqual([]);
        });

        await step(
            "Come back to the page and check the table still takes commands",
            async () => {
                await goToPage(page, canvasPage.id);
                await waitForTableAttached(page);
                await clickCell(page, 0, 0);
                // Through the row menu, because Bloom's toolbar for the selected canvas element
                // covers the bottom "+" button (see the fixme earlier in this file).
                await openTableMenu(page, "row", 1);
                await clickTableMenuCommand(page, "Add Row Below");
                await expect
                    .poll(async () => (await getTableShape(page)).rows, {
                        message:
                            "A table should be editable again after leaving the page and coming " +
                            "back.",
                    })
                    .toBe(3);
                await undo(page);
                await expect
                    .poll(async () => (await getTableShape(page)).rows)
                    .toBe(2);
            },
        );
    });

    test("renders the tables as grids in a BloomPUB preview", async ({
        page,
        step,
    }) => {
        const player = await step("Open the BloomPUB preview", async () => {
            await openPublishDestination(page, "BloomPUB");
            return showBloomPubPreview(page);
        });
        if (!player) throw new Error("The BloomPUB preview never opened.");

        await step("Check both tables draw as grids", async () => {
            // The canvas page's own two tables.
            await expectTablesRenderAsGrids(player, 2, canvasPage.id);
        });

        await step("Go back to the Collection tab", async () => {
            // Leave Bloom where the next file expects to find it.
            await switchTab(page, "collection");
        });
    });

    // Each table has one picture cell, and publishing turns the img such a cell holds into a
    // background image in the cell's style attribute. A duplicated table's picture has to survive
    // that as the original's does, which depends on the page reaching C# with no drawing surface
    // left in the cell: the html-to-xml conversion loses whatever follows a canvas element, and
    // what follows it in a picture cell is the picture. See removeOrphanedDrawingSurfaces in
    // CanvasElementManager.ts.
    test("shows both tables' pictures in a BloomPUB preview", async ({
        page,
    }) => {
        await openPublishDestination(page, "BloomPUB");
        const player = await showBloomPubPreview(page);
        expect(
            await countCellPictures(player),
            "Both picture cells should show their picture in the reader's copy.",
        ).toEqual({ pictureCells: 2, showingAPicture: 2 });
        await switchTab(page, "collection");
    });

    // The canvas Bloom draws speech bubbles on, classed comical-generated, exists only for the
    // editor, so no cell in the reader's copy may hold one. Comical removes the surfaces of the
    // bloom-canvases it is editing at that moment, and that list is replaced rather than added to,
    // so a cell's surface can outlive it; Bloom takes any leftover out before the page is saved.
    test("leaves no drawing surface in a BloomPUB preview", async ({
        page,
    }) => {
        await openPublishDestination(page, "BloomPUB");
        const player = await showBloomPubPreview(page);
        expect(
            await countDrawingSurfacesInCells(player),
            "The reader's copy should carry none of Bloom's drawing surfaces.",
        ).toBe(0);
        await switchTab(page, "collection");
    });
});
