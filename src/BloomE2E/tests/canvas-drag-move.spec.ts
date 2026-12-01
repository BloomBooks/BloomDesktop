// Moving a canvas element on a Canvas page by dragging it.
//
// Every kind of element the Canvas tool's palette offers moves with the pointer, at any zoom. Where
// it lands is on a 10-pixel grid unless Ctrl is held, when it lands exactly where the pointer took
// it. While an element is held, a red line shows where one of its edges lines up with another
// element's.
//
// Places are read in the page's own pixels, the unit Bloom moves and snaps in; drags are made in
// screen pixels, which at a zoom other than 100% are not the same.
//
// Automates "Drag Canvas Elements" (Test Case ID 302).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    getPaletteItemsOffered,
    openCanvasToolNavigationSection,
    type PaletteItem,
} from "../helpers/canvasElements";
import { clickCanvasBackground, pressToMove } from "../helpers/canvasMove";
import {
    getElementSize,
    getGuidesShown,
    getPageScale,
    moveHeldHandle,
    type IGuideShown,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { right } from "../helpers/geometry";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { setZoom } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "canvas-drag-move",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;

/**
 * The palette items that the test expects the Canvas tool to offer at the Pro tier, at the least.
 * The test moves every item the palette offers; this list only guards against a palette that
 * offers fewer than it should, which would leave the test checking less than it says.
 */
const kExpectedItems: PaletteItem[] = [
    "speech",
    "image",
    "video",
    "none",
    "caption",
    "navigation-image-button",
    "navigation-label-button",
    "navigation-image-with-label-button",
];

/** The zooms the test moves each element at: 100%, larger, and smaller. */
const kZooms = [100, 150, 70];

/** A Canvas page that holds one element of the palette item `item`. */
interface IElementPage {
    item: PaletteItem;
    pageId: string;
    index: number;
}

/**
 * Add a Canvas page, go to it, and drop `item` on it at `at`. Returns the page and the element's
 * index on it (a Canvas page starts with its background picture's element, so it is not 0).
 */
async function addCanvasPageWith(
    page: Page,
    item: PaletteItem,
    at: { xFraction: number; yFraction: number } = {
        xFraction: 0.3,
        yFraction: 0.3,
    },
): Promise<IElementPage> {
    const before = (await getContentPages(page)).map((p) => p.id);
    await addPage(page, "Canvas");
    const added = (await getContentPages(page)).find(
        (p) => !before.includes(p.id),
    );
    if (!added) throw new Error("Adding a Canvas page added no content page.");
    await goToPage(page, added.id);
    if (item.startsWith("navigation-") || item === "book-link-grid")
        await openCanvasToolNavigationSection(page);
    const index = await dragPaletteItemOntoCanvas(page, item, at);
    return { item, pageId: added.id, index };
}

/**
 * Scroll the page so that `element` is in the middle of the window, as a person would before
 * taking hold of it. In a small window at a high zoom, an element at the bottom of what is showing
 * sits under the caption the suite draws there, which takes the press.
 */
async function scrollToMiddle(element: Locator): Promise<void> {
    await element.evaluate((e) =>
        e.scrollIntoView({ block: "center", inline: "center" }),
    );
}

/**
 * A screen distance that would move a place that is now `from` (in the page's own pixels) a little
 * more than 20 pixels on and 4 past a grid line, so that snapping to the grid has to move it.
 */
function distanceOffTheGrid(from: number, scale: number): number {
    const wanted = Math.ceil((from + 20) / kGrid) * kGrid + 4;
    return Math.round((wanted - from) * scale);
}

/**
 * Where a place of `from` goes when the element is dragged `screenDistance` at `scale`: snapped to
 * the grid, or not. Checks first that the unsnapped place is well off the grid, so that the two
 * answers cannot be the same.
 */
function expectedPlace(
    from: number,
    screenDistance: number,
    scale: number,
    snapped: boolean,
): number {
    const free = from + screenDistance / scale;
    const offGrid = ((free % kGrid) + kGrid) % kGrid;
    expect(
        offGrid > 2 && offGrid < 8,
        `The test should drag to a place well off the grid, not ${free}.`,
    ).toBe(true);
    return snapped ? Math.round(free / kGrid) * kGrid : free;
}

/**
 * Drag `element` down and to the right, a distance that leaves it off the grid, and check where it
 * lands: on the grid without Ctrl, and exactly where the pointer took it with Ctrl held.
 */
async function expectMoveLandsWhereItShould(
    page: Page,
    element: Locator,
    what: string,
    ctrl: boolean,
): Promise<void> {
    // Unselect the element first, so that the press on it is a first press, which moves it.
    await clickCanvasBackground(page);
    await scrollToMiddle(element);
    const scale = await getPageScale(element);
    const before = await getElementSize(element);
    const dx = distanceOffTheGrid(before.left, scale);
    const dy = distanceOffTheGrid(before.top, scale);
    const left = expectedPlace(before.left, dx, scale, !ctrl);
    const top = expectedPlace(before.top, dy, scale, !ctrl);
    const how = ctrl ? "with Ctrl held" : "without Ctrl";
    if (ctrl) await page.keyboard.down("Control");
    try {
        const held = await pressToMove(page, element);
        await moveHeldHandle(page, held, dx, dy);
        await page.mouse.up();
    } finally {
        if (ctrl) await page.keyboard.up("Control");
    }
    // Without Ctrl the place is a whole number of grid squares; with it, the screen distance
    // turned into page pixels, which the pointer's whole screen pixels make inexact at a zoom.
    const tolerance = ctrl ? 0.5 / scale + 0.01 : 0.01;
    const landed = async () => {
        const after = await getElementSize(element);
        return (
            Math.abs(after.left - left) <= tolerance &&
            Math.abs(after.top - top) <= tolerance
        );
    };
    try {
        await expect.poll(landed, { timeout: 10000 }).toBe(true);
    } catch {
        const after = await getElementSize(element);
        throw new Error(
            `${what}: dragging it ${dx},${dy} screen pixels ${how} from ${before.left},${before.top} ` +
                `should have put it at ${left},${top}, and put it at ${after.left},${after.top}.`,
        );
    }
}

/**
 * Drag `element` twice: once as is, when it should land on the grid, and once with Ctrl held,
 * when it should land exactly where the pointer took it.
 */
async function expectMoveSnapsUnlessCtrl(
    page: Page,
    element: Locator,
    what: string,
): Promise<void> {
    for (const ctrl of [false, true])
        await expectMoveLandsWhereItShould(page, element, what, ctrl);
}

/** The guides of one kind and direction that Bloom shows. */
function guidesOf(
    guides: IGuideShown[],
    kind: IGuideShown["kind"],
    direction: IGuideShown["direction"],
): IGuideShown[] {
    return guides.filter((g) => g.kind === kind && g.direction === direction);
}

/** Where `element` is on screen. */
async function boxOf(element: Locator, what: string) {
    const box = await element.boundingBox();
    if (!box) throw new Error(`${what} has no on-screen box.`);
    return box;
}

test("Every kind of canvas element moves by dragging at any zoom, on the grid unless Ctrl is held, with red alignment lines [Test Case ID 302]", async ({
    page,
    step,
}) => {
    test.setTimeout(900000);
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const elementPages: IElementPage[] = [];
        await step(
            "Put each kind of element the palette offers on a Canvas page of its own",
            async () => {
                const first = await addCanvasPageWith(page, "speech");
                elementPages.push(first);
                await openCanvasToolNavigationSection(page);
                const offered = await getPaletteItemsOffered(page);
                for (const item of kExpectedItems)
                    expect(
                        offered,
                        `The Canvas tool's palette should offer "${item}".`,
                    ).toContain(item);
                for (const item of offered) {
                    if (item === "speech") continue;
                    elementPages.push(await addCanvasPageWith(page, item));
                }
            },
        );

        for (const zoom of kZooms) {
            await step(
                `At ${zoom}% zoom, each kind of element moves with the pointer, on the grid unless Ctrl is held`,
                async () => {
                    await setZoom(page, zoom);
                    for (const p of elementPages) {
                        await goToPage(page, p.pageId);
                        const element = canvasElement(page, p.index);
                        expect(
                            await getPageScale(element),
                            `At ${zoom}% zoom the page should be drawn at that scale.`,
                        ).toBeCloseTo(zoom / 100, 1);
                        await expectMoveSnapsUnlessCtrl(
                            page,
                            element,
                            `A "${p.item}" element at ${zoom}%`,
                        );
                    }
                },
            );
        }
        await setZoom(page, 100);

        await step(
            "While an element is held, a red line marks an edge lined up with another element's",
            async () => {
                const other = await addCanvasPageWith(page, "image", {
                    xFraction: 0.7,
                    yFraction: 0.6,
                });
                const movedIndex = await dragPaletteItemOntoCanvas(
                    page,
                    "image",
                    { xFraction: 0.3, yFraction: 0.25 },
                );
                const otherElement = canvasElement(page, other.index);
                const moved = canvasElement(page, movedIndex);
                // Put both on the grid first, so that a snapped move can line their tops up
                // exactly.
                await expectMoveLandsWhereItShould(
                    page,
                    otherElement,
                    "The picture to line up with",
                    false,
                );
                await expectMoveLandsWhereItShould(
                    page,
                    moved,
                    "The picture being moved",
                    false,
                );
                await clickCanvasBackground(page);
                const otherSize = await getElementSize(otherElement);
                const movedSize = await getElementSize(moved);
                expect(
                    movedSize.top,
                    "The picture being moved should start above the other.",
                ).toBeLessThan(otherSize.top - 2 * kGrid);
                const otherBox = await boxOf(otherElement, "The other picture");
                const scale = await getPageScale(moved);

                // The red lines at the height of the other picture's top, of any length.
                const linesAtOtherTop = async () =>
                    guidesOf(
                        await getGuidesShown(page),
                        "alignment",
                        "horizontal",
                    ).filter(
                        (line) =>
                            Math.abs(
                                line.rect.y + line.rect.height / 2 - otherBox.y,
                            ) <= 2,
                    );

                let released = false;
                const held = await pressToMove(page, moved);
                try {
                    // Half way down: the tops do not line up yet.
                    const dy = Math.round(
                        (otherSize.top - movedSize.top) * scale,
                    );
                    await moveHeldHandle(page, held, 0, Math.round(dy / 2));
                    await expect
                        .poll(async () => (await getElementSize(moved)).top, {
                            timeout: 10000,
                            message:
                                "Moving the pointer half way down should have moved the picture.",
                        })
                        .toBeGreaterThan(movedSize.top);
                    expect(
                        await linesAtOtherTop(),
                        "Before the tops line up there should be no red line at the height of the other picture's top.",
                    ).toEqual([]);

                    await moveHeldHandle(page, held, 0, dy);
                    // A line along both pictures' tops: from the moved picture's left edge, which a
                    // straight-down move leaves where it was, to the other's right.
                    const movedLeft = (
                        await boxOf(moved, "The picture being moved")
                    ).x;
                    await expect
                        .poll(
                            async () =>
                                (await linesAtOtherTop()).some(
                                    (line) =>
                                        line.rect.x <= movedLeft + 2 &&
                                        right(line.rect) >= right(otherBox) - 2,
                                ),
                            {
                                timeout: 10000,
                                message:
                                    "Lining the picture's top up with the other's should draw a red line along both.",
                            },
                        )
                        .toBe(true);
                    expect(
                        (await getElementSize(moved)).top,
                        "The moved picture's top should be where the other's is.",
                    ).toBe(otherSize.top);

                    await page.mouse.up();
                    released = true;
                } finally {
                    if (!released) await page.mouse.up();
                }
                await expect
                    .poll(async () => (await getGuidesShown(page)).length, {
                        timeout: 10000,
                        message:
                            "Letting go of the element should take every guide away.",
                    })
                    .toBe(0);
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
