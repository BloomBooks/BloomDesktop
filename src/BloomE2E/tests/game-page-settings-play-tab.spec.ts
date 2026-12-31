// The settings of a game page (BL-17588), made with the Advanced controls of the Game tool and
// played in its Play tab: how many tries the player gets, what Try Again does, whether Show Answer
// is offered, and what a finished page offers. Each test makes its own book with one or two game
// pages, sets them up as an author does, and plays them with the real mouse.

import { expect, test } from "../fixtures/bloomTest";
import {
    activePreviewPage,
    getActivePreviewPageId,
    getPreviewArrowsShown,
    goToPreviewPage,
} from "../helpers/bloomPlayer";
import { addPageAndGetId, goToPage } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    readSavedGamePageSettings,
    setGamePageSettings,
} from "../helpers/gameAdvancedControls";
import {
    dragInPlay,
    expectGameScore,
    expectGameState,
    expectPiecesOnTarget,
    gamePieces,
    gameTarget,
    getPieceIds,
    pressGameButton,
    readPlayMarkupInSavedPage,
    pressReadersGameButton,
} from "../helpers/gamePlay";
import {
    clickGameTab,
    getGameTabShowing,
    goToGamePage,
    makeBookWithGamePage,
} from "../helpers/games";
import {
    getChoiceGameState,
    makeBookWithMultipleChoicePage,
    tapChoice,
    typeChoiceTexts,
    typeQuestion,
} from "../helpers/multipleChoice";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { type Page } from "@playwright/test";

test.use({
    collectionSpec: {
        name: "game-page-settings",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** A kind of game page, and how a player answers it. */
interface IGameKind {
    label: "Drag Images to Targets" | "Multiple Choice with Text";
    /** Give a wrong answer to a page on which nothing has been done. */
    answerWrong: (page: Page) => Promise<void>;
    /** Check that the wrong answer is still on the page, or that the page is as it was at first. */
    expectWrongAnswerKept: (page: Page, kept: boolean) => Promise<void>;
    /** Turn the wrong answer into the right one. */
    correctTheAnswer: (page: Page) => Promise<void>;
}

const gameKinds: IGameKind[] = [
    {
        label: "Drag Images to Targets",
        answerWrong: async (page) => {
            const [first, second] = await getPieceIds(page);
            await dragInPlay(
                page,
                gamePieces(page, first),
                gameTarget(page, second),
            );
            await expectPiecesOnTarget(
                page,
                first,
                second,
                1,
                "An ordinary target should take a piece that belongs elsewhere",
            );
        },
        expectWrongAnswerKept: async (page, kept) => {
            const [first, second] = await getPieceIds(page);
            await expectPiecesOnTarget(
                page,
                first,
                second,
                kept ? 1 : 0,
                kept
                    ? "The piece should have stayed on the target where the player put it"
                    : "The piece should have gone back to where it started",
            );
        },
        correctTheAnswer: async (page) => {
            for (const id of await getPieceIds(page)) {
                await dragInPlay(
                    page,
                    gamePieces(page, id),
                    gameTarget(page, id),
                );
                await expectPiecesOnTarget(
                    page,
                    id,
                    id,
                    1,
                    `The piece ${id} should lie on its own target`,
                );
            }
        },
    },
    {
        label: "Multiple Choice with Text",
        answerWrong: (page) => tapChoice(page, 1),
        expectWrongAnswerKept: async (page, kept) =>
            expect(
                (await getChoiceGameState(page)).selected,
                kept
                    ? "The player's choice should still be selected"
                    : "No choice should be selected",
            ).toEqual(kept ? [1] : []),
        // The template marks its first answer right.
        correctTheAnswer: (page) => tapChoice(page, 0),
    },
];

for (const game of gameKinds) {
    test(`${game.label}: two tries, Try Again keeps the answer, Show Answer is not offered, and Play again gives the tries back`, async ({
        page,
    }) => {
        const settings = {
            allowTriesPerTask: 2,
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
        };
        const book = await makeBookWithGamePage(page, game.label, "portrait");
        await setGamePageSettings(page, settings);

        await clickGameTab(page, "Play");
        await expectGameState(
            page,
            { outcome: "none", buttons: ["Check"] },
            "Before an answer, the page should offer only Check",
        );
        await game.answerWrong(page);
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Try Again"] },
            "The first of two wrong answers should offer Try Again, and not Show Answer",
        );
        await pressGameButton(page, "Try Again");
        await expectGameState(
            page,
            { outcome: "none", buttons: ["Check"] },
            "Try Again should put the page back to playing",
        );
        await game.expectWrongAnswerKept(page, true);

        // The answer is still the wrong one, so this uses up the second try.
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Next", "Play again"] },
            "The last wrong answer should finish the page: Next and Play again in place of Try Again",
        );

        await pressGameButton(page, "Play again");
        await expectGameState(
            page,
            { outcome: "none", buttons: ["Check"] },
            "Play again should start the page over",
        );
        await game.expectWrongAnswerKept(page, false);
        await game.answerWrong(page);
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Try Again"] },
            "After Play again the first wrong answer should leave a try, as it did at first",
        );
        await pressGameButton(page, "Try Again");
        await game.correctTheAnswer(page);
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "right", buttons: ["Next", "Play again"] },
            "A right answer on the last try should finish the page",
        );
        await pressGameButton(page, "Next");
        await expect
            .poll(() => getGameTabShowing(page), {
                message:
                    "Next should end play and leave the author on the page's Start tab, since the Play tab turns no pages",
            })
            .toBe("Start");

        // Leave the page while it is being played, with Next and Play again showing.
        await clickGameTab(page, "Play");
        await game.correctTheAnswer(page);
        await pressGameButton(page, "Check");
        await expectGameState(
            page,
            { outcome: "right", buttons: ["Next", "Play again"] },
            "Sanity check: the page should be finished when the author leaves it",
        );
        await goToPage(page, book.otherPageId);
        expect(
            await readSavedGamePageSettings(
                page,
                book.bookFolder,
                book.gamePageId,
            ),
            "The saved page should have the settings the author made, and no others",
        ).toEqual(settings);
        expect(
            await readPlayMarkupInSavedPage(
                page,
                book.bookFolder,
                book.gamePageId,
            ),
            "The saved page should have nothing on it that playing added",
        ).toEqual([]);
    });
}

