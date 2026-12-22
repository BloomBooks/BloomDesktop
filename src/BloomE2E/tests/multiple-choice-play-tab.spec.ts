// The Game tool's multiple-choice pages (BL-17472), set up in the Edit tab and played in its Play
// tab, which plays them with bloom-player's own code, as a reader of the published book gets them.
// Each test adds one page from the Games template, fills it in and marks its right answer(s) as an
// author does, and then plays it with the real mouse: a wrong answer, Try Again, Show Answer and the
// right answer, with one answer or several.
//
// helpers/multipleChoice.ts describes the pages and how they are played.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame, goToPage } from "../helpers/bookMaking";
import {
    canvasElement,
    clickCanvasElementMenuItem,
    getCanvasElementPlacement,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { dragInPlay, pressGameButton } from "../helpers/gamePlay";
import { clickGameTab, dragGamePaletteItemOntoPage } from "../helpers/games";
import { chooseImageFile } from "../helpers/images";
import {
    chooseChoiceMode,
    chooseChoicePictures,
    choosePictureToMatch,
    clickRightAnswerControl,
    expectChoiceGameState,
    getRightChoices,
    makeBookWithMultipleChoicePage,
    readSavedChoices,
    tapChoice,
    typeChoiceTexts,
    typeQuestion,
    typeWordToMatch,
} from "../helpers/multipleChoice";

test.use({
    collectionSpec: {
        name: "multiple-choice-play-tab",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);
const BIRD = Path.join(IMAGES, "bird.png");
const SQUARE = Path.join(IMAGES, "blue-square.png");
const HOUSE = Path.join(IMAGES, "house-landscape.png");

test("Multiple Choice with Text: the answer marked right is the one Play accepts, Try Again starts over, and the saved page keeps no selection", async ({
    page,
}) => {
    const book = await makeBookWithMultipleChoicePage(
        page,
        "Multiple Choice with Text",
    );
    await typeQuestion(page, "Which one can fly?");
    await typeChoiceTexts(page, ["dog", "fish", "bird", "cow"]);
    expect(
        await getRightChoices(page),
        "Sanity check: the template should start with its first answer marked right",
    ).toEqual([0]);
    await clickRightAnswerControl(page, 2);
    expect(
        await getRightChoices(page),
        "Marking the third answer right should leave it the only right answer of a one-answer page",
    ).toEqual([2]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 1);
    await tapChoice(page, 0);
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "none", feedback: [] },
        "Tapping a second answer should select it in place of the first",
    );
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "wrong", feedback: ["wrong"] },
        "Checking a wrong answer should show the Wrong feedback",
    );
    // Once the answer is checked, the choices wait for Try Again.
    await tapChoice(page, 3);
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "wrong", feedback: ["wrong"] },
        "A tap after Check should not change the answer",
    );
    await pressGameButton(page, "Try Again");
    await expectChoiceGameState(
        page,
        { selected: [], outcome: "none", feedback: [] },
        "Try Again should clear the answer and the feedback",
    );
    await tapChoice(page, 2);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [2], outcome: "right", feedback: ["correct"] },
        "Checking the answer marked right should show the Correct feedback",
    );

    // Leaving the page saves it.
    await goToPage(page, book.otherPageId);
    expect(
        await readSavedChoices(page, book.bookFolder, book.gamePageId),
        "The saved page should have the author's answers, the third marked right, and no selection from Play",
    ).toEqual([
        { text: "dog", right: false, selected: false },
        { text: "fish", right: false, selected: false },
        { text: "bird", right: true, selected: false },
        { text: "cow", right: false, selected: false },
    ]);
});

test("Multiple Choice with Pictures: after a wrong picture, Show Answer selects the picture marked right", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Multiple Choice with Pictures");
    await typeQuestion(page, "Which one is a house?");
    await chooseChoicePictures(page, [BIRD, SQUARE, HOUSE, BIRD]);
    await clickRightAnswerControl(page, 2);
    expect(
        await getRightChoices(page),
        "Marking the third picture right should leave it the only right answer",
    ).toEqual([2]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 1);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [1], outcome: "wrong", feedback: ["wrong"] },
        "Checking a wrong picture should show the Wrong feedback",
    );
    await pressGameButton(page, "Show Answer");
    await expectChoiceGameState(
        page,
        { selected: [2], outcome: "answer shown", feedback: [] },
        "Show Answer should select the picture marked right, and only it",
    );
});

test("One or more answers: Play accepts the answer only when every right choice and no wrong one is selected", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Multiple Choice with Pictures");
    await chooseChoicePictures(page, [BIRD, HOUSE, SQUARE, HOUSE]);
    await chooseChoiceMode(page, "multiple");
    await clickRightAnswerControl(page, 3);
    expect(
        await getRightChoices(page),
        "With one or more answers, marking a second picture right should keep the first one right",
    ).toEqual([0, 3]);
    // The template's right answer is the first picture; the test wants the two houses.
    await clickRightAnswerControl(page, 0);
    await clickRightAnswerControl(page, 1);
    expect(
        await getRightChoices(page),
        "Sanity check: the two houses should be the right answers",
    ).toEqual([1, 3]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 1);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [1], outcome: "wrong", feedback: ["wrong"] },
        "Checking only one of the two right pictures should be wrong",
    );
    await pressGameButton(page, "Try Again");
    await tapChoice(page, 1);
    await tapChoice(page, 2);
    await tapChoice(page, 3);
    await tapChoice(page, 2);
    await expectChoiceGameState(
        page,
        { selected: [1, 3], outcome: "none", feedback: [] },
        "With one or more answers, each tap should select or deselect only that picture",
    );
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [1, 3], outcome: "right", feedback: ["correct"] },
        "Checking both right pictures and nothing else should show the Correct feedback",
    );
});

