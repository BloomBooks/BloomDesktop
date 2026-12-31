// What an author adds in the Correct or Wrong tab of a game page shows only once the reader has
// answered right or wrong, and it must be drawn in front of what the author made in Start, even
// where it overlaps a target, which Bloom raises above the page's other items (BL-14627). That
// holds in the Edit tab's Correct and Wrong tabs and in Play, once the answer is checked.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
} from "../helpers/bookMaking";
import { canvasElement, type PaletteItem } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickGameTab,
    dragDraggableItemOnto,
    dragGamePaletteItemOntoPage,
    gamePageInEditTab,
    getDrawnInFront,
    goToGamePage,
    makeBookWithGamePage,
} from "../helpers/games";
import { realClick } from "../helpers/realClick";
import { waitUntilButtonWorks } from "../helpers/gamePlay";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "game-correct-wrong-items-in-front",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * The kinds of item the Correct and Wrong tabs' palettes add that the case asks about, and how to
 * tell each apart from the others among a tab's items. The template's own panel for each tab is a
 * rectangle with the page's theme background and a text box, so a rectangle without that
 * background is the one the test added.
 */
const kTabItems: { item: PaletteItem; what: string; kind: string }[] = [
    {
        item: "image",
        what: "a picture",
        kind: ":not(.bloom-gif):has(> .bloom-imageContainer)",
    },
    {
        item: "video",
        what: "a video",
        kind: ":has(> .bloom-videoContainer)",
    },
    { item: "gif", what: "a GIF", kind: ".bloom-gif" },
    {
        item: "rectangle",
        what: "a rectangle",
        kind: ":has(> .bloom-rectangle:not(.bloom-theme-background))",
    },
];

/**
 * The game pages of the case, and the item made in Start that each new item is dropped on: a
 * target where the page has targets, which Bloom draws above the page's other items, and the
 * sentence to put in order on Order Words, which has none.
 */
const kGamePages: { label: string; startItem: string; startWhat: string }[] = [
    {
        label: "Drag Images to Words",
        startItem: "[data-target-of]",
        startWhat: "a target",
    },
    {
        label: "Drag Sound to Word",
        startItem: "[data-target-of]",
        startWhat: "a target",
    },
    {
        label: "Drag Sounds to Words",
        startItem: "[data-target-of]",
        startWhat: "a target",
    },
    {
        label: "Order Words",
        startItem: ".drag-item-order-sentence",
        startWhat: "the sentence to order",
    },
];

/** The canvas of a game page, which takes the items dragged from the Game tool's palette. */
const GAME_PAGE_CANVAS = '.bloom-page[data-tool-id="game"] .bloom-canvas';

/** Where the middle of `item` is in the game page's canvas, as fractions of its width and height. */
async function middleInCanvas(
    page: Page,
    item: Locator,
): Promise<{ xFraction: number; yFraction: number }> {
    const canvas = await editablePageFrame(page)
        .locator(GAME_PAGE_CANVAS)
        .boundingBox();
    const box = await item.boundingBox();
    if (!canvas || !box)
        throw new Error(
            "The game page's canvas or the item to drop on has no box on screen.",
        );
    return {
        xFraction: (box.x + box.width / 2 - canvas.x) / canvas.width,
        yFraction: (box.y + box.height / 2 - canvas.y) / canvas.height,
    };
}

/** Expect `item` to overlap `startItem` and to be drawn in front of it. */
async function expectInFront(
    item: Locator,
    startItem: Locator,
    what: string,
): Promise<void> {
    const drawn = await getDrawnInFront(item, startItem);
    expect(
        drawn.overlap,
        `Sanity check: ${what} should overlap the item made in Start that it was dropped on`,
    ).toBe(true);
    expect(
        drawn.itemInFront,
        `${what} should be drawn in front of the item made in Start; drawn there, top first: ${drawn.stack.join(" > ")}`,
    ).toBe(true);
}

/** The items that only `tab` shows, on the page being edited. */
function tabItemsOf(page: Page, tab: "Correct" | "Wrong"): Locator {
    return editablePageFrame(page).locator(
        tab === "Correct" ? ".drag-item-correct" : ".drag-item-wrong",
    );
}

/**
 * For each kind of item in kTabItems (by its `what`), how many of the items only `tab` shows are
 * on screen over `startItem`. The template's own items for the tab count too, such as the GIF that
 * the Correct tab of some game pages comes with.
 */
async function countTabItemsOver(
    page: Page,
    tab: "Correct" | "Wrong",
    startItem: Locator,
): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const { what, kind } of kTabItems) {
        counts[what] = 0;
        const ofKind = tabItemsOf(page, tab).and(
            editablePageFrame(page).locator(kind),
        );
        for (const item of await ofKind.all()) {
            if ((await getDrawnInFront(item, startItem)).overlap)
                counts[what]++;
        }
    }
    return counts;
}

/**
 * In Play, check that every item only `tab` shows that is on screen over `startItem` is drawn in
 * front of it, the template's own panel included. With `expected`, also check that as many items
 * of each kind are over it as the Edit tab's `tab` showed there, so that none of those the test
 * added is missing.
 */
