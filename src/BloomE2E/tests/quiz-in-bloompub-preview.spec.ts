// A comprehension quiz answers a reader in the BloomPUB preview as it does in Bloom Reader. Bloom
// Player's SimpleCheckboxQuiz (in the bloom-player repository) starts with no answer checked; a
// click on a wrong answer marks it wasSelectedAtOnePoint, which the player's stylesheet and the
// book's simpleComprehensionQuiz.less both dim, and plays
// the wrong-answer sound; a click on the correct answer checks its box and plays the
// right-answer sound.
//
// Automates the manual test "Quiz In BloomPUB Preview" (Test Case ID 527).
//
// The book has one comprehension quiz page with a question and three answers, the last marked
// correct in the Edit tab. The test opens the BloomPUB preview, turns to the quiz page with the
// player's Next arrow as a reader does, and answers it: first a wrong answer, then the correct one.

import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    activePreviewPage,
    clickPreviewQuizAnswer,
    expectPreviewSoundsPlayed,
    goToPreviewPage,
    startRecordingPreviewSounds,
} from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { realClick } from "../helpers/realClick";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "quiz-in-bloompub-preview",
        languages: ["en"],
        // Without a subscription the BloomPUB leaves quiz pages out.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
const QUESTION = "Where did the cat sleep?";
const ANSWERS = ["On the roof", "Under the bed", "In the basket"];
const CORRECT_INDEX = 2;

function groupWithStyle(style: string): string {
    // The template gives the group the style's class, and Bloom moves it onto the group's boxes.
    return `.bloom-translationGroup:is(.${style}, :has(> .${style}))`;
}

/** On the quiz page being shown, type the question and answers, and tick the correct answer. */
async function fillQuizPage(page: Page): Promise<void> {
    await typeInGroup(
        page,
        groupWithStyle("QuizQuestion-style"),
        LANG,
        QUESTION,
    );
    for (const [index, answer] of ANSWERS.entries())
        await typeInGroup(
            page,
            groupWithStyle("QuizAnswer-style"),
            LANG,
            answer,
            index,
        );
    const choice = editablePageFrame(page)
        .locator(".checkbox-and-textbox-choice")
        .nth(CORRECT_INDEX);
    await realClick(choice.locator("input.styled-check-box"));
    await expect(
        choice,
        "The last answer should be marked as the correct one",
    ).toHaveClass(/\bcorrect-answer\b/);
    await waitForSnapshotStreamIdle(page);
}

/** The answers that Bloom Player shows on the quiz page it is showing: the ones with text. */
function previewAnswers(player: Frame): Locator {
    return activePreviewPage(player).locator(
        ".checkbox-and-textbox-choice:not(.empty)",
    );
}

/** For each answer shown, in order, its text and whether its check box is checked. */
async function getAnswerStates(
    player: Frame,
): Promise<{ text: string; checked: boolean; opacity: number }[]> {
    return previewAnswers(player).evaluateAll((choices) =>
        choices.map((choice) => {
            // SimpleCheckboxQuiz keeps the choice's state in its first child, the check box.
            const box = choice.firstElementChild as HTMLInputElement | null;
            const shownText = Array.from(
                choice.querySelectorAll<HTMLElement>(".bloom-editable"),
            ).find((e) => e.offsetParent !== null);
            return {
                text: shownText?.innerText.trim() ?? "",
                checked: !!box?.checked,
                opacity: Number(getComputedStyle(choice).opacity),
            };
        }),
    );
}

test("A comprehension quiz in the BloomPUB preview answers clicks with dimming, a check and sounds [Test Case ID 527]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;
    let quiz = "";

    await step(
        "Make a book with a comprehension quiz whose last answer is correct",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            quiz = await addPageAndGetId(page, "Comprehension Quiz");
            await goToPage(page, quiz);
            await fillQuizPage(page);
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
        },
    );

    let player!: Frame;
    await step(
        "In the BloomPUB preview, go to the quiz page: no answer is checked",
        async () => {
            await switchTab(page, "publish");
            await openPublishDestination(page, "BloomPUB");
            player = await showBloomPubPreview(page);
            await goToPreviewPage(page, player, quiz);
            await expect(
                activePreviewPage(player).getByText(QUESTION),
                "The preview's quiz page does not show the question",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect
                .poll(
                    async () =>
                        (await getAnswerStates(player)).map((a) => a.text),
                    {
                        timeout: slowed(30000),
                        message:
                            "The preview's quiz page does not show the three answers",
                    },
                )
                .toEqual(ANSWERS);
            expect(
                (await getAnswerStates(player)).map((a) => a.checked),
                "No answer should be checked before the reader answers",
            ).toEqual([false, false, false]);
            await startRecordingPreviewSounds(player);
        },
    );

    await step(
        "Click a wrong answer: it is dimmed, stays unchecked, and the wrong-answer sound plays",
        async () => {
            await clickPreviewQuizAnswer(player, false, 0);
            await expectPreviewSoundsPlayed(
                player,
                ["wrong_answer.mp3"],
                "A wrong answer should play the wrong-answer sound",
            );
            const states = await getAnswerStates(player);
            expect(
                states[0].checked,
                "A wrong answer should not get checked",
            ).toBe(false);
            expect(
                states[0].opacity,
                `The wrong answer that was clicked should be dimmed, below the answer not yet tried (${states[1].opacity})`,
            ).toBeLessThan(states[1].opacity);
            expect(
                states[CORRECT_INDEX].checked,
                "Clicking a wrong answer should not check the correct one",
            ).toBe(false);
        },
    );

    await step(
        "Click the correct answer: its box is checked, and the right-answer sound plays",
        async () => {
            await clickPreviewQuizAnswer(player, true, 0);
            await expectPreviewSoundsPlayed(
                player,
                ["wrong_answer.mp3", "right_answer.mp3"],
                "The correct answer should play the right-answer sound after the wrong-answer one",
            );
            await expect
                .poll(
                    async () =>
                        (await getAnswerStates(player)).map((a) => a.checked),
                    {
                        timeout: slowed(5000),
                        message: "Only the correct answer should be checked",
                    },
                )
                .toEqual([false, false, true]);
            const states = await getAnswerStates(player);
            expect(
                states[CORRECT_INDEX].opacity,
                "The correct answer should not be dimmed",
            ).toBe(1);
        },
    );
});
