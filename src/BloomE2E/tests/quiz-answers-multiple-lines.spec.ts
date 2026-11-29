// An answer of a Comprehension Quiz page that runs to several lines grows to hold all of them, in
// the Edit tab and in the BloomPUB preview, and pushes the answers below it down (BL-9952: such an
// answer used to keep the height of one line, so the BloomPUB preview chopped its lines off).
//
// The test types one answer long enough to take several lines and a short one after it, then
// checks the long answer in the Edit tab and in the preview, which is Bloom Player itself: every
// line of it is in sight, it has no scroll bar, the answer after it starts below its last line,
// and, in the Edit tab, Bloom does not mark it as overflowing.
//
// Automates the manual test "Quiz Answers Multiple Lines" (Test Case ID 532).

import type { Frame, Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { activePreviewPage } from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
    clickInGroup,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getPreviewTextBox,
    openPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import {
    getLinesShownOf,
    retypeGroupWithKeys,
    waitForScrollBarOf,
} from "../helpers/textBoxScrollBars";
import { setUiStateViaApi } from "../helpers/uiLanguage";

test.use({
    collectionSpec: {
        name: "quiz-answers-multiple-lines",
        languages: ["en"],
        // The Comprehension Quiz is a game, and games need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
/** The Add Page label of the comprehension quiz page. */
const kQuizPageLabel = "Comprehension Quiz";
// The template gives the group the style's class, and Bloom moves it onto the group's boxes.
const kQuestionGroup =
    ".bloom-translationGroup:is(.QuizQuestion-style, :has(> .QuizQuestion-style))";
const kAnswerGroup =
    ".bloom-translationGroup:is(.QuizAnswer-style, :has(> .QuizAnswer-style))";
const QUESTION = "What did the goat find at the top of the hill?";
/** Long enough to take several lines on an A5 page, in the Edit tab and in the preview. */
const LONG_ANSWER =
    "She found a small wooden house with a red door, a garden full of cabbages and carrots, an old farmer asleep in the sun, and a well of cold clear water that she drank from until she was full.";
const LONG_ANSWER_START = "She found a small wooden house";
const SHORT_ANSWER = "Nothing at all";
/** The fewest lines the long answer must take for the test to say anything about several lines. */
const kMinLines = 3;

/**
 * Where an answer's text ends and where the next answer's box starts, down the screen, in pixels:
 * the bottom of the last line of `answer`'s text, and the top of `next`'s box.
 */
async function getAnswerBottomAndNextTop(
    answer: Locator,
    next: Locator,
): Promise<{ textBottom: number; nextTop: number }> {
    const textBottom = await answer.evaluate((element) => {
        let bottom = -Infinity;
        const walker = element.ownerDocument.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
        );
        const range = element.ownerDocument.createRange();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim()) continue;
            range.selectNodeContents(n);
            for (const r of Array.from(range.getClientRects()))
                bottom = Math.max(bottom, r.bottom);
        }
        return bottom;
    });
    const nextTop = await next.evaluate(
        (element) => element.getBoundingClientRect().top,
    );
    return { textBottom, nextTop };
}

/**
 * Expect the long answer, `answer`, to show every one of its lines, with no scroll bar, and the
 * short answer, `next`, to start below its last line. `where` names the place, for the messages.
 */
async function expectLongAnswerShowsAll(
    answer: Locator,
    next: Locator,
    where: string,
): Promise<void> {
    const lines = await getLinesShownOf(answer);
    expect(
        lines.lines,
        `test setup: in ${where}, the long answer should run to at least ${kMinLines} lines`,
    ).toBeGreaterThanOrEqual(kMinLines);
    expect(
        lines.linesShown,
        `In ${where}, all ${lines.lines} lines of the long answer should be in sight (BL-9952)`,
    ).toBe(lines.lines);
    await waitForScrollBarOf(answer, false, `In ${where}, the long answer`);
    const { textBottom, nextTop } = await getAnswerBottomAndNextTop(
        answer,
        next,
    );
    expect(
        nextTop,
        `In ${where}, the answer after the long one should start below the long answer's last line`,
    ).toBeGreaterThanOrEqual(textBottom - 1);
}

test("A quiz answer of several lines shows all of them, in the Edit tab and the BloomPUB preview [Test Case ID 532]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(420000);
    // The Publish screen and its BloomPUB destination are found by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    let quizPageId = "";

    await step(
        "Make a book with a Comprehension Quiz page, with a long answer and a short one after it",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            quizPageId = await addPageAndGetId(page, kQuizPageLabel);
            await goToPage(page, quizPageId);
            await typeInGroup(page, kQuestionGroup, LANG, QUESTION);
            // Typed with real key presses, because Bloom checks a box for overflow when a key is
            // released.
            await retypeGroupWithKeys(page, kAnswerGroup, LANG, LONG_ANSWER, 0);
            await retypeGroupWithKeys(
                page,
                kAnswerGroup,
                LANG,
                SHORT_ANSWER,
                1,
            );
            // Back in the long answer, as a person checks what they typed, so Bloom checks it
            // again with the short answer below it.
            await clickInGroup(page, kAnswerGroup, LANG, 0);
            await page.keyboard.press("End");
        },
    );

    await step(
        "In the Edit tab, the long answer grows to show all its lines, and is not marked as overflowing",
        async () => {
            const answers = editablePageFrame(page)
                .locator(kAnswerGroup)
                .locator(`.bloom-editable[lang="${LANG}"]`);
            const longAnswer = answers.nth(0);
            await expect(longAnswer).toHaveText(LONG_ANSWER, {
                useInnerText: true,
            });
            await expectLongAnswerShowsAll(
                longAnswer,
                answers.nth(1),
                "the Edit tab",
            );
            // Bloom checks a box a second after a key is released; give it time to mark one.
            await page.waitForTimeout(2000);
            await expect(
                longAnswer,
                "The Edit tab should not mark the long answer as overflowing (BL-9952)",
            ).not.toHaveClass(/\b(overflow|thisOverflowingParent)\b/);
        },
    );

    await step(
        "In the BloomPUB preview, the long answer shows all its lines",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const player: Frame = await showBloomPubPreview(page);
            await showPreviewPage(player, quizPageId);
            const quizPage = activePreviewPage(player);
            const longAnswer = getPreviewTextBox(quizPage, LONG_ANSWER_START);
            const shortAnswer = getPreviewTextBox(quizPage, SHORT_ANSWER);
            await expect(
                longAnswer,
                "The preview's quiz page should show the long answer",
            ).toBeVisible({ timeout: 30000 });
            await expect(longAnswer).toHaveText(LONG_ANSWER, {
                useInnerText: true,
            });
            await expect(shortAnswer).toBeVisible();
            await expectLongAnswerShowsAll(
                longAnswer,
                shortAnswer,
                "the BloomPUB preview",
            );
        },
    );
});