for (const game of gameKinds) {
    test(`${game.label}: with no Check button and one try, the first answer is the end`, async ({
        page,
    }) => {
        await makeBookWithGamePage(page, game.label, "portrait");
        await setGamePageSettings(page, {
            showCheckButton: false,
            allowTriesPerTask: 1,
        });
        await clickGameTab(page, "Play");
        await expectGameState(
            page,
            { outcome: "none", buttons: [] },
            "The page should have no Check button",
        );
        await game.answerWrong(page);
        await expectGameState(
            page,
            { outcome: "wrong", buttons: ["Next", "Play again"] },
            "The wrong answer should finish the page at once",
        );
        await pressGameButton(page, "Play again");
        await expectGameState(
            page,
            { outcome: "none", buttons: [] },
            "Play again should start the page over, still without Check",
        );
        await game.correctTheAnswer(page);
        await expectGameState(
            page,
            { outcome: "right", buttons: ["Next", "Play again"] },
            "The page should finish by itself when everything is right",
        );
    });
}

test("A page that sets nothing offers no Next or Play again; once it limits the tries, Show Answer finishes it", async ({
    page,
}) => {
    const game = gameKinds[0];
    await makeBookWithGamePage(page, game.label, "portrait");
    await clickGameTab(page, "Play");
    await game.answerWrong(page);
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "wrong", buttons: ["Try Again", "Show Answer"] },
        "A page with no settings should offer Try Again and Show Answer",
    );
    await pressGameButton(page, "Try Again");
    await game.expectWrongAnswerKept(page, false);
    await game.correctTheAnswer(page);
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "right", buttons: [] },
        "A page with no settings should offer nothing more after a right answer",
    );

    await clickGameTab(page, "Start");
    await setGamePageSettings(page, { allowTriesPerTask: 3 });
    await clickGameTab(page, "Play");
    await game.answerWrong(page);
    await pressGameButton(page, "Check");
    await expectGameState(
        page,
        { outcome: "wrong", buttons: ["Try Again", "Show Answer"] },
        "With tries left, the page should still offer Show Answer",
    );
    await pressGameButton(page, "Show Answer");
    await expectGameState(
        page,
        { outcome: "answer shown", buttons: ["Next", "Play again"] },
        "Show Answer should finish the page, though tries were left",
    );
});

