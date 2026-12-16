// A text box's border and background, set in Change Layout's Text Box Properties, go into the
// book's PDF. Automates the manual test "Text Box Borders In PDF" [Test Case ID 371].
//
// The test makes a book with a Just Text page, types a line into its text box, and gives the box a
// black border and the gray background on the Borders & Background tab of Text Box Properties. The
// Edit tab must then draw both. It then makes the Simple PDF and reads that page's drawing from the
// PDF file itself (pdfPrint.ts): the PDF must fill a gray box behind the line of text, and draw a
// black line along each of that box's four sides. BL-12450 was a PDF that dropped the gray
// background while the Edit tab still showed it.
//
// On a Debug build this test fails while BL-17169 is open: each time Text Box Properties opens,
// a Debug build reports that one of the dialog's strings cannot be localized, and the fixture
// fails a test during which Bloom reports a problem. A Release build, which the nightly runs,
// reports nothing.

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
import {
    choosePdfMode,
    getPdfPreviewPageCount,
    getPdfPreviewPageDrawing,
    type IPdfBox,
    type IPdfStroke,
} from "../helpers/pdfPrint";
import { setTextBoxBorderAndBackground } from "../helpers/textBoxProperties";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

const LANG = "en";

test.use({
    collectionSpec: { name: "text-box-borders-in-pdf", languages: [LANG] },
});

/** The one text group of a Just Text page. */
const kGroup = ".marginBox .bloom-translationGroup";
const kText = "The goat climbed the hill.";
/** The gray background, hsl(0, 0%, 86%) in basePage-sharedRules.less, as a share of full white. */
const kGray = 0.86;
/**
 * How far, in millimetres, a border line may lie from the edge of the gray box it surrounds. The
 * PDF places a line by its middle, which for a 1px border is about 0.13 mm inside the box's edge.
 */
const kEdgeTolerance = 0.5;

function isGray(color: number[] | undefined): boolean {
    return (
        color !== undefined &&
        color.length === 3 &&
        color.every((component) => Math.abs(component - kGray) < 0.01)
    );
}

function isBlack(color: number[] | undefined): boolean {
    return (
        color !== undefined &&
        color.length > 0 &&
        color.every((component) => component < 0.05)
    );
}

/**
 * The sides of `box` along which one of `strokes` draws a straight black line that runs most of
 * the side's length. Each side is found by a line of its own, so two parallel lines do not pass
 * for a rectangle just because they share its bounding box.
 */
function sidesOutlinedInBlack(box: IPdfBox, strokes: IPdfStroke[]): string[] {
    const near = (a: number, b: number) => Math.abs(a - b) < kEdgeTolerance;
    const lines = strokes
        .filter((stroke) => isBlack(stroke.color))
        .flatMap((stroke) => stroke.lines);
    const alongHorizontal = (y: number) =>
        lines.some(
            ({ from, to }) =>
                near(from.y, y) &&
                near(to.y, y) &&
                Math.abs(to.x - from.x) > (box.right - box.left) * 0.9,
        );
    const alongVertical = (x: number) =>
        lines.some(
            ({ from, to }) =>
                near(from.x, x) &&
                near(to.x, x) &&
                Math.abs(to.y - from.y) > (box.top - box.bottom) * 0.9,
        );
    const sides: string[] = [];
    if (alongHorizontal(box.top)) sides.push("top");
    if (alongHorizontal(box.bottom)) sides.push("bottom");
    if (alongVertical(box.left)) sides.push("left");
    if (alongVertical(box.right)) sides.push("right");
    return sides;
}

test("a text box's border and background from Text Box Properties show in the PDF [Test Case ID 371]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));
    // The PDF & Print helpers find the screen's buttons by their English labels. Switching the UI
    // language can replace the shell page, so the page is read from bloomApp after it.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    let textPageId = "";

    await step(
        "Make a book with a Just Text page, and type a line in it",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            textPageId = await addPageAndGetId(page, "Just Text");
            await goToPage(page, textPageId);
            await typeInGroup(page, kGroup, LANG, kText);
        },
    );

    await step(
        "Give the text box a black border and a gray background in Text Box Properties: the Edit tab draws both",
        async () => {
            await setTextBoxBorderAndBackground(page, "black", "gray");
            const group = editablePageFrame(page).locator(kGroup);
            await expect(
                group,
                "The text box should be drawn with a solid black line on each of its four sides",
            ).toHaveCSS("border-style", "solid");
            for (const side of ["top", "right", "bottom", "left"]) {
                await expect(
                    group,
                    `The text box's ${side} border should be black`,
                ).toHaveCSS(`border-${side}-color`, "rgb(0, 0, 0)");
                await expect(
                    group,
                    `The text box's ${side} border should be drawn`,
                ).not.toHaveCSS(`border-${side}-width`, "0px");
            }
            await expect(
                group,
                "The text box should have the gray background",
            ).toHaveCSS("background-color", "rgb(219, 219, 219)");
            await waitForSnapshotStreamIdle(page);
        },
    );

    const drawing = (await step(
        "Make the Simple PDF: the text page is in it, with its line of text",
        async () => {
            await choosePdfMode(page, "Simple");
            const pages = await getPages(page);
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have one page for each page of the book.",
            ).toBe(pages.length);
            const index = pages.findIndex((p) => p.id === textPageId);
            expect(
                index,
                "test setup: the book should have the Just Text page",
            ).toBeGreaterThanOrEqual(0);
            const textPage = await getPdfPreviewPageDrawing(page, index);
            expect(
                textPage.texts.map((run) => run.text.trim()),
                `Page ${index + 1} of the PDF, the Just Text page, should show "${kText}".`,
            ).toContain(kText);
            return textPage;
        },
    ))!;

    await step(
        "In the PDF, the text sits on the gray background, and a black border runs round it",
        async () => {
            const line = drawing.texts.find(
                (run) => run.text.trim() === kText,
            )!;
            const background = drawing.fills.find(
                (fill) =>
                    isGray(fill.color) &&
                    fill.box.left < line.x &&
                    line.x < fill.box.right &&
                    fill.box.bottom < line.y &&
                    line.y < fill.box.top,
            );
            expect(
                background,
                `The PDF should fill a gray box behind "${kText}", which starts at ${JSON.stringify(line)}. It fills: ${JSON.stringify(drawing.fills)}`,
            ).toBeDefined();
            expect(
                sidesOutlinedInBlack(background!.box, drawing.strokes),
                `The PDF should draw a black line along every side of the text box's gray background ${JSON.stringify(background!.box)}. It outlines: ${JSON.stringify(drawing.strokes)}`,
            ).toEqual(["top", "bottom", "left", "right"]);
        },
    );
});
