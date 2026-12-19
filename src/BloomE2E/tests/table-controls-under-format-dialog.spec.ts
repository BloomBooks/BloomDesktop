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
import {
    getFormatDialogPlacement,
    openFormatDialog,
} from "../helpers/formatDialog";
import { addTableInChangeLayout } from "../helpers/origami";
import { clickCellText } from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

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
 * The table library's controls that a person sees on top of the open Format dialog. A control
 * counts when it is drawn (not hidden, with a size and some opacity), it overlaps the dialog, and
 * at the middle of that overlap it, not the dialog, is the topmost thing drawn. Many of the
 * controls let the mouse through (pointer-events: none), which would hide them from
 * elementFromPoint, so for the measurement every control takes the mouse.
 */
async function getTableControlsOverFormatDialog(
    page: Page,
): Promise<{ overlapping: number; onTop: IControlOverDialog[] }> {
    return editablePageFrame(page).evaluate(() => {
        const dialog = document.getElementById("format-toolbar");
        if (!dialog) throw new Error("The Format dialog is not on the page.");
        const d = dialog.getBoundingClientRect();
        const probe = document.createElement("style");
        probe.textContent =
            "[data-table-overlay], [data-table-overlay] * { pointer-events: auto !important; }";
        document.head.appendChild(probe);
        try {
            const isDrawn = (element: Element): boolean => {
                for (
                    let e: Element | null = element;
                    e && e !== document.body;
                    e = e.parentElement
                ) {
                    const style = getComputedStyle(e);
                    if (
                        style.display === "none" ||
                        style.visibility === "hidden" ||
                        Number(style.opacity) === 0
                    )
                        return false;
                }
                return true;
            };
            let overlapping = 0;
            const onTop: { kind: string; element: string }[] = [];
            const reported: Element[] = [];
            const candidates = Array.from(
                document.querySelectorAll("body > [data-table-overlay]"),
            ).flatMap((e) => [e, ...Array.from(e.querySelectorAll("*"))]);
            for (const element of candidates) {
                if (element.tagName === "STYLE" || !isDrawn(element)) continue;
                const r = element.getBoundingClientRect();
                const left = Math.max(r.left, d.left);
                const right = Math.min(r.right, d.right);
                const top = Math.max(r.top, d.top);
                const bottom = Math.min(r.bottom, d.bottom);
                if (right - left < 1 || bottom - top < 1) continue;
                overlapping++;
                const hit = document.elementFromPoint(
                    (left + right) / 2,
                    (top + bottom) / 2,
                );
                if (!hit || dialog.contains(hit) || !element.contains(hit))
                    continue;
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
            return { overlapping, onTop };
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
    const { dialog } = await getFormatDialogPlacement(page);
    if (!dialog) throw new Error("The Format dialog did not open.");
    // A person reads the dialog with the mouse over it, which is also over the table: the table
    // library shows its buttons more strongly the nearer the mouse comes.
    const frameBox = await (
        await editablePageFrame(page).frameElement()
    ).boundingBox();
    if (!frameBox) throw new Error("The page frame has no box on the screen.");
    await page.mouse.move(
        frameBox.x + dialog.left + dialog.width / 2,
        frameBox.y + dialog.top + dialog.height / 2,
    );

    // The table library places and fades its controls on animation frames after the mouse moves.
    // A poll for "nothing on top" could pass before they arrive, so the test waits and measures once.
    await page.waitForTimeout(slowed(1000));
    const { overlapping, onTop } = await getTableControlsOverFormatDialog(page);
    test.info().annotations.push({
        type: "table controls overlapping the Format dialog",
        description: String(overlapping),
    });
    expect(
        onTop,
        "The table's controls (data-table-overlay) that are drawn on top of the Format dialog",
    ).toEqual([]);
});
