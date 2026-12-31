// The author moves the buttons of a game page: on the Start tab for the whole page, and on the Wrong and Correct tabs for that state alone. The book keeps
// these places, and in play the buttons stand and work there.
//
// GameButtonsObject.browser.spec.ts tests what each tab shows and the rest of the moving; bloom-player's e2e/game-buttons-place.spec.ts tests
// the reader's side.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { editablePageFrame, goToPage } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setGamePageSettings } from "../helpers/gameAdvancedControls";
import {
    dragInPlay,
    gamePieces,
    gameTarget,
    getPieceIds,
    pressGameButton,
} from "../helpers/gamePlay";
import {
    clickGameTab,
    goToGamePage,
    makeBookWithGamePage,
} from "../helpers/games";

test.use({
    collectionSpec: {
        name: "game-buttons-move",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const row = (page: Page): Locator =>
    editablePageFrame(page).locator(".game-buttons-object");
const button = (page: Page, name: string): Locator =>
    editablePageFrame(page).locator(
        `.bloom-page .${name}:not(.game-buttons-object *)`,
    );

/** Where the page says that its buttons are, in each state: the attributes that Bloom and bloom-player go by. */
const savedPlaces = (page: Page): Promise<(string | null)[]> =>
    editablePageFrame(page)
        .locator(".bloom-page")
        .evaluate((elt) =>
            ["", "-wrong", "-correct"].map((state) =>
                elt.getAttribute(`data-game-buttons${state}`),
            ),
        );

/** Where the middle of the element is on the page: 0 is its left or top edge, and 1 the other. */
async function placeOf(page: Page, element: Locator) {
    const outer = (await editablePageFrame(page)
        .locator(".bloom-page .marginBox")
        .boundingBox())!;
    const box = (await element.boundingBox())!;
    return {
        x: (box.x + box.width / 2 - outer.x) / outer.width,
        y: (box.y + box.height / 2 - outer.y) / outer.height,
    };
}

/** Drags the row so that its middle is there on the page. */
async function moveRowTo(page: Page, x: number, y: number): Promise<void> {
    // In a small window the bottom of the page is out of sight. So the places in this test are near it.
    await row(page).scrollIntoViewIfNeeded();
    const outer = (await editablePageFrame(page)
        .locator(".bloom-page .marginBox")
        .boundingBox())!;
    const box = (await row(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
        outer.x + x * outer.width,
        outer.y + y * outer.height,
        {
            steps: 8,
        },
    );
    await page.mouse.up();
}

async function expectPlace(
    page: Page,
    element: Locator,
    x: number,
    y: number,
): Promise<void> {
    await expect(element).toBeVisible({ timeout: slowed(10000) });
    const at = await placeOf(page, element);
    // A drag goes by steps of 10 pixels.
    expect(Math.abs(at.x - x), `x is ${at.x}`).toBeLessThan(0.03);
    expect(Math.abs(at.y - y), `y is ${at.y}`).toBeLessThan(0.03);
}

test("An author moves the game buttons, and the reader finds them there", async ({
    page,
    step,
}) => {
    const { gamePageId, otherPageId } = await makeBookWithGamePage(
        page,
        "Drag Images to Targets",
        "portrait",
    );

    // With a setting, the page shows Play again and Next when it is finished.
    await setGamePageSettings(page, { allowTriesPerTask: 2 });
    let places: (string | null)[] = [];

    await step("Move them on Start, Wrong and Correct", async () => {
        await expectPlace(page, row(page), 0.94, 0.95);
        await moveRowTo(page, 0.15, 0.8);
        await expectPlace(page, row(page), 0.15, 0.8);
        await clickGameTab(page, "Wrong");
        await expect(row(page).locator("button.game-button")).toHaveCount(2);
        await moveRowTo(page, 0.5, 0.7);
        await expectPlace(page, row(page), 0.5, 0.7);
        await clickGameTab(page, "Correct");
        await expect(row(page)).toBeVisible();
        await moveRowTo(page, 0.5, 0.75);
        await expectPlace(page, row(page), 0.5, 0.75);
        places = await savedPlaces(page);
        expect(places, "each state has its own place").not.toContain(null);
    });

    await step("They are there when the page opens again", async () => {
        await goToPage(page, otherPageId);
        await goToGamePage(page, gamePageId);
        // The style of the buttons is saved apart from these, and can be right without them.
        expect(await savedPlaces(page)).toEqual(places);
        await clickGameTab(page, "Start");
        await expectPlace(page, row(page), 0.15, 0.8);
        await clickGameTab(page, "Wrong");
        await expectPlace(page, row(page), 0.5, 0.7);
        await clickGameTab(page, "Correct");
        await expectPlace(page, row(page), 0.5, 0.75);
    });

    await step("Play", async () => {
        await clickGameTab(page, "Play");
        await expect(row(page)).toHaveCount(0);
        await expectPlace(page, button(page, "check-button"), 0.15, 0.8);
        // Where the tries are counted, Check waits for an answer. This one is wrong.
        const [first, second] = await getPieceIds(page);
        await dragInPlay(
            page,
            gamePieces(page, first),
            gameTarget(page, second),
        );
        await pressGameButton(page, "Check");
        const [again, answer] = [
            button(page, "try-again-button"),
            button(page, "show-correct-button"),
        ];
        await expect(again).toBeVisible();
        const at = [await placeOf(page, again), await placeOf(page, answer)];
        expect((at[0].x + at[1].x) / 2).toBeCloseTo(0.5, 1);
        expect(at[0].x).toBeLessThan(at[1].x);
        expect(at[0].y).toBeCloseTo(0.7, 1);
        await pressGameButton(page, "Try Again");
        await expect(button(page, "check-button")).toBeVisible();
    });
});
