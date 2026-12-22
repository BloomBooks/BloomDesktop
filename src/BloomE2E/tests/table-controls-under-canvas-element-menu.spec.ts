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

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame } from "../helpers/bookMaking";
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

/**
 * The table library's controls that a person sees on top of the open "..." menu. A control counts
 * when it is drawn (not hidden, with a size and some opacity), it overlaps the menu, and at the
 * middle of that overlap it, not the menu, is the topmost thing drawn. Many of the controls let the
 * mouse through (pointer-events: none), which would hide them from elementFromPoint, so for the
 * measurement every control takes the mouse.
 */
async function getTableControlsOverMenu(page: Page): Promise<string[] | null> {
    return editablePageFrame(page).evaluate(() => {
        // Several menus are kept mounted while shut; a shut one has the class MuiModal-hidden on
        // its root, and still has a size. The open menu fades in, so it counts once it is opaque;
        // until then this returns null, and the caller asks again.
        const menu = Array.from(
            document.querySelectorAll<HTMLElement>(
                ".MuiMenu-root:not(.MuiModal-hidden) .MuiPaper-root",
            ),
        ).find(
            (paper) =>
                paper.getBoundingClientRect().height > 0 &&
                Number(getComputedStyle(paper).opacity) > 0.99,
        );
        if (!menu) return null;
        const m = menu.getBoundingClientRect();
        const probe = document.createElement("style");
        probe.textContent =
            "[data-table-overlay], [data-table-overlay] * { pointer-events: auto !important; }";
        document.head.appendChild(probe);
        try {
            const onTop: string[] = [];
            const reported: Element[] = [];
            const candidates = Array.from(
                document.querySelectorAll("body > [data-table-overlay]"),
            ).flatMap((e) => [e, ...Array.from(e.querySelectorAll("*"))]);
            for (const element of candidates) {
                if (element.tagName === "STYLE") continue;
                const r = element.getBoundingClientRect();
                const left = Math.max(r.left, m.left);
                const right = Math.min(r.right, m.right);
                const top = Math.max(r.top, m.top);
                const bottom = Math.min(r.bottom, m.bottom);
                if (right - left < 1 || bottom - top < 1) continue;
                if (
                    !element.checkVisibility({
                        visibilityProperty: true,
                        opacityProperty: true,
                    })
                )
                    continue;
                const hit = document.elementFromPoint(
                    (left + right) / 2,
                    (top + bottom) / 2,
                );
                if (!hit || menu.contains(hit) || !element.contains(hit))
                    continue;
                // A control is listed once, by its outermost element on top of the menu, and not
                // again for each icon or path inside it.
                if (reported.some((outer) => outer.contains(element))) continue;
                reported.push(element);
                const kind =
                    element
                        .closest("[data-table-overlay]")
                        ?.getAttribute("data-table-overlay") ?? "";
                const label =
                    element.getAttribute("aria-label") ??
                    element.getAttribute("title") ??
                    `${element.tagName.toLowerCase()}.${Array.from(element.classList).join(".")}`;
                onTop.push(`${kind}: ${label}`);
            }
            return onTop;
        } finally {
            probe.remove();
        }
    });
}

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
                        onTop = await getTableControlsOverMenu(page);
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
