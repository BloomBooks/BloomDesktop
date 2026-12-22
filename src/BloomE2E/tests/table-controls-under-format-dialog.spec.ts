// When the Format dialog is open over a table, nothing of the table's own controls may show on top
// of the dialog (BL-17576). The table library puts its buttons, menus and highlight lines on the
// page's body with the largest z-index there is, and Bloom's Format dialog is on the same body
// with a z-index of 60000, so on master the table's buttons and lines are drawn across the dialog.
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { closeFormatDialog, openFormatDialog } from "../helpers/formatDialog";
import { addTableInChangeLayout } from "../helpers/origami";
import {
    clickCellText,
    expectTableButtonsShowing,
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

/** One of the table's controls that shows on top of the Format dialog. */
interface IControlOverDialog {
    /** The control's data-table-overlay attribute, which names the kind of control. */
    kind: string;
    /** The control's tag and classes, to tell two of one kind apart. */
    element: string;
}

/**
 * Whether the Format dialog covers part of the table, and the table library's controls that a
 * person sees on top of the open dialog. A control counts when it is drawn (not hidden, with some
 * opacity), it overlaps the dialog, and at the middle of that overlap it, not the dialog, is the
 * topmost thing drawn. Many of the controls let the mouse through (pointer-events: none), which
 * would hide them from elementFromPoint, so for the measurement every control takes the mouse.
 */
async function getTableControlsOverFormatDialog(
    page: Page,
): Promise<{ dialogCoversTable: boolean; onTop: IControlOverDialog[] }> {
    return editablePageFrame(page).evaluate(() => {
        const dialog = document.getElementById("format-toolbar");
        if (!dialog) throw new Error("The Format dialog is not on the page.");
        const table = document.querySelector(".bloom-table");
        if (!table) throw new Error("The table is not on the page.");
        const d = dialog.getBoundingClientRect();
        const overlapWithDialog = (r: DOMRect) => {
            const left = Math.max(r.left, d.left);
            const right = Math.min(r.right, d.right);
            const top = Math.max(r.top, d.top);
            const bottom = Math.min(r.bottom, d.bottom);
            return right - left < 1 || bottom - top < 1
                ? undefined
                : { x: (left + right) / 2, y: (top + bottom) / 2 };
        };
        const dialogCoversTable = !!overlapWithDialog(
            table.getBoundingClientRect(),
        );
        const probe = document.createElement("style");
        probe.textContent =
            "[data-table-overlay], [data-table-overlay] * { pointer-events: auto !important; }";
        document.head.appendChild(probe);
        try {
            const onTop: IControlOverDialog[] = [];
            const reported: Element[] = [];
            const candidates = Array.from(
                document.querySelectorAll("body > [data-table-overlay]"),
            ).flatMap((e) => [e, ...Array.from(e.querySelectorAll("*"))]);
            for (const element of candidates) {
                const middle = overlapWithDialog(
                    element.getBoundingClientRect(),
                );
                if (
                    !middle ||
                    !element.checkVisibility({
                        opacityProperty: true,
                        visibilityProperty: true,
                    })
                )
                    continue;
                const hit = document.elementFromPoint(middle.x, middle.y);
                if (!element.contains(hit)) continue;
                // A control is listed once, by its outermost element on top of the dialog, and
                // not again for each icon or path inside it.
                if (reported.some((r) => r.contains(element))) continue;
                reported.push(element);
                onTop.push({
                    kind:
                        element
                            .closest("[data-table-overlay]")
                            ?.getAttribute("data-table-overlay") ?? "",
                    element: `${element.tagName.toLowerCase()}.${Array.from(element.classList).join(".")}`,
                });
            }
            return { dialogCoversTable, onTop };
        } finally {
            probe.remove();
        }
    });
}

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
    await editablePageFrame(page)
        .locator("#format-toolbar")
        .hover({ force: true });

    // A poll for "nothing on top" could pass before the table's controls arrive, so the test waits
    // for them to settle and then measures once.
    await waitForTableControlsToSettle(page);
    const { dialogCoversTable, onTop } =
        await getTableControlsOverFormatDialog(page);
    expect(
        dialogCoversTable,
        "The Format dialog covers part of the table, so the table's controls could show over it",
    ).toBe(true);
    expect(
        onTop,
        "The table's controls (data-table-overlay) that are drawn on top of the Format dialog",
    ).toEqual([]);

    // The controls are hidden only while the dialog is open: once it closes, the table shows its
    // buttons again when the mouse comes onto it.
    await closeFormatDialog(page);
    await movePointerOntoTable(page);
    await expectTableButtonsShowing(page);
});