test("One or more answers with checkboxes: the answers checked in Start are the ones Show Answer selects", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Multiple Choice with Text");
    await typeQuestion(page, "Which ones can fly?");
    await typeChoiceTexts(page, ["bird", "dog", "bee", "cow"]);
    await chooseChoiceMode(page, "multiple");
    await clickRightAnswerControl(page, 2);
    expect(
        await getRightChoices(page),
        "Checking the third answer's checkbox should add it to the right answers",
    ).toEqual([0, 2]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 0);
    await tapChoice(page, 1);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [0, 1], outcome: "wrong", feedback: ["wrong"] },
        "Checking a right answer together with a wrong one should be wrong",
    );
    await pressGameButton(page, "Show Answer");
    await expectChoiceGameState(
        page,
        { selected: [0, 2], outcome: "answer shown", feedback: [] },
        "Show Answer should select both right answers and nothing else",
    );
});

test("Choose Word from Image: with a picture and words, Play accepts the word marked right and not another", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Choose Word from Image");
    await choosePictureToMatch(page, BIRD);
    await typeChoiceTexts(page, ["house", "bird", "tree"]);
    await clickRightAnswerControl(page, 1);
    expect(
        await getRightChoices(page),
        "Marking the second word right should leave it the only right answer",
    ).toEqual([1]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 0);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "wrong", feedback: ["wrong"] },
        "Checking a word not marked right should show the Wrong feedback",
    );
    await pressGameButton(page, "Try Again");
    await tapChoice(page, 1);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [1], outcome: "right", feedback: ["correct"] },
        "Checking the word marked right should show the Correct feedback",
    );
});

test("Choose Image from Word: with a word and pictures, Play accepts the picture marked right and not another", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Choose Image from Word");
    await typeWordToMatch(page, "house");
    await chooseChoicePictures(page, [BIRD, SQUARE, HOUSE]);
    await clickRightAnswerControl(page, 2);
    expect(
        await getRightChoices(page),
        "Marking the third picture right should leave it the only right answer",
    ).toEqual([2]);

    await clickGameTab(page, "Play");
    await tapChoice(page, 0);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "wrong", feedback: ["wrong"] },
        "Checking a picture not marked right should show the Wrong feedback",
    );
    await pressGameButton(page, "Try Again");
    await tapChoice(page, 2);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [2], outcome: "right", feedback: ["correct"] },
        "Checking the picture marked right should show the Correct feedback",
    );
});

test("A picture marked as one the player can move stays where it is dropped, and is no part of the answer", async ({
    page,
}) => {
    await makeBookWithMultipleChoicePage(page, "Multiple Choice with Pictures");
    await chooseChoicePictures(page, [BIRD, HOUSE, BIRD, HOUSE]);
    const index = await dragGamePaletteItemOntoPage(page, "image", {
        xFraction: 0.75,
        yFraction: 0.6,
    });
    await chooseImageFile(page, SQUARE, canvasElement(page, index));
    await expect(
        canvasElement(page, index),
        "Sanity check: a picture added to the page should start as an answer choice",
    ).toHaveClass(/game-choice/);
    await selectCanvasElementAt(canvasElement(page, index), "the new picture");
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.GameTool.PlayerCanMove",
    );
    const movable = editablePageFrame(page).locator(
        ".bloom-page [data-draggable-id]",
    );
    await expect(
        movable,
        '"The player can move this" should mark the picture, and only it',
    ).toHaveCount(1);

    await clickGameTab(page, "Play");
    const start = await getCanvasElementPlacement(movable);
    // The bottom left of the page, where there is nothing.
    await dragInPlay(
        page,
        movable,
        editablePageFrame(page).locator(".bloom-page .bloom-canvas").first(),
        { xFraction: 0.25, yFraction: 0.85 },
    );
    const dropped = await getCanvasElementPlacement(movable);
    expect(dropped, "The picture should stay where it was dropped").not.toEqual(
        start,
    );
    // The template's right answer is the first choice.
    await tapChoice(page, 0);
    await pressGameButton(page, "Check");
    await expectChoiceGameState(
        page,
        { selected: [0], outcome: "right", feedback: ["correct"] },
        "Moving the picture should make no difference to the answer",
    );
    expect(
        await getCanvasElementPlacement(movable),
        "The picture should still show where it was dropped",
    ).toEqual(dropped);
    await clickGameTab(page, "Start");
    await expect
        .poll(() => getCanvasElementPlacement(movable), {
            message:
                "Back in Start, the picture should be where the author put it",
        })
        .toEqual(start);
});
