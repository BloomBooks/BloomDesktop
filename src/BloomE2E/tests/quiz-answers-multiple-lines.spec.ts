// An answer of a Comprehension Quiz page that runs to several lines grows to hold all of them, in
// the Edit tab and in the BloomPUB preview, and pushes the answers below it down (BL-9952: such an
// answer used to keep the height of one line, so the BloomPUB preview chopped its lines off).
//
// The test types a short answer and then one long enough to take several lines above it, and
// checks the long answer in the Edit tab and in the preview, which is Bloom Player itself: every
// line of it is in sight, from the first to the last, it has no scroll bar, the answer after it
// starts below its last line, and, in the Edit tab, Bloom's overflow check finds nothing on the
// page.
//
// Neither place says when it has finished deciding about a scroll bar, so the test checks what
// both decide by. Both use bloom-player's addScrollbarsToPage (src/shared/scrolling.ts there; the
// Edit tab calls it when it rebuilds a page's scroll bars after an overflow check), which gives a
// box a scroll bar only when the box's first or last paragraph is not wholly inside it. So a box
// whose every line is in sight gets none, however late its page's scroll bars are rebuilt. The
// scroll bar is still looked for, once.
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
import { slowed } from "../fixtures/slowMode";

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
 * Expect the long answer, `answer`, to show every one of its lines with no scroll bar beside it,
 * and the short answer, `next`, to start below its last line. `where` names the place, for the
 * messages.
 */
async function expectLongAnswerShowsAll(
    answer: Locator,
    next: Locator,
    where: string,
): Promise<void> {
    const layout = await getAnswerLayout(answer, next);
    expect(
        layout.lines,
        `test setup: in ${where}, the long answer should run to at least ${kMinLines} lines`,
    ).toBeGreaterThanOrEqual(kMinLines);
    expect(
        layout.linesInSight,
        `In ${where}, all ${layout.lines} lines of the long answer should be in sight (BL-9952)`,
    ).toBe(layout.lines);
    expect(
        layout.nextTop,
        `In ${where}, the answer after the long one should start below the long answer's last line`,
    ).toBeGreaterThanOrEqual(layout.textBottom - 1);
    expect(
        (await getScrollBarOf(answer)).showing,
        `In ${where}, the long answer should have no scroll bar`,
    ).toBe(false);
}

/**
 * Have Bloom check the quiz page for overflow from the long answer, `answer`, and wait until a
 * check of the whole page has run and found nothing overflowing. Fails, naming the boxes Bloom
 * marked, if the page stays marked as overflowing.
 *
 * Bloom checks a box 100 ms after a key other than an arrow or a paging key comes up in it, then
 * checks every box on the page, and marks the page `pageOverflows` or takes that mark off
 * (OverflowChecker.AdjustSizeOrMarkOverflow, CheckPageAncestorOverflow, UpdatePageOverflow). So
 * this puts the mark on the page and presses Shift, which types nothing, in the long answer. Only
 * that check takes the mark off, and only when no box on the page is marked, so its going says
 * both that a check ran after the answers were typed and what it found. (helpers/arithmeticPages.ts
 * expectBloomFindsNoOverflowOnPage does the same from an Arithmetic page's heading.)
 */
async function expectBloomFindsNoOverflow(
    page: Page,
    answer: Locator,
): Promise<void> {
    const kMark = "pageOverflows";
    await answer.click();
    await expect(
        answer,
        "The long answer does not have the focus, so Shift would go elsewhere.",
    ).toBeFocused({ timeout: slowed(15000) });
    await page.keyboard.down("Shift");
    await answer.evaluate(
        (a, mark) => a.closest(".bloom-page")!.classList.add(mark),
        kMark,
    );
    await page.keyboard.up("Shift");
    await expect
        .poll(
            () =>
                answer.evaluate((a, mark) => {
                    const p = a.closest(".bloom-page")!;
                    return {
                        pageMarkedOverflowing: p.classList.contains(mark),
                        boxesMarkedOverflowing: Array.from(
                            p.querySelectorAll(
                                ".overflow, .thisOverflowingParent",
                            ),
                        ).map((box) => box.className),
                    };
                }, kMark),
            {
                timeout: slowed(15000),
                message:
                    "Bloom never found the quiz page free of overflow after Shift was pressed in the long answer (BL-9952).",
            },
        )
        .toEqual({ pageMarkedOverflowing: false, boxesMarkedOverflowing: [] });
}

test("A quiz answer of several lines shows all of them, in the Edit tab and the BloomPUB preview [Test Case ID 532]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));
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
            // With real key presses, as a person types, so the box grows as Bloom sees it grow.
            await retypeGroupWithKeys(page, kAnswerGroup, LANG, LONG_ANSWER, 0);
        },
    );

    await step(
        "In the Edit tab, the long answer grows to show all its lines, and nothing is marked as overflowing",
        async () => {
            const answers = editablePageFrame(page)
                .locator(kAnswerGroup)
                .locator(`.bloom-editable[lang="${LANG}"]`);
            await expect(answers.nth(1)).toHaveText(SHORT_ANSWER, {
                useInnerText: true,
            });
            await expectBloomFindsNoOverflow(page, answers.nth(0));
            await expectLongAnswerShowsAll(
                answers.nth(0),
                answers.nth(1),
                "the Edit tab",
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
            ).toBeVisible({ timeout: slowed(30000) });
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