async function expectTabItemsInFrontInPlay(
    page: Page,
    tab: "Correct" | "Wrong",
    startItem: Locator,
    startWhat: string,
    expected?: Record<string, number>,
): Promise<void> {
    const answer = `In Play, after a ${tab.toLowerCase()} answer`;
    if (expected) {
        expect(
            await countTabItemsOver(page, tab, startItem),
            `${answer}, each kind of item that the ${tab} tab showed over ${startWhat} should show there`,
        ).toEqual(expected);
    }
    for (const item of await tabItemsOf(page, tab).all()) {
        const drawn = await getDrawnInFront(item, startItem);
        if (!drawn.overlap) continue;
        expect(
            drawn.itemInFront,
            `${answer}, the ${tab} item ${await item.getAttribute("class")} should be drawn in front of ${startWhat}; drawn there, top first: ${drawn.stack.join(" > ")}`,
        ).toBe(true);
    }
}

test("items added in Correct and Wrong are drawn in front of what was made in Start [Test Case ID 783]", async ({
    page,
    step,
}) => {
    // No page is open until the first step makes the book, so the frame is found each time.
    const frame = () => editablePageFrame(page);
    let firstPageId = "";
    // On the first page, how many items of each kind the Correct and Wrong tabs show over its
    // target once the test has added its own; Play must show the same.
    const overFirstTarget: Partial<
        Record<"Correct" | "Wrong", Record<string, number>>
    > = {};

    for (const [pageIndex, gamePage] of kGamePages.entries()) {
        await step(`Add a ${gamePage.label} page`, async () => {
            if (pageIndex === 0) {
                firstPageId = (await makeBookWithGamePage(page, gamePage.label))
                    .gamePageId;
            } else {
                await addPage(page, gamePage.label, 1, "Games");
                const contentPages = await getContentPages(page);
                await goToGamePage(
                    page,
                    contentPages[contentPages.length - 1].id,
                );
            }
        });
        const startItem = frame().locator(gamePage.startItem).first();

        for (const tab of ["Correct", "Wrong"] as const) {
            await step(
                `On ${gamePage.label}, add each kind of item in ${tab} over ${gamePage.startWhat}`,
                async () => {
                    await clickGameTab(page, tab);
                    await expect(
                        startItem,
                        `Sanity check: in ${tab}, ${gamePage.startWhat} made in Start should show`,
                    ).toBeVisible();
                    for (const { item, what, kind } of kTabItems) {
                        const index = await dragGamePaletteItemOntoPage(
                            page,
                            item,
                            await middleInCanvas(page, startItem),
                        );
                        const added = canvasElement(page, index);
                        await expect(
                            added,
                            `Sanity check: ${what} added in ${tab} should be marked to show only in ${tab}`,
                        ).toHaveClass(
                            tab === "Correct"
                                ? /drag-item-correct/
                                : /drag-item-wrong/,
                        );
                        // Play counts the items by kind, so the kind must find it.
                        await expect(
                            added.and(frame().locator(kind)),
                            `Sanity check: ${what} added in ${tab} should be found by "${kind}"`,
                        ).toHaveCount(1);
                        await expectInFront(
                            added,
                            startItem,
                            `On ${gamePage.label}, in ${tab}, ${what} added over ${gamePage.startWhat}`,
                        );
                    }
                    if (pageIndex === 0) {
                        overFirstTarget[tab] = await countTabItemsOver(
                            page,
                            tab,
                            startItem,
                        );
                    }
                },
            );
        }
    }

    // Play, on the first page: a target, and the items both tabs added over it.
    const target = frame().locator(kGamePages[0].startItem).first();
    const game = gamePageInEditTab(page);

    await step(
        `Play the ${kGamePages[0].label} page and answer wrong`,
        async () => {
            await goToGamePage(page, firstPageId);
            await clickGameTab(page, "Play");
            // Nothing is on its target yet, so the answer is wrong.
            await waitUntilButtonWorks(
                frame().locator(".check-button").first(),
            );
            await realClick(frame().locator(".check-button").first());
            await expect(
                frame().locator(".drag-activity-wrong"),
                "Sanity check: checking with nothing on its target should show the Wrong items",
            ).toHaveCount(1, { timeout: slowed(10000) });
            await expectTabItemsInFrontInPlay(
                page,
                "Wrong",
                target,
                "the target",
                overFirstTarget.Wrong,
            );
        },
    );

    await step("Try again, and answer right", async () => {
        await waitUntilButtonWorks(
            frame().locator(".try-again-button").first(),
        );
        await realClick(frame().locator(".try-again-button").first());
        await expect(
            frame().locator(".drag-activity-wrong"),
            "Sanity check: Try Again should hide the Wrong items",
        ).toHaveCount(0, { timeout: slowed(10000) });
        const ids = await frame()
            .locator("[data-target-of]")
            .evaluateAll((targets) =>
                targets.map((t) => t.getAttribute("data-target-of")!),
            );
        // Pressing the buttons at the foot of the page scrolled it there; the pictures and their
        // targets are at its top, and the mouse can drag only what is in view.
        await frame().evaluate(() => window.scrollTo(0, 0));
        for (const id of ids) {
            await dragDraggableItemOnto(page, game, id, id);
        }
        await waitUntilButtonWorks(frame().locator(".check-button").first());
        await realClick(frame().locator(".check-button").first());
        await expect(
            frame().locator(".drag-activity-correct"),
            "Sanity check: checking with every item on its target should show the Correct items",
        ).toHaveCount(1, { timeout: slowed(10000) });
        await expectTabItemsInFrontInPlay(
            page,
            "Correct",
            target,
            "the target",
            overFirstTarget.Correct,
        );
        // The item now on that target, which shows with the Correct items.
        const placed = frame().locator(
            `[data-draggable-id="${await target.getAttribute("data-target-of")}"]`,
        );
        await expectTabItemsInFrontInPlay(
            page,
            "Correct",
            placed,
            "the item placed on the target",
        );
    });
});
