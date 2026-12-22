// When the Format dialog is open over a table, nothing of the table's own controls may show on top
// of the dialog (BL-17576). The table library puts its buttons, menus and highlight lines on the
// page's body with the largest z-index there is, and Bloom's Format dialog is on the same body
// with a z-index of 60000, so on master the table's buttons and lines are drawn across the dialog.
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { getRect } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { closeFormatDialog, openFormatDialog } from "../helpers/formatDialog";
import { rectsOverlap } from "../helpers/geometry";
import { addTableInChangeLayout } from "../helpers/origami";
import {
    clickCellText,
    expectTableButtonsShowing,
    getTableControlsOnTopOf,
    movePointerOntoTable,
    waitForTableControlsToSettle,
} from "../helpers/tables";

test.use({
    collectionSpec: {
        name: "table-controls-under-format-dialog",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test("no control of a table shows on top of the Format dialog opened from one of its cells", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await addTableInChangeLayout(page, "top");

    await clickCellText(page, 0, 0, "en");
    await openFormatDialog(page);
    // A person reads the dialog with the mouse over it, which is also over the table: the table
    // library shows its buttons more strongly the nearer the mouse comes. The table's controls may
    // cover the dialog's middle, so the hover is forced.
    const frame = editablePageFrame(page);
    await frame.locator("#format-toolbar").hover({ force: true });

    // A poll for "nothing on top" could pass before the table's controls arrive, so the test waits
    // for them to settle and then measures once.
    await waitForTableControlsToSettle(page);
    const [dialogRect, tableRect] = await Promise.all([
        getRect(frame.locator("#format-toolbar"), "the Format dialog"),
        getRect(frame.locator(".bloom-table").first(), "the table"),
    ]);
    const dialogCoversTable = rectsOverlap(dialogRect, tableRect);
    const onTop = await getTableControlsOnTopOf(page, "#format-toolbar");
    expect(
        dialogCoversTable,
        "The Format dialog covers part of the table, so the table's controls could show over it",
    ).toBe(true);
    expect(
        onTop,
        "The table's controls (data-table-overlay) that are drawn on top of the Format dialog",
    ).toEqual([]);

    // Once the dialog closes, the table shows its buttons again when the mouse comes onto it.
    await closeFormatDialog(page);
    await movePointerOntoTable(page);
    await expectTableButtonsShowing(page);
});
