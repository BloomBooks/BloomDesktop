// The Format dialog keeps its tab headers on one row when it opens against the right edge of the
// page area (BL-16255).
//
// The dialog opens beside the gear, and when it would run past the page area's right edge, Bloom
// moves it left until its right edge meets the page area's. A speech bubble near the right of a
// Canvas page, in a window narrow enough that the page area scrolls, puts it there. The test then
// checks that the last tab header, "Canvas Text", is on the same row as the others.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { openFormatDialogFromCanvasElementToolbar } from "../helpers/formatDialog";
import { resizeWindow, restoreWindowSize } from "../helpers/windowSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "format-dialog-tab-row",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Where each tab header of the open Format dialog is, and where the dialog and page area end. */
interface ITabRow {
    tabs: { text: string; top: number; bottom: number }[];
    dialogRight: number;
    pageAreaWidth: number;
}

test("the Format dialog's tab headers stay on one row against the page area's right edge [BL-16255]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Canvas");
    const pages = await getContentPages(page);
    expect(pages).toHaveLength(1);
    await goToPage(page, pages[0].id);
    const bubble = await dragPaletteItemOntoCanvas(page, "speech", {
        xFraction: 0.85,
        yFraction: 0.3,
    });
    await selectCanvasElement(page, bubble);
    await typeInCanvasElement(page, "Hello there.");

    try {
        await resizeWindow(page, { width: 900, height: 500 });
        await selectCanvasElement(page, bubble);
        await openFormatDialogFromCanvasElementToolbar(page);

        const row: ITabRow = await editablePageFrame(page).evaluate(() => {
            const dialog = document.querySelector("#format-toolbar")!;
            const tabs = Array.from(
                dialog.querySelectorAll<HTMLElement>(".tab-row .tab"),
            )
                .filter((tab) => tab.offsetParent !== null)
                .map((tab) => {
                    const r = tab.getBoundingClientRect();
                    return {
                        text: tab.textContent?.trim() ?? "",
                        top: r.top,
                        bottom: r.bottom,
                    };
                });
            return {
                tabs,
                dialogRight: dialog.getBoundingClientRect().right,
                pageAreaWidth: document.documentElement.clientWidth,
            };
        });

        // Sanity check: the dialog was pushed against the page area's right edge, which is the
        // placement that the card is about.
        expect(
            Math.abs(row.dialogRight - row.pageAreaWidth),
            `The Format dialog ends at ${row.dialogRight}, not at the page area's right edge (${row.pageAreaWidth}), so the test did not reach the placement it checks.`,
        ).toBeLessThan(2);
        expect(
            row.tabs.map((t) => t.text),
            "the Format dialog's tab headers for a speech bubble",
        ).toContain("Canvas Text");

        // The selected tab header sits a little higher than the others, so "one row" is every
        // header overlapping the first one vertically.
        const first = row.tabs[0];
        const offRow = row.tabs.filter(
            (t) => t.top >= first.bottom || t.bottom <= first.top,
        );
        expect(
            offRow.map((t) => t.text),
            `Tab headers that wrapped below the first row: ${JSON.stringify(row.tabs)}`,
        ).toEqual([]);
    } finally {
        await restoreWindowSize(page);
    }
});
