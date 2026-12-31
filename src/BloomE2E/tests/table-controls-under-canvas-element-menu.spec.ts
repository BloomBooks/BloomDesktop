// When the "..." menu of an element in a table's cell is open, nothing of the table's own controls
// may show on top of the menu (BL-17579). The table library puts its buttons and highlight lines on
// the page's body with the largest z-index there is, and MUI puts the canvas element's menu on the
// same body with a far smaller one, so on master the table's "Table menu" button and its
// "Add row at the bottom edge" button are drawn across the menu's lower commands.
//
// Whether the menu reaches those buttons depends on where it opens: from the middle column it can
// open just beside them. So the picture is in the left column, whose menu opens rightwards across
// the middle of the table's bottom edge, and the test checks that the open menu covers where the
// table's buttons were drawn before it opened, or it would pass without testing anything. Once the
// menu closes, the table's buttons have to show again.
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import { expect, test } from "../fixtures/bloomTest";
import {
    canvasElementMenuPanels,
    closeCanvasElementMenu,
    getRect,
    openCanvasElementMenu,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { describeRect, rectsOverlap } from "../helpers/geometry";
import {
    clickAddButton,
    clickCell,
    clickCellPicture,
    getTableControlsOnTopOf,
    makeBookWithTableOnCanvasPage,
    measureChrome,
    setCellContentType,
    showTableButtons,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "table-controls-under-canvas-menu",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

// The open canvas-element menu. Several menus are kept mounted while shut; a shut one has the
// class MuiModal-hidden on its root, and still has a size. The open menu fades in, so
// getTableControlsOnTopOf finds it only once it is opaque.
const kOpenMenu = ".MuiMenu-root:not(.MuiModal-hidden) .MuiPaper-root";

test("no control of a table shows on top of the menu of a picture in one of its cells", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    await step("Make a table of two rows and three columns", async () => {
        await makeBookWithTableOnCanvasPage(page, ["en"]);
        const shape = await clickAddButton(page, "column");
        expect(
            { rows: shape.rows, columns: shape.columns },
            "The table should have two rows and three columns, so that the table's own buttons " +
                "at the middle of its bottom edge are right of the left column.",
        ).toEqual({ rows: 2, columns: 3 });
    });

    let buttonsBeforeMenu: Awaited<ReturnType<typeof measureChrome>> = [];
    await step(
        "Put a picture in the left cell of the top row, and open its menu",
        async () => {
            await setCellContentType(page, 0, 0, "image");
            // Another cell first, so that the press on the picture is what selects it.
            await clickCell(page, 1, 1);
            await clickCellPicture(page, 0, 0);
            buttonsBeforeMenu = await measureChrome(page);
            await openCanvasElementMenu(page);
        },
    );

    await step(
        "Check that nothing of the table shows on top of the menu",
        async () => {
            // The menu fades in; it is measured once it is fully drawn.
            let onTop: string[] | null = null;
            await expect
                .poll(
                    async () => {
                        onTop = await getTableControlsOnTopOf(page, kOpenMenu);
                        return onTop;
                    },
                    {
                        message: "The picture's menu did not finish opening.",
                        timeout: slowed(5000),
                    },
                )
                .not.toBeNull();
            const menu = await getRect(
                canvasElementMenuPanels(page).first(),
                "the picture's open menu",
            );
            const buttons = buttonsBeforeMenu
                .map(
                    (button) =>
                        `${button.name} at ${describeRect(button.rect)}`,
                )
                .join("; ");
            expect(
                buttonsBeforeMenu.some((button) =>
                    rectsOverlap(button.rect, menu),
                ),
                `The open menu (${describeRect(menu)}) should cover where one of the table's ` +
                    `buttons was drawn before it opened (${buttons}); otherwise nothing of the ` +
                    "table could show on top of it, and the check below would test nothing.",
            ).toBe(true);
            expect(
                onTop,
                "The table's controls (data-table-overlay) that are drawn on top of the " +
                    "picture's open menu",
            ).toEqual([]);
        },
    );

    await step(
        "Close the menu, and check that the table's buttons show again",
        async () => {
            await closeCanvasElementMenu(page);
            // Closing the menu moves the pointer away, and the table shows its buttons only
            // near it.
            await showTableButtons(page);
        },
    );
});
