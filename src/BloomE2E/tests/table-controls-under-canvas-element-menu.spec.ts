// When the "..." menu of an element in a table's cell is open, nothing of the table's own controls
// may show on top of the menu (BL-17579). The table library puts its buttons and highlight lines on
// the page's body with the largest z-index there is, and MUI puts the canvas element's menu on the
// same body with a far smaller one, so on master the table's "Table menu" button and its
// "Add row at the bottom edge" button are drawn across the menu's lower commands.
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame } from "../helpers/bookMaking";
import { openCanvasElementMenu } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickAddButton,
    clickCell,
    clickCellPicture,
    makeBookWithTableOnCanvasPage,
    setCellContentType,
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

/** What the table's controls do to the open "..." menu. */
interface IControlsOverMenu {
    /** How many drawn table controls overlap the menu at all. */
    overlapping: number;
    /** The table's controls that are the topmost thing drawn where they overlap the menu. */
    onTop: string[];
}

/**
 * The table library's controls that a person sees on top of the open "..." menu. A control counts
 * when it is drawn (not hidden, with a size and some opacity), it overlaps the menu, and at the
 * middle of that overlap it, not the menu, is the topmost thing drawn. Many of the controls let the
 * mouse through (pointer-events: none), which would hide them from elementFromPoint, so for the
 * measurement every control takes the mouse.
 */
async function getTableControlsOverMenu(
    page: Page,
): Promise<IControlsOverMenu> {
    return editablePageFrame(page).evaluate(() => {
        // Several menus are kept mounted while shut; a shut one has the class MuiModal-hidden on
        // its root, and still has a size. The open menu fades in, so it counts once it is opaque;
        // until then this reports it as not yet open, since expect.poll gives up on a throw.
        const menu = Array.from(
            document.querySelectorAll<HTMLElement>(
                ".MuiMenu-root:not(.MuiModal-hidden) .MuiPaper-root",
            ),
        ).find(
            (paper) =>
                paper.getBoundingClientRect().height > 0 &&
                Number(getComputedStyle(paper).opacity) > 0.99,
        );
        // Not open yet: the poll asks again.
        if (!menu)
            return {
                overlapping: 0,
                onTop: ["the menu has not finished opening"],
            };
        const m = menu.getBoundingClientRect();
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
            const onTop: string[] = [];
            const reported: Element[] = [];
            const candidates = Array.from(
                document.querySelectorAll("body > [data-table-overlay]"),
            ).flatMap((e) => [e, ...Array.from(e.querySelectorAll("*"))]);
            for (const element of candidates) {
                if (element.tagName === "STYLE" || !isDrawn(element)) continue;
                const r = element.getBoundingClientRect();
                const left = Math.max(r.left, m.left);
                const right = Math.min(r.right, m.right);
                const top = Math.max(r.top, m.top);
                const bottom = Math.min(r.bottom, m.bottom);
                if (right - left < 1 || bottom - top < 1) continue;
                overlapping++;
                const hit = document.elementFromPoint(
                    (left + right) / 2,
                    (top + bottom) / 2,
                );
                if (!hit || menu.contains(hit) || !element.contains(hit))
                    continue;
                // A control is listed once, by its outermost element on top of the menu, and not
                // again for each icon or path inside it.
                if (reported.some((r) => r.contains(element))) continue;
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
            return { overlapping, onTop };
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
            "The table should have two rows and three columns, so that the middle column sits " +
                "over the table's own buttons at the middle of its bottom edge.",
        ).toEqual({ rows: 2, columns: 3 });
    });

    await step(
        "Put a picture in the middle cell of the top row, and open its menu",
        async () => {
            await setCellContentType(page, 0, 1, "image");
            // Another cell first, so that the press on the picture is what selects it.
            await clickCell(page, 1, 0);
            await clickCellPicture(page, 0, 1);
            await openCanvasElementMenu(page);
        },
    );

    await step(
        "Check that nothing of the table shows on top of the menu",
        async () => {
            let last: IControlsOverMenu = { overlapping: 0, onTop: [] };
            // The poll waits for the menu to finish opening. Its own failure message would not
            // say what lay on top, so the last measurement is checked again below, where a failure
            // lists the controls.
            await expect
                .poll(
                    async () => {
                        last = await getTableControlsOverMenu(page);
                        return last.onTop;
                    },
                    { timeout: slowed(5000) },
                )
                .toEqual([])
                .catch(() => undefined);
            test.info().annotations.push({
                type: "table controls overlapping the menu",
                description: String(last.overlapping),
            });
            expect(
                last.onTop,
                "The table's controls (data-table-overlay) that are drawn on top of the " +
                    "picture's open menu",
            ).toEqual([]);
        },
    );
});
