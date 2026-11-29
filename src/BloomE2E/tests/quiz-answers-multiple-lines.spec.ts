// An answer of a Comprehension Quiz page that runs to several lines grows to hold all of them, in
// the Edit tab and in the BloomPUB preview, and pushes the answers below it down (BL-9952: such an
// answer used to keep the height of one line, so the BloomPUB preview chopped its lines off).
//
// The test types a short answer and then, last, one long enough to take several lines above it,
// and checks the long answer in the Edit tab and in the preview, which is Bloom Player itself:
// every line of it is in sight, from the first to the last, it has no scroll bar, the answer after
// it starts below its last line, and, in the Edit tab, Bloom does not mark it as overflowing.
//
// Automates the manual test "Quiz Answers Multiple Lines" (Test Case ID 532).

import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { activePreviewPage } from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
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
    getScrollBarOf,
    retypeGroupWithKeys,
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
 * How long the long answer is watched for a scroll bar or an overflow mark after it was typed or
 * shown. The Edit tab checks a box 100 ms after a key is released in it and rebuilds the page's
 * scroll bars 200 ms after a check that changed something; Bloom Player gives a box its scroll
 * bar when it shows the page. This is several times as long as either.
 */
const kWatchMs = 2000;
const kWatchEveryMs = 100;

/** What the test reads of the long answer, on the screen, at one moment. */
interface IAnswerLayout {
    /** How many lines its text takes. */
    lines: number;
    /** How many of them are wholly in sight, neither cut off at the top nor at the bottom. */
    linesInSight: number;
    /** The bottom of its last line, down the screen, in pixels. */
    textBottom: number;
    /** The top of the next answer's box, down the screen, in pixels. */
    nextTop: number;
}

/**
 * Where the lines of `answer` are, and which of them are in sight: inside the box and inside each
 * element around it, up to its page, that does not let what overflows it show. And where the
 * next answer, `next`, starts.
 */
async function getAnswerLayout(
    answer: Locator,
    next: Locator,
): Promise<IAnswerLayout> {
    const nextTop = await next.evaluate(
        (element) => element.getBoundingClientRect().top,
    );
    const layout = await answer.evaluate((element) => {
        const e = element as HTMLElement;
        // Lines are compared on screen, so the line height is scaled as the box is drawn.
        const scale = e.getBoundingClientRect().height / e.offsetHeight;
        const halfLine =
            (parseFloat(
                getComputedStyle(e.querySelector("p") ?? e).lineHeight,
            ) *
                scale) /
            2;
        let shownTop = e.getBoundingClientRect().top;
        let shownBottom = e.getBoundingClientRect().bottom;
        for (
            let a: HTMLElement | null = e.parentElement;
            a;
            a = a.parentElement
        ) {
            if (getComputedStyle(a).overflowY !== "visible") {
                const r = a.getBoundingClientRect();
                shownTop = Math.max(shownTop, r.top);
                shownBottom = Math.min(shownBottom, r.bottom);
            }
            if (a.classList.contains("bloom-page")) break;
        }
        // Each line by its middle. A text range's rectangles are the font's content area, which
        // is not the line box: it may reach above or below the line box by however much the
        // font's height differs from the line height. But the browser centres it on the line box,
        // so the two share a middle, and the line box reaches half a line height either side.
        const middles = new Set<number>();
        const walker = e.ownerDocument.createTreeWalker(
            e,
            NodeFilter.SHOW_TEXT,
        );
        const range = e.ownerDocument.createRange();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim()) continue;
            range.selectNodeContents(n);
            for (const r of Array.from(range.getClientRects()))
                middles.add(Math.round(r.top + r.height / 2));
        }
        const all = Array.from(middles);
        return {
            lines: all.length,
            linesInSight: all.filter(
                (middle) =>
                    middle - halfLine >= shownTop - 1 &&
                    middle + halfLine <= shownBottom + 1,
            ).length,
            textBottom: Math.max(...all) + halfLine,
        };
    });
    return { ...layout, nextTop };
}

/**
 * Watch the long answer, `answer`, for kWatchMs, and expect it, at every look, to show every one
 * of its lines with no scroll bar beside it, and the short answer, `next`, to start below its last
 * line. In the Edit tab (`page` given), expect Bloom not to mark it as overflowing either. `where`
 * names the place, for the messages.
 */
async function expectLongAnswerShowsAll(
    answer: Locator,
    next: Locator,
    where: string,
    page?: Page,
): Promise<void> {
    for (let watched = 0; watched <= kWatchMs; watched += kWatchEveryMs) {
        const layout = await getAnswerLayout(answer, next);
        expect(
            layout.lines,
            `test setup: in ${where}, the long answer should run to at least ${kMinLines} lines`,
        ).toBeGreaterThanOrEqual(kMinLines);
        expect(
            layout.linesInSight,
            `In ${where}, all ${layout.lines} lines of the long answer should be in sight (BL-9952), ${watched} ms after it was shown`,
        ).toBe(layout.lines);
        expect(
            layout.nextTop,
            `In ${where}, the answer after the long one should start below the long answer's last line`,
        ).toBeGreaterThanOrEqual(layout.textBottom - 1);
        expect(
            (await getScrollBarOf(answer)).showing,
            `In ${where}, the long answer should have no scroll bar, ${watched} ms after it was shown`,
        ).toBe(false);
        if (page)
            expect(
                await answer.getAttribute("class"),
                `The Edit tab should not mark the long answer as overflowing (BL-9952), ${watched} ms after it was typed`,
            ).not.toMatch(/\b(overflow|thisOverflowingParent)\b/);
        await (page ?? answer.page()).waitForTimeout(kWatchEveryMs);
    }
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
        "Make a book with a Comprehension Quiz page, with a short second answer and then a long first one",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            quizPageId = await addPageAndGetId(page, kQuizPageLabel);
            await goToPage(page, quizPageId);
            await typeInGroup(page, kQuestionGroup, LANG, QUESTION);
            await typeInGroup(page, kAnswerGroup, LANG, SHORT_ANSWER, 1);
            // Typed last, and with real key presses: Bloom checks a box for overflow when a
            // key other than an arrow or a paging key is released in it, so its last check of the
            // long answer is with all of its text and the short answer below it.
            await retypeGroupWithKeys(page, kAnswerGroup, LANG, LONG_ANSWER, 0);
        },
    );

    await step(
        "In the Edit tab, the long answer grows to show all its lines, and is not marked as overflowing",
        async () => {
            const answers = editablePageFrame(page)
                .locator(kAnswerGroup)
                .locator(`.bloom-editable[lang="${LANG}"]`);
            await expect(answers.nth(1)).toHaveText(SHORT_ANSWER, {
                useInnerText: true,
            });
            await expectLongAnswerShowsAll(
                answers.nth(0),
                answers.nth(1),
                "the Edit tab",
                page,
            );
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