test("A page that keeps the player lets the author leave the Play tab, keeps the reader of the BloomPUB until it is finished, and Next goes to the page chosen", async ({
    page,
}) => {
    // Two pages, so that Next has a chosen page to go to that is not simply the next one.
    const book = await makeBookWithMultipleChoicePage(
        page,
        "Multiple Choice with Text",
    );
    await typeQuestion(page, "This is where Next goes");
    const keepingPageId = await addPageAndGetId(
        page,
        "Multiple Choice with Text",
        "Games",
        "portrait",
    );
    await goToGamePage(page, keepingPageId);
    await typeChoiceTexts(page, ["bird", "dog", "fish", "cow"]);
    await setGamePageSettings(page, {
        keepPlayerOnPageUntilFinished: true,
        goToPageWhenFinished: book.gamePageId,
    });
    await clickGameTab(page, "Play");
    // goToPage fails when Bloom refuses to leave the page.
    await goToPage(page, book.gamePageId);

    await openPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);
    await goToPreviewPage(page, player, keepingPageId);
    await expect
        .poll(() => getPreviewArrowsShown(player), {
            message:
                "The reader should have no arrows to leave the unfinished page with",
        })
        .toEqual({ previous: false, next: false });
    const shown = activePreviewPage(player);
    await shown.locator(".game-choice").nth(0).click();
    await pressReadersGameButton(shown.locator(".check-button"));
    await expect
        .poll(async () => (await getPreviewArrowsShown(player)).previous, {
            message: "The finished page should give the reader the arrows back",
        })
        .toBe(true);
    await pressReadersGameButton(shown.locator(".game-next-button"));
    await expect
        .poll(() => getActivePreviewPageId(player), {
            message: "Next should take the reader to the page the author chose",
        })
        .toBe(book.gamePageId);
});

test("A page that adds to a score shows it in Play, and Play again and leaving Play start it afresh", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Multiple Choice with Text");
    await setGamePageSettings(page, {
        addScoreTo: "quiz",
        allowTriesPerTask: 1,
    });
    await clickGameTab(page, "Play");
    await expectGameScore(
        page,
        { right: 0, played: 0 },
        "The score should start at nothing right of nothing played",
    );
    await tapChoice(page, 1);
    await pressGameButton(page, "Check");
    await expectGameScore(
        page,
        { right: 0, played: 1 },
        "A wrong answer that uses up the tries should count as played, and not as right",
    );
    await pressGameButton(page, "Play again");
    await expectGameScore(
        page,
        { right: 0, played: 0 },
        "Play again should start the score afresh",
    );
    // The template marks its first answer right.
    await tapChoice(page, 0);
    await pressGameButton(page, "Check");
    await expectGameScore(
        page,
        { right: 1, played: 1 },
        "A right answer should add to both numbers",
    );
    await clickGameTab(page, "Start");
    await clickGameTab(page, "Play");
    await expectGameScore(
        page,
        { right: 0, played: 0 },
        "An author who leaves Play and comes back should start with no score",
    );
});

test("Two pages that name the same score show the reader of the BloomPUB one score for both", async ({
    page,
}) => {
    // The Play tab cannot show this: Bloom ends play when the author goes to another page.
    const settings = { addScoreTo: "quiz", allowTriesPerTask: 1 };
    const book = await makeBookWithMultipleChoicePage(
        page,
        "Multiple Choice with Text",
    );
    await typeChoiceTexts(page, ["bird", "dog", "fish", "cow"]);
    await setGamePageSettings(page, settings);
    const secondPageId = await addPageAndGetId(
        page,
        "Multiple Choice with Text",
        "Games",
        "portrait",
    );
    await goToGamePage(page, secondPageId);
    await typeChoiceTexts(page, ["one", "two", "three", "four"]);
    await setGamePageSettings(page, settings);

    await openPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);
    const shown = activePreviewPage(player);
    await goToPreviewPage(page, player, book.gamePageId);
    await shown.locator(".game-choice").nth(0).click();
    await pressReadersGameButton(shown.locator(".check-button"));
    await expectGameScore(
        player,
        { right: 1, played: 1 },
        "The first page should show its own right answer",
    );
    await goToPreviewPage(page, player, secondPageId);
    await expectGameScore(
        player,
        { right: 1, played: 1 },
        "The second page should show the score that the first one earned",
    );
    await shown.locator(".game-choice").nth(1).click();
    await pressReadersGameButton(shown.locator(".check-button"));
    await expectGameScore(
        player,
        { right: 1, played: 2 },
        "The wrong answer on the second page should add to the same score",
    );
});
