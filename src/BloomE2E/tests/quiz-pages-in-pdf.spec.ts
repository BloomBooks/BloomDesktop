// A Comprehension Quiz page goes into the book's PDF, and its answers' check boxes are all empty
// there, the correct answer's too: a printed quiz must not give the answer away. Automates the
// manual test "Quiz Pages In PDF" [Test Case ID 523].
//
// The test makes a book with a quiz page, types a question and three answers, and ticks the middle
// answer as the correct one, so that the Edit tab shows its box ticked. It then makes the Simple
// PDF and reads the quiz page's drawing from the PDF file itself (pdfPrint.ts): the page is there
// with its header, question and answers, and beside each answer the PDF draws the box as a white
// square with a dark outline, and nothing inside it. A ticked box would have its tick drawn as
// dark fills inside that white square; that is how the PDF draws a box whose check box is saved
// as checked.
//
// Not done: the case's note to turn on Performance Measuring and watch it while testing. That is
// something for the tester to keep an eye on, not a check of the PDF.

import { expect, test } from "../fixtures/bloomTest";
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
    choosePdfMode,
    getPdfPreviewPageCount,
    getPdfPreviewPageDrawing,
    type IPdfBox,
    type IPdfFill,
    type IPdfTextRun,
} from "../helpers/pdfPrint";
import { realClick } from "../helpers/realClick";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "quiz-pages-in-pdf",
        languages: ["en"],
        // The Comprehension Quiz is a game, and games need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
/** The Add Page label of the comprehension quiz page. */
const kQuizPageLabel = "Comprehension Quiz";
/** The header the quiz page starts with. */
const kHeader = "Check Your Understanding";
const QUESTION = "Where did the goat go?";
const ANSWERS = ["To the river", "Up the mountain", "Into the barn"];
/** The answer ticked as correct: not the first, so that the boxes around it are wrong answers. */
const kCorrect = 1;

function groupWithStyle(style: string): string {
    // The template gives the group the style's class, and Bloom moves it onto the group's boxes.
    return `.bloom-translationGroup:is(.${style}, :has(> .${style}))`;
}
const kQuestionGroup = groupWithStyle("QuizQuestion-style");
const kAnswerGroup = groupWithStyle("QuizAnswer-style");

/** The lines of text a PDF page draws: runs on one baseline joined left to right. */
function linesOf(texts: IPdfTextRun[]): IPdfTextRun[] {
    const lines: IPdfTextRun[][] = [];
    for (const run of texts) {
        const line = lines.find((l) => Math.abs(l[0].y - run.y) < 0.5);
        if (line) line.push(run);
        else lines.push([run]);
    }
    return lines.map((line) => {
        line.sort((a, b) => a.x - b.x);
        return { ...line[0], text: line.map((run) => run.text).join("") };
    });
}

function isWhite(fill: IPdfFill): boolean {
    return (
        fill.color !== undefined &&
        fill.color.length > 0 &&
        fill.color.every((component) => component === 1)
    );
}

function overlaps(a: IPdfBox, b: IPdfBox): boolean {
    return (
        a.left < b.right &&
        b.left < a.right &&
        a.bottom < b.top &&
        b.bottom < a.top
    );
}

/**
 * The check boxes a quiz page of the PDF draws: the small white squares (a box is 18px, under
 * 5 mm), each with its place among the page's fills, in the order they were painted.
 */
function checkBoxesOf(fills: IPdfFill[]): { box: IPdfBox; index: number }[] {
    return fills
        .map((fill, index) => ({ box: fill.box, index, fill }))
        .filter(({ box, fill }) => {
            const width = box.right - box.left;
            const height = box.top - box.bottom;
            return (
                isWhite(fill) &&
                width > 2 &&
                width < 8 &&
                Math.abs(width - height) < 0.2
            );
        })
        .map(({ box, index }) => ({ box, index }));
}

