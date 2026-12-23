// BL-17629: a copy made with Duplicate lands beside the element it copies, inside the same canvas.
// Bloom works out where the copy goes in the page window's coordinates, and then places it as if
// that point were measured from the canvas's own top left corner. So on master the copy lands too
// far right and too low by however far the canvas sits from the window's top left corner. On a
// Canvas page that is a little, and the copy is pushed toward the right edge. On a picture in a
// table cell, the canvas sits far from the window's corner, and the copy ends up at the bottom
// right corner of the picture, nearly all of it outside the cell.

import { type Locator, type Page } from "@playwright/test";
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
    duplicateCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickCell,
    makeBookWithTableOnCanvasPage,
    setCellContentType,
} from "../helpers/tables";
import { realClick } from "../helpers/realClick";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-duplicate-stays-in-its-canvas",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

/** The gap that Bloom leaves between an element and its copy (proposedOffset in CanvasElementDuplication.ts). */
const kGap = 15;

/** How far a copy may be from where it should be: Bloom snaps it to its 10-pixel grid. */
const kSnapSlack = 12;

interface IPlace {
    /** The element's box, measured from the top left corner of the canvas that holds it. */
    left: number;
    top: number;
    width: number;
    height: number;
    /** The size of that canvas. */
    canvasWidth: number;
    canvasHeight: number;
}

/** Mark every canvas element now on the page, so that newCanvasElement can tell a later one apart. */
async function markCanvasElements(page: Page): Promise<void> {
    await editablePageFrame(page).evaluate(() => {
        for (const e of Array.from(
            document.querySelectorAll(".bloom-canvas-element"),
        ))
            e.setAttribute("data-e2e-before", "1");
    });
}

/** The one canvas element that was not on the page when markCanvasElements last ran. */
function newCanvasElement(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".bloom-canvas-element:not([data-e2e-before])",
    );
}

/** Where an element sits in the canvas that holds it, in the page's own pixels. */
async function placeInItsCanvas(element: Locator): Promise<IPlace> {
    return element.evaluate((e) => {
        const canvas = e.parentElement!.closest(".bloom-canvas") as HTMLElement;
        const c = canvas.getBoundingClientRect();
        const r = e.getBoundingClientRect();
        // The page may be zoomed; offsetWidth is in the page's own pixels.
        const scale = c.width / canvas.offsetWidth;
        return {
            left: (r.left - c.left) / scale,
            top: (r.top - c.top) / scale,
            width: r.width / scale,
            height: r.height / scale,
            canvasWidth: canvas.offsetWidth,
            canvasHeight: canvas.offsetHeight,
        };
    });
}

/** Duplicate `source` through its "..." menu, and return the copy. */
async function duplicate(page: Page, source: Locator): Promise<Locator> {
    // A caption on a picture in a table cell takes a second press: the first selects the table.
    for (
        let press = 0;
        press < 3 &&
        (await source.getAttribute("data-bloom-active")) !== "true";
        press++
    ) {
        await realClick(source);
        await expect
            .poll(() => source.getAttribute("data-bloom-active"), {
                timeout: slowed(3000),
            })
            .toBe("true")
            .catch(() => undefined);
    }
    await expect(
        source,
        "Pressing the element three times did not select it.",
    ).toHaveAttribute("data-bloom-active", "true");
    await markCanvasElements(page);
    await duplicateCanvasElement(page);
    const copy = newCanvasElement(page);
    await expect(copy, "Duplicate should add exactly one element.").toHaveCount(
        1,
    );
    return copy;
}

function describe(p: IPlace): string {
    const r = (n: number) => Math.round(n);
    return (
        `left ${r(p.left)}, top ${r(p.top)}, ${r(p.width)} x ${r(p.height)}, ` +
        `in a canvas of ${r(p.canvasWidth)} x ${r(p.canvasHeight)}`
    );
}

