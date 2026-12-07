// The Format dialog stays wholly on the screen when a click on one of its tabs makes it taller.
// Bloom fits the dialog into the screen when it opens, on the Style Name tab; the Characters tab is
// taller, so a dialog that opened just above the bottom edge must move up when that tab shows
// (BL-17379).
//
// The page frame's viewport is the screen here, as in format-gear-positioning.spec.ts.
//
// The tests are serial: each starts from the state the one before it left behind.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    clickOutsideFormatDialog,
    getFormatDialogPlacement,
    openFormatDialog,
    scrollFormatGearIntoView,
    scrollFormatGearPartlyIntoView,
    showFormatDialogTab,
    zoomUntilFormatGearIsOutOfView,
    type FormatDialogTab,
} from "../helpers/formatDialog";
import { getZoom, setZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "format-dialog-tab-change-stays-on-screen",
        languages: ["en"],
    },
});

test.describe.configure({ mode: "serial" });

/** The one text box on the page this file builds: the box under the picture. */
const TEXT_BOX = ".bloom-translationGroup";
const LANGUAGE = "en";

/** The tabs a plain text box's Format dialog offers, in the order the tests click them. */
const TABS: FormatDialogTab[] = ["characters", "paragraph", "styleName"];

/** The zoom Bloom started with, put back at the end so the setting does not leak out of the run. */
let startingZoom: number;

/** Click each tab in turn, and assert that the dialog is wholly on the screen after each. */
async function expectEveryTabOnScreen(
    page: Parameters<typeof getFormatDialogPlacement>[0],
) {
    const opened = await getFormatDialogPlacement(page);
    expect(opened.dialog, "The Format dialog is not open.").toBeDefined();
    // Sanity check: the dialog opened wholly on the screen, so a failure below is the tab's doing.
    expect(
        opened.dialog!.bottom,
        "The dialog already ran off the bottom edge when it opened.",
    ).toBeLessThanOrEqual(opened.viewport.height);
    for (const tab of TABS) {
        await showFormatDialogTab(page, tab);
        const { dialog, viewport } = await getFormatDialogPlacement(page);
        expect(
            dialog!.bottom,
            `On the "${tab}" tab, the dialog runs ${Math.round(dialog!.bottom - viewport.height)}px off the bottom edge.`,
        ).toBeLessThanOrEqual(viewport.height);
        expect(
            dialog!.top,
            `On the "${tab}" tab, the dialog runs off the top edge.`,
        ).toBeGreaterThanOrEqual(0);
    }
}

test.describe("Format dialog tab change", () => {
    test.afterAll(async ({ bloomApp }) => {
        if (startingZoom !== undefined)
            await setZoom(bloomApp.page, startingZoom);
    });

    test("builds a book with a text box at the bottom of a page", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        const [textPage] = await getContentPages(page);
        await goToPage(page, textPage.id);
        startingZoom = (await getZoom(page)).zoom;

        await clickInGroup(page, TEXT_BOX, LANGUAGE);
        await scrollFormatGearIntoView(page);
        // Sanity check: the gear is in the lower half of the view.
        const { gear, viewport } = await getFormatDialogPlacement(page);
        expect(gear!.top).toBeGreaterThan(viewport.height / 2);
    });

    test("with the gear near the bottom, every tab of the dialog stays on the screen", async ({
        page,
    }) => {
        await openFormatDialog(page);
        await expectEveryTabOnScreen(page);
        await clickOutsideFormatDialog(page);
    });

    test("with the gear half off the bottom, every tab of the dialog stays on the screen", async ({
        page,
    }) => {
        await zoomUntilFormatGearIsOutOfView(page);
        await scrollFormatGearPartlyIntoView(page);
        await openFormatDialog(page);
        await expectEveryTabOnScreen(page);
    });
});