test("a quiz page goes into the PDF with every answer's check box empty, the correct one's too [Test Case ID 523]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));
    // The PDF & Print helpers find the screen's buttons by their English labels. Switching the UI
    // language can replace the shell page, so the page is read from bloomApp after it.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    let quizPageId = "";

    await step(
        "Make a book with a Comprehension Quiz page, with a question and three answers",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            quizPageId = await addPageAndGetId(page, kQuizPageLabel);
            await goToPage(page, quizPageId);
            await typeInGroup(page, kQuestionGroup, LANG, QUESTION);
            for (const [index, answer] of ANSWERS.entries())
                await typeInGroup(page, kAnswerGroup, LANG, answer, index);
        },
    );

    await step(
        `Tick "${ANSWERS[kCorrect]}" as the correct answer: the Edit tab shows its box ticked`,
        async () => {
            const choices = editablePageFrame(page).locator(
                ".checkbox-and-textbox-choice",
            );
            const choice = choices.nth(kCorrect);
            await realClick(choice.locator("input.styled-check-box"));
            await expect(
                choice,
                `"${ANSWERS[kCorrect]}" should be marked as the correct answer`,
            ).toHaveClass(/\bcorrect-answer\b/);
            await expect(
                choice.locator("input.styled-check-box"),
                "The Edit tab should show the correct answer's box ticked",
            ).toBeChecked();
            for (const [index, answer] of ANSWERS.entries())
                if (index !== kCorrect)
                    await expect(
                        choices.nth(index).locator("input.styled-check-box"),
                        `The Edit tab should show the box of "${answer}" empty`,
                    ).not.toBeChecked();
            await waitForSnapshotStreamIdle(page);
        },
    );

    const drawing = (await step(
        "Make the Simple PDF: the quiz page is in it, with its header, question and answers",
        async () => {
            await choosePdfMode(page, "Simple");
            const pages = await getPages(page);
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have one page for each page of the book.",
            ).toBe(pages.length);
            const index = pages.findIndex((p) => p.id === quizPageId);
            expect(
                index,
                "test setup: the book should have the quiz page",
            ).toBeGreaterThanOrEqual(0);
            const quizPage = await getPdfPreviewPageDrawing(page, index);
            const lines = linesOf(quizPage.texts).map((line) =>
                line.text.trim(),
            );
            for (const text of [kHeader, QUESTION, ...ANSWERS])
                expect(
                    lines,
                    `Page ${index + 1} of the PDF, the quiz page, should show "${text}".`,
                ).toContain(text);
            return quizPage;
        },
    ))!;

    await step(
        "In the PDF, every answer's check box is drawn, and empty, the correct answer's too",
        async () => {
            const lines = linesOf(drawing.texts);
            const boxes = checkBoxesOf(drawing.fills);
            expect(
                boxes.length,
                `The quiz page of the PDF should draw one check box for each of the ${ANSWERS.length} answers, and none for the empty ones. It fills: ${JSON.stringify(drawing.fills)}`,
            ).toBe(ANSWERS.length);
            for (const [index, answer] of ANSWERS.entries()) {
                const line = lines.find((l) => l.text.trim() === answer)!;
                // The box stands just left of its answer, on the answer's first line.
                const checkBox = boxes.find(
                    ({ box }) =>
                        box.right <= line.x &&
                        line.x - box.right < 10 &&
                        line.y > box.bottom - 2 &&
                        line.y < box.top,
                );
                expect(
                    checkBox,
                    `The PDF should draw a check box beside "${answer}". Boxes: ${JSON.stringify(boxes)}; the answer starts at ${JSON.stringify(line)}.`,
                ).toBeDefined();
                // The box shows on white paper by its outline, a line of colour around it.
                const outline = drawing.strokes.find(
                    (stroke) =>
                        stroke.color !== undefined &&
                        !stroke.color.every((component) => component === 1) &&
                        Math.abs(stroke.box.left - checkBox!.box.left) < 0.6 &&
                        Math.abs(stroke.box.right - checkBox!.box.right) <
                            0.6 &&
                        Math.abs(stroke.box.bottom - checkBox!.box.bottom) <
                            0.6 &&
                        Math.abs(stroke.box.top - checkBox!.box.top) < 0.6,
                );
                expect(
                    outline,
                    `The PDF should outline the check box of "${answer}", so that it shows on the paper. Box: ${JSON.stringify(checkBox!.box)}; outlines: ${JSON.stringify(drawing.strokes)}`,
                ).toBeDefined();
                const marks = drawing.fills.filter(
                    (fill, fillIndex) =>
                        fillIndex > checkBox!.index &&
                        !isWhite(fill) &&
                        overlaps(fill.box, checkBox!.box),
                );
                expect(
                    marks,
                    `The PDF should draw the check box of "${answer}"${index === kCorrect ? ", the correct answer," : ""} empty, but it draws a mark in it.`,
                ).toEqual([]);
            }
        },
    );
});