test("a copy of an element on a Canvas page lands just right of it and a little lower", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
    let source!: Locator;

    await step(
        "Make a Canvas page with a speech bubble near its top left",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const before = (await getContentPages(page)).map((p) => p.id);
            await addPage(page, "Canvas");
            const added = (await getContentPages(page)).find(
                (p) => !before.includes(p.id),
            );
            if (!added)
                throw new Error("Adding a Canvas page added no content page.");
            await goToPage(page, added.id);
            await markCanvasElements(page);
            await dragPaletteItemOntoCanvas(page, "speech", {
                xFraction: 0.3,
                yFraction: 0.2,
            });
            source = editablePageFrame(page)
                .locator(".bloom-canvas-element:not([data-e2e-before])")
                .first();
            await source.evaluate((e) =>
                e.setAttribute("data-e2e-source", "1"),
            );
            source = editablePageFrame(page).locator(
                ".bloom-canvas-element[data-e2e-source]",
            );
        },
    );

    await step("Duplicate it and check where the copy is", async () => {
        const from = await placeInItsCanvas(source);
        const copy = await duplicate(page, source);
        const to = await placeInItsCanvas(copy);
        const where = `The bubble is at ${describe(from)}; its copy is at ${describe(to)}.`;
        expect(
            Math.abs(to.left - (from.left + from.width + kGap)),
            `The copy should start ${kGap} pixels right of the bubble's right edge. ${where}`,
        ).toBeLessThanOrEqual(kSnapSlack);
        expect(
            Math.abs(to.top - (from.top + kGap)),
            `The copy should start ${kGap} pixels below the bubble's top. ${where}`,
        ).toBeLessThanOrEqual(kSnapSlack);
    });
});

test("a copy of a caption on a picture in a table cell stays on that picture", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const row = 0;
    const column = 1;
    let caption!: Locator;

    await step(
        "Make a table on a Canvas page, with a picture in a cell",
        async () => {
            await makeBookWithTableOnCanvasPage(page, ["en"]);
            await setCellContentType(page, row, column, "image");
            await clickCell(page, 0, 0);
        },
    );

    await step("Put a caption on the cell's picture", async () => {
        await markCanvasElements(page);
        await dragPaletteItemOntoCanvas(
            page,
            "caption",
            { xFraction: 0.2, yFraction: 0.2 },
            `.bloom-cell[data-content-type="image"] .bloom-canvas`,
        );
        const added = newCanvasElement(page);
        await expect(
            added,
            "Dropping a caption on the cell's picture should add one element.",
        ).toHaveCount(1);
        await added.evaluate((e) => e.setAttribute("data-e2e-source", "1"));
        caption = editablePageFrame(page).locator(
            ".bloom-canvas-element[data-e2e-source]",
        );
        expect(
            await caption.evaluate(
                (e) => !!e.parentElement?.closest(".bloom-cell"),
            ),
            "The caption should be on the picture inside the cell.",
        ).toBe(true);
    });

    await step(
        "Duplicate the caption and check that the copy is on the same picture",
        async () => {
            const from = await placeInItsCanvas(caption);
            const copy = await duplicate(page, caption);
            const to = await placeInItsCanvas(copy);
            const where = `The caption is at ${describe(from)}; its copy is at ${describe(to)}.`;
            // A new caption is wider than a picture in a cell of a new table, so neither it nor
            // its copy can lie wholly on the picture. Bloom keeps an element mostly in its canvas.
            const overlapWidth =
                Math.min(to.left + to.width, to.canvasWidth) -
                Math.max(to.left, 0);
            const overlapHeight =
                Math.min(to.top + to.height, to.canvasHeight) -
                Math.max(to.top, 0);
            const onThePicture =
                (Math.max(0, overlapWidth) * Math.max(0, overlapHeight)) /
                (to.width * to.height);
            expect(
                onThePicture,
                `Most of the copy should lie on the cell's picture. ${where}`,
            ).toBeGreaterThanOrEqual(0.5);
        },
    );
});
