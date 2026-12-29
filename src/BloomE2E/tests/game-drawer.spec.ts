// A drawer on a drag game page: a tray that holds more pieces than fit in it. The author drags a Drawer from the Game tool,
// puts the page's pieces in it, scrolls it and takes one out again with Undo, and then plays the page, where a piece far along the
// row is dragged out to its target. What play and scrolling do to the drawer is not saved.
//
// bloom-player's e2e/game-drawer.spec.ts tests how a reader scrolls, with touch as well.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { bookHtmlPath } from "../helpers/bookHtml";
import { editablePageFrame, goToPage } from "../helpers/bookMaking";
import { dragCanvasElementBy } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    dragInPlay,
    expectGameState,
    gamePieces,
    gameTarget,
    getPieceIds,
    pressGameButton,
} from "../helpers/gamePlay";
import {
    clickGameTab,
    dragGamePaletteItemOntoPage,
    makeBookWithGamePage,
} from "../helpers/games";
import { toolboxFrame } from "../helpers/toolbox";
import { clickUndoButton } from "../helpers/undo";
import * as fs from "node:fs";

test.use({
    collectionSpec: {
        name: "game-drawer",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const drawer = (page: Page): Locator =>
    editablePageFrame(page).locator(".bloom-page .game-drawer");
const arrow = (page: Page, side: "left" | "right"): Locator =>
    drawer(page).locator(`.game-drawer-arrow-${side}`);

/** In the Game Tool, while the drawer is selected, make one of its settings the choice with this label. */
async function chooseDrawerSetting(
    page: Page,
    setting: string,
    choice: string,
): Promise<void> {
    const toolbox = toolboxFrame(page);
    await toolbox
        .getByTestId(`drawer-setting-${setting}`)
        .getByRole("combobox")
        .click();
    await toolbox.getByRole("option", { name: choice, exact: true }).click();
}

/** The draggable ids of the pieces in the drawer, in the order of the row. */
const idsInDrawer = (page: Page): Promise<string[]> =>
    editablePageFrame(page)
        .locator(".bloom-page [data-in-drawer]")
        .evaluateAll((things) =>
            things
                .map((thing) => ({
                    id: thing.getAttribute("data-draggable-id")!,
                    order: Number(thing.getAttribute("data-drawer-order")),
                }))
                .sort((a, b) => a.order - b.order)
                .map(({ id }) => id),
        );

/**
 * The part of the saved book that says where the drawer's things are: the tag of each, without the mark of which one was
 * selected.
 */
const savedThings = (bookFolder: string): string[] =>
    (
        fs
            .readFileSync(bookHtmlPath(bookFolder), "utf8")
            .match(/<div[^>]*data-in-drawer="[^>]*>/g) ?? []
    ).map((tag) => tag.replace(' data-bloom-active="true"', ""));

async function middleOf(element: Locator): Promise<{ x: number; y: number }> {
    const box = (await element.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("An author fills a drawer, and the player scrolls it and drags a piece out of it", async ({
    page,
    step,
}) => {
    const { bookFolder, gamePageId, otherPageId } = await makeBookWithGamePage(
        page,
        "Drag Images to Targets",
        "portrait",
    );
    const templateIds = await getPieceIds(page);

    await step("Put the page's pieces, and more, in a drawer", async () => {
        await dragGamePaletteItemOntoPage(page, "drawer", {
            xFraction: 0.5,
            yFraction: 0.7,
        });
        await chooseDrawerSetting(page, "controls", "Buttons");
        await expect(drawer(page)).toHaveAttribute(
            "data-drawer-controls",
            "buttons",
        );
        for (const id of templateIds) {
            const from = await middleOf(gamePieces(page, id));
            const to = await middleOf(drawer(page));
            await dragCanvasElementBy(
                page,
                to.x - from.x,
                to.y - from.y,
                gamePieces(page, id),
            );
            await expect
                .poll(() => idsInDrawer(page), { timeout: slowed(10000) })
                .toContain(id);
        }
        // These come with targets of their own, and go in at the end.
        while ((await idsInDrawer(page)).length < 9) {
            await dragGamePaletteItemOntoPage(page, "image", {
                xFraction: 0.85,
                yFraction: 0.7,
            });
        }
        await expect(arrow(page, "right")).toBeVisible();
    });
    const ids = await idsInDrawer(page);
    expect([...ids].sort()).toEqual((await getPieceIds(page)).sort());

    await step("Take one out, and Undo", async () => {
        const last = gamePieces(page, ids[ids.length - 1]);
        const { y } = await middleOf(last);
        await dragCanvasElementBy(page, 0, -(y * 0.4), last);
        await expect
            .poll(() => idsInDrawer(page), { timeout: slowed(10000) })
            .toEqual(ids.slice(0, -1));
        await clickUndoButton(page);
        await expect
            .poll(() => idsInDrawer(page), { timeout: slowed(10000) })
            .toEqual(ids);
    });

    await goToPage(page, otherPageId);
    const saved = savedThings(bookFolder);
    expect(saved).toHaveLength(ids.length);
    await goToPage(page, gamePageId);

    await step("Play it", async () => {
        await clickGameTab(page, "Play");
        for (const id of ids) {
            // Bring the piece into sight as a player does.
            const piece = gamePieces(page, id);
            await expect
                .poll(
                    async () => {
                        const { x } = await middleOf(piece);
                        const box = (await drawer(page).boundingBox())!;
                        const isInSight =
                            x > box.x + 45 && x < box.x + box.width - 45;
                        if (!isInSight) await arrow(page, "right").click();
                        return isInSight;
                    },
                    { timeout: slowed(20000) },
                )
                .toBe(true);
            await dragInPlay(page, piece, gameTarget(page, id));
        }
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "right", buttons: [] },
            "With every piece dragged out of the drawer to its target, the answer should be right",
        );
    });

    await clickGameTab(page, "Start");
    await expect.poll(() => idsInDrawer(page)).toEqual(ids);
    await goToPage(page, otherPageId);
    expect(savedThings(bookFolder)).toEqual(saved);
});
