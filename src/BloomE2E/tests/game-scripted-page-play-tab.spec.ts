// Game pages that a script plays (BL-17588), in the Play tab: one whose script judges the answer
// when the player presses Check, and one with no Check button, where each move is an answer. What
// a script does to the page while it is played must never reach the book. The first page is played in the
// BloomPUB preview too, because publishing changes the markup that a script reads.
//
// Each page is a "Custom Game" page with pictures from the Game tool's palette; helpers/scriptedGames.ts
// says how it gets its script, and names the scripts.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { activePreviewPage, goToPreviewPage } from "../helpers/bloomPlayer";
import { goToPage } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setGamePageSettings } from "../helpers/gameAdvancedControls";
import {
    dragInPlay,
    expectCheckEnabled,
    expectGameState,
    pressGameButton,
} from "../helpers/gamePlay";
import {
    clickGameTab,
    goToGamePage,
    makeBookWithGamePage,
} from "../helpers/games";
import { fixtureImagePath } from "../helpers/images";
import {
    openPublishDestinationScreen,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    addPictureForScript,
    elementWithGameRole,
    expectBeansInBowl,
    giveGamePageAScript,
    kFillTheBowlScript,
    kFindMouseABedScript,
    readSavedPageForComparison,
    waitForScriptToStart,
} from "../helpers/scriptedGames";

test.use({
    collectionSpec: {
        name: "game-scripted-page",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOWL = fixtureImagePath("blue-square.png");
const BEAN = fixtureImagePath("bird.png");

test("A script that judges: Check waits for a bean in the bowl, Try Again keeps the beans, the book keeps nothing of it, and it plays when published", async ({
    page,
}) => {
    const book = await makeBookWithGamePage(page, "Custom Game");
    await addPictureForScript(
        page,
        BOWL,
        { xFraction: 0.3, yFraction: 0.35 },
        { "data-game-role": "bowl" },
    );
    for (const xFraction of [0.2, 0.45, 0.7])
        await addPictureForScript(
            page,
            BEAN,
            { xFraction, yFraction: 0.7 },
            { "data-game-role": "bean" },
        );
    await giveGamePageAScript(page, book.bookFolder, kFillTheBowlScript, [
        { count: 2 },
    ]);
    await setGamePageSettings(page, { tryAgainKeepsPlayersWork: true });
    await goToPage(page, book.otherPageId);
    const authored = await readSavedPageForComparison(
        page,
        book.bookFolder,
        book.gamePageId,
    );
    await goToGamePage(page, book.gamePageId);

    await clickGameTab(page, "Play");
    await waitForScriptToStart(page, '[data-game-playing="true"]');
    await expectCheckEnabled(
        page,
        false,
        "Check should do nothing until a bean is in the bowl",
    );
    const bowl = elementWithGameRole(page, "bowl");
    const beans = elementWithGameRole(page, "bean");
    // The script counts a bean as in the bowl when it lies in the upper part of the picture.
    const insideBowl = { xFraction: 0.5, yFraction: 0.32 };
    await dragInPlay(page, beans.nth(0), bowl, insideBowl);
    await expectBeansInBowl(page, 1);
    await expectCheckEnabled(
        page,
        true,
        "Check should work once a bean is in the bowl",
    );
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "wrong", buttons: ["Try Again", "Show Answer"] },
        "One bean, where the task asks for two, should be wrong",
    );
    await pressGameButton(page, "Try Again");
    await expectGameState(
        page,
        { outcome: "none", buttons: ["Check"] },
        "Try Again should put the page back to playing",
    );
    await expectBeansInBowl(page, 1);
    await dragInPlay(page, beans.nth(1), bowl, insideBowl);
    await expectBeansInBowl(page, 2);
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "right", buttons: ["Next", "Play again"] },
        "Two beans should be right, and finish the page",
    );
    await pressGameButton(page, "Play again");
    await expectBeansInBowl(page, 0);
    await expectCheckEnabled(
        page,
        false,
        "Play again should start the script afresh, with Check waiting for a bean",
    );

    // Leave the page with a bean in the bowl, so that Bloom saves the page during play.
    await dragInPlay(page, beans.nth(2), bowl, insideBowl);
    await expectBeansInBowl(page, 1);
    await goToPage(page, book.otherPageId);
    expect(
        await readSavedPageForComparison(
            page,
            book.bookFolder,
            book.gamePageId,
        ),
        "The page saved during play should be the page the author made",
    ).toEqual(authored);

    await openPublishDestinationScreen(page, "BloomPUB");
    const player = await showBloomPubPreview(page);
    await goToPreviewPage(page, player, book.gamePageId);
    const published = activePreviewPage(player);
    const publishedBeans = published.locator('[data-game-role="bean"]');
    await expect(
        publishedBeans,
        "The published page should have the author's beans",
    ).toHaveCount(3);
    await expect(
        publishedBeans.locator("img"),
        "Publishing should have made each bean's picture a background, or this checks nothing new",
    ).toHaveCount(0);
    const publishedBowl = published.locator('[data-game-role="bowl"]');
    for (const bean of [0, 1]) {
        await dragInPlay(
            page,
            publishedBeans.nth(bean),
            publishedBowl,
            insideBowl,
        );
        await expect(
            published.locator("[data-in-bowl]"),
            "Each bean dragged in the published game should stay in the bowl",
        ).toHaveCount(bean + 1, { timeout: slowed(15000) });
    }
    await published.locator(".check-button").click();
    await expect(
        published.locator(".game-next-button"),
        "Two beans should be right in the published game, and finish the page",
    ).toBeVisible({ timeout: slowed(15000) });
});

test("A script with no Check button: each drop is judged at once, and Try Again sends the piece home", async ({
    page,
}) => {
    const book = await makeBookWithGamePage(page, "Custom Game");
    await addPictureForScript(
        page,
        BOWL,
        { xFraction: 0.2, yFraction: 0.3 },
        { "data-game-role": "place", "data-game-place": "1" },
    );
    await addPictureForScript(
        page,
        BOWL,
        { xFraction: 0.7, yFraction: 0.3 },
        {
            "data-game-role": "place",
            "data-game-place": "2",
            "data-game-right": "true",
        },
    );
    await addPictureForScript(
        page,
        BEAN,
        { xFraction: 0.45, yFraction: 0.7 },
        { "data-game-role": "mover" },
    );
    await giveGamePageAScript(page, book.bookFolder, kFindMouseABedScript);

    const atHome = '[data-game-role="mover"][data-game-state="home"]';
    await clickGameTab(page, "Play");
    await waitForScriptToStart(page, atHome);
    await expectGameState(
        page,
        { outcome: "none", buttons: [] },
        "A page whose script takes no Check should show no Check button",
    );
    const mover = elementWithGameRole(page, "mover");
    const places = elementWithGameRole(page, "place");
    await dragInPlay(page, mover, places.nth(0));
    await expectGameState(
        page,
        { outcome: "wrong", buttons: ["Try Again", "Show Answer"] },
        "Dropping the piece on the wrong place should be judged wrong with no Check",
    );
    await pressGameButton(page, "Try Again");
    await waitForScriptToStart(page, atHome);
    await dragInPlay(page, mover, places.nth(1));
    await expectGameState(
        page,
        { outcome: "right", buttons: ["Next", "Play again"] },
        "Dropping the piece on the right place should be judged right with no Check",
    );
});
