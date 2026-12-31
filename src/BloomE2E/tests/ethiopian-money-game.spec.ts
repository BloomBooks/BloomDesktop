// The Ethiopian Money Game (BL-17589), the real book that the game settings, drag marks and scripts
// of BL-17588 were made for, as a whole: its pages in the Play tab, and its menu in the BloomPUB
// preview, which is where links are followed. helpers/moneyGame.ts describes the book.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    activePreviewPage,
    followPreviewLink,
    getActivePreviewPageId,
    getPreviewArrowsShown,
    goToPreviewPage,
    previewLink,
} from "../helpers/bloomPlayer";
import { editBook, getContentPages } from "../helpers/bookMaking";
import {
    expectCheckEnabled,
    expectGameState,
    pressGameButton,
    pressReadersGameButton,
    waitUntilButtonWorks,
} from "../helpers/gamePlay";
import { clickGameTab, goToGamePage } from "../helpers/games";
import {
    countNotesOnTable,
    findMoneyGame,
    findNotesForAmount,
    kMoneyGameCollection,
    putNotesOnTable,
    readMenuDestinations,
} from "../helpers/moneyGame";
import {
    getChoiceGameState,
    getRightChoices,
    tapChoice,
} from "../helpers/multipleChoice";
import {
    openPublishDestination,
    refreshBloomPubPreview,
    showBloomPubPreview,
} from "../helpers/publish";
import { waitForScriptToStart } from "../helpers/scriptedGames";

const inputs =
    process.env.BLOOM_TESTING_INPUTS_DIR ??
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "../../../output/testing-inputs",
    );
test.skip(
    !fs.existsSync(Path.join(inputs, "collections", kMoneyGameCollection)),
    `The book is not yet in bloom-testing-inputs (collections/${kMoneyGameCollection}); until it is, point BLOOM_TESTING_INPUTS_DIR at a folder that has it.`,
);

test.use({ collectionName: kMoneyGameCollection });

/** The four levels, with the first page of each. */
const levels = [1, 2, 3, 4];

/** Give a wrong answer on the page being played, and return how to turn it into the right one. */
async function answerWrong(
    page: Page,
    bookFolder: string,
    level: number,
): Promise<() => Promise<void>> {
    if (level === 1) {
        const [right] = await getRightChoices(page);
        await tapChoice(page, right === 0 ? 1 : 0);
        return () => tapChoice(page, right);
    }
    await waitForScriptToStart(page, '[data-game-role="table"]');
    await expectCheckEnabled(
        page,
        false,
        "Check should do nothing until a note is on the table",
    );
    const [first, ...rest] = await findNotesForAmount(page, bookFolder);
    expect(
        rest.length,
        "Sanity check: one note should not make the whole amount",
    ).toBeGreaterThan(0);
    await putNotesOnTable(page, [first]);
    await expectCheckEnabled(
        page,
        true,
        "Check should work once a note is on the table",
    );
    return () => putNotesOnTable(page, rest);
}

/** Whether the player's work is still on the page: the chosen answer, or the note on the table. */
async function isWorkOnPage(page: Page, level: number): Promise<boolean> {
    return level === 1
        ? (await getChoiceGameState(page)).selected.length === 1
        : (await countNotesOnTable(page)) === 1;
}

for (const level of levels) {
    test(`Level ${level}: a wrong answer leaves one try and the player's work, a right one finishes the page, and two wrong ones finish it too`, async ({
        page,
        bloomApp,
    }) => {
        const bookFolder = findMoneyGame(bloomApp.collectionDir);
        const pageId = readMenuDestinations(bookFolder)[level - 1];
        await editBook(page, bookFolder);
        await goToGamePage(page, pageId);

        await clickGameTab(page, "Play");
        const correctTheAnswer = await answerWrong(page, bookFolder, level);
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Try Again"] },
            "The first wrong answer should offer Try Again, and not Show Answer",
        );
        await pressGameButton(page, "Try Again");
        await expectGameState(
            page,
            { outcome: "none", buttons: ["Check"] },
            "Try Again should put the page back to playing",
        );
        expect(
            await isWorkOnPage(page, level),
            "Try Again should keep the player's work",
        ).toBe(true);
        await correctTheAnswer();
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "right", buttons: ["Next", "Play again"] },
            "The right answer should finish the page",
        );

        await pressGameButton(page, "Play again");
        await answerWrong(page, bookFolder, level);
        await pressGameButton(page, "Check");
        await pressGameButton(page, "Try Again");
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Next", "Play again"] },
            "The second wrong answer should use up the tries and finish the page",
        );
    });
}

test("The menu's buttons go to the levels, each keeps the reader, and the end of level 1 comes back to the menu", async ({
    page,
    bloomApp,
}) => {
    const bookFolder = findMoneyGame(bloomApp.collectionDir);
    const destinations = readMenuDestinations(bookFolder);
    expect(
        destinations.length,
        "The menu should have a button for each of the four levels",
    ).toBe(levels.length);
    await editBook(page, bookFolder);
    const menuId = (await getContentPages(page))[0].id;

    await openPublishDestination(page, "BloomPUB");
    let player = await showBloomPubPreview(page);
    for (const level of [4, 3, 2, 1]) {
        await goToPreviewPage(page, player, menuId);
        const destination = destinations[level - 1];
        expect(
            await followPreviewLink(
                player,
                previewLink(player, `#${destination}`),
            ),
            `The menu's button for level ${level} should go to its first page`,
        ).toBe(destination);
        await expect
            .poll(() => getPreviewArrowsShown(player), {
                message:
                    "The unfinished page should offer the reader no arrows",
            })
            .toEqual({ previous: false, next: false });
        // The page keeps the reader, so go back to the menu by starting the book again.
        if (level > 1) player = await refreshBloomPubPreview(page, player);
    }
    for (;;) {
        const shown = activePreviewPage(player);
        const id = await getActivePreviewPageId(player);
        if (id === menuId) break;
        expect(
            id,
            "Level 1 should end at the menu, not run on into level 2",
        ).not.toBe(destinations[1]);
        await shown.locator(".game-choice-correct").click();
        await pressReadersGameButton(shown.locator(".check-button"));
        await waitUntilButtonWorks(shown.locator(".game-next-button"));
        await followPreviewLink(player, shown.locator(".game-next-button"));
    }
});
