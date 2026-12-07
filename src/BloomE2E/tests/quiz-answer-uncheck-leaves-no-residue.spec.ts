// In the Edit tab, ticking a Comprehension Quiz answer's check box marks the answer correct and
// fills the box with the theme's colour; ticking it again unmarks the answer and leaves an empty
// box with only its outline, and nothing else painted beside it. Automates the manual test "Quiz
// Answer Deselect Residue" [Test Case ID 529], which guards against BL-7876: unticking a box left
// a red bar painted beside it until the page was shown again.
//
// The quiz page starts in the Blue on White game theme, so the box, its outline and its fill are
// all the theme's blue. The test reads the pixels that the Edit tab paints in a strip to the left
// of the answer's text, where the box sits: ticked, the box is a square of blue; unticked, the same
// square is white inside a blue outline, and no pixel of the strip outside that outline is blue or
// red. It also checks that the page saves the answer as not correct once the box is unticked.
//
// Not checked:
// - The blue outlines that the question and answer boxes get when they have the focus, and their
//   hint tooltips: those belong to every text box in Bloom, not to the quiz's check boxes.
// - That the header's background is blue: the test checks that the page has the Blue on White
//   theme, and what that theme paints is the theme's own declaration.

import type { Locator, Page } from "@playwright/test";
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
    type IDecodedPicture,
    type IRgba,
    describeRgba,
    isRgbaClose,
    pixelOf,
    readEncodedImagePixels,
} from "../helpers/paintedPixels";
import { realClick } from "../helpers/realClick";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "quiz-answer-uncheck",
        languages: ["en"],
        // The Comprehension Quiz is a game, and games need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
const kQuizPageLabel = "Comprehension Quiz";
const kHeader = "Check Your Understanding";
const QUESTION = "Who is Jesus?";
const ANSWER = "Son of God";
/** The Blue on White theme's colour: gamesThemes.less, .game-theme-blue-on-white. */
const kThemeBlue: IRgba = { r: 0x00, g: 0x58, b: 0xcc, a: 255 };
/** How far a painted pixel may be from the theme's blue and still count as that blue. */
const kBlueTolerance = 40;

function groupWithStyle(style: string): string {
    // The template gives the group the style's class, and Bloom moves it onto the group's boxes.
    return `.bloom-translationGroup:is(.${style}, :has(> .${style}))`;
}

function isBlue(color: IRgba): boolean {
    return isRgbaClose(color, kThemeBlue, kBlueTolerance);
}

/** A strongly red pixel, as the red bar of BL-7876 was. */
function isRed(color: IRgba): boolean {
    return color.r >= 150 && color.r - Math.max(color.g, color.b) >= 80;
}

function isNearWhite(color: IRgba): boolean {
    return color.r >= 235 && color.g >= 235 && color.b >= 235;
}

interface IRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The strip's width in the page's CSS pixels. */
const kStripCssWidth = 48;

interface IBoxStrip {
    picture: IDecodedPicture;
    /**
     * How many of the picture's pixels one of the page's CSS pixels takes: more than 1 when the
     * display is scaled or the page zoomed.
     */
    pixelsPerCssPixel: number;
}

/** The pixels the Edit tab paints in the strip left of an answer's text, where its box is. */
async function captureBoxStrip(
    page: Page,
    choice: Locator,
): Promise<IBoxStrip> {
    // The box is drawn as the ::before of the div after the check box input, 30px to its left
    // (simpleComprehensionQuiz.less), so the strip runs from 50px left of that div to just
    // before it, and from a little above the box to a little below it. The page may be zoomed,
    // so the CSS pixels are scaled by the div's drawn size over its laid-out size.
    const answerDiv = choice.locator(":scope > input.styled-check-box + div");
    const drawn = await answerDiv.boundingBox();
    if (!drawn) throw new Error("The answer's text has no box on the screen.");
    const laidOutWidth = await answerDiv.evaluate(
        (e) => (e as HTMLElement).offsetWidth,
    );
    const zoom = drawn.width / laidOutWidth;
    const clip = {
        x: drawn.x - 50 * zoom,
        y: drawn.y - 4 * zoom,
        width: kStripCssWidth * zoom,
        height: 29 * zoom,
    };
    const png = await page.screenshot({ clip });
    const picture = await readEncodedImagePixels(page, png);
    return { picture, pixelsPerCssPixel: picture.width / kStripCssWidth };
}

/** The smallest rectangle holding every blue pixel of the strip, or undefined when none is. */
function blueBounds(strip: IDecodedPicture): IRect | undefined {
    let bounds: IRect | undefined;
    for (let y = 0; y < strip.height; y++)
        for (let x = 0; x < strip.width; x++) {
            if (!isBlue(pixelOf(strip, x, y))) continue;
            if (!bounds) bounds = { left: x, top: y, right: x, bottom: y };
            bounds.left = Math.min(bounds.left, x);
            bounds.top = Math.min(bounds.top, y);
            bounds.right = Math.max(bounds.right, x);
            bounds.bottom = Math.max(bounds.bottom, y);
        }
    return bounds;
}

function inside(rect: IRect, x: number, y: number): boolean {
    return (
        x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    );
}

function shrink(rect: IRect, by: number): IRect {
    return {
        left: rect.left + by,
        top: rect.top + by,
        right: rect.right - by,
        bottom: rect.bottom - by,
    };
}

interface IStripReading {
    /** Where the blue pixels are, which is the box's outline and, when ticked, its fill. */
    box?: IRect;
    /** How many pixels inside the box's outline are blue. */
    blueInside: number;
    /** How many pixels inside the box's outline are white or nearly. */
    whiteInside: number;
    /** How many pixels inside the box's outline there are. */
    insideCount: number;
    /** Blue pixels outside the box that the ticked box occupied, with where they are. */
    blueOutside: string[];
    /** Red pixels anywhere in the strip, with where they are. */
    red: string[];
}

/**
 * Read the strip. `tickedBox` is where the ticked box was painted, in the strip's pixels: the
 * unticked box's outline must lie within it, and everything blue outside it counts as residue.
 */
function readStrip(
    boxStrip: IBoxStrip,
    tickedBox: IRect | undefined,
): IStripReading {
    const strip = boxStrip.picture;
    const box = blueBounds(strip);
    const reading: IStripReading = {
        box,
        blueInside: 0,
        whiteInside: 0,
        insideCount: 0,
        blueOutside: [],
        red: [],
    };
    // The outline is 2 CSS pixels wide, which is more of the picture's pixels on a scaled display;
    // skip a pixel more for its anti-aliased inner edge.
    const outline = Math.ceil(2 * boxStrip.pixelsPerCssPixel) + 1;
    const interior = box ? shrink(box, outline) : undefined;
    for (let y = 0; y < strip.height; y++)
        for (let x = 0; x < strip.width; x++) {
            const color = pixelOf(strip, x, y);
            if (isRed(color))
                reading.red.push(`(${x}, ${y}) ${describeRgba(color)}`);
            if (interior && inside(interior, x, y)) {
                reading.insideCount++;
                if (isBlue(color)) reading.blueInside++;
                if (isNearWhite(color)) reading.whiteInside++;
            }
            if (tickedBox && isBlue(color) && !inside(tickedBox, x, y))
                reading.blueOutside.push(`(${x}, ${y}) ${describeRgba(color)}`);
        }
    return reading;
}

test("unticking a quiz answer's check box leaves an empty box and nothing beside it [Test Case ID 529]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));
    // The Add Page dialog's pages are found by their English names, and a fresh Bloom takes the
    // operating system's UI language. Switching it can replace the shell page.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    let quizPageId = "";

    await step(
        "Make a book with a Comprehension Quiz page: it has the Blue on White theme, its header and a check box for each answer",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            quizPageId = await addPageAndGetId(page, kQuizPageLabel);
            await goToPage(page, quizPageId);
            const frame = editablePageFrame(page);
            await expect(
                frame.locator(".bloom-page"),
                "A new quiz page should have the Blue on White game theme",
            ).toHaveClass(/\bgame-theme-blue-on-white\b/);
            await expect(
                frame
                    .locator(
                        `${groupWithStyle("GameHeader-style")} .bloom-editable[lang='${LANG}']`,
                    )
                    .first(),
                "The quiz page's header should read the quiz's title",
            ).toHaveText(kHeader);
            const boxes = frame.locator(
                ".checkbox-and-textbox-choice > input.styled-check-box",
            );
            expect(
                await boxes.count(),
                "The quiz page should have check boxes for its answers",
            ).toBeGreaterThan(1);
            for (let i = 0; i < (await boxes.count()); i++)
                await expect(
                    boxes.nth(i),
                    `Check box ${i + 1} should start unticked`,
                ).not.toBeChecked();
        },
    );

    await step(
        `Type the question "${QUESTION}" and the answer "${ANSWER}"`,
        async () => {
            await typeInGroup(
                page,
                groupWithStyle("QuizQuestion-style"),
                LANG,
                QUESTION,
            );
            await typeInGroup(
                page,
                groupWithStyle("QuizAnswer-style"),
                LANG,
                ANSWER,
                0,
            );
        },
    );

    const choice = editablePageFrame(page)
        .locator(".checkbox-and-textbox-choice")
        .first();
    const checkBox = choice.locator(":scope > input.styled-check-box");
    const moveAway = async () => {
        // Let go of the box, so that nothing hovers over it or presses it while it is read.
        const frameBox = await page.locator("iframe").first().boundingBox();
        await page.mouse.move(
            frameBox ? frameBox.x + 5 : 5,
            frameBox ? frameBox.y + 5 : 5,
        );
    };

    const tickedBox = (await step(
        "Tick the first answer's check box: it is ticked, the answer is marked correct, and the box is filled blue",
        async () => {
            await realClick(checkBox);
            await moveAway();
            await expect(
                checkBox,
                "The first check box should be ticked",
            ).toBeChecked();
            await expect(
                choice,
                "The first answer should be marked as the correct one",
            ).toHaveClass(/\bcorrect-answer\b/);
            let reading: IStripReading | undefined;
            await expect
                .poll(
                    async () => {
                        reading = readStrip(
                            await captureBoxStrip(page, choice),
                            undefined,
                        );
                        return {
                            boxFound: reading.box !== undefined,
                            mostlyBlueInside:
                                reading.insideCount > 0 &&
                                reading.blueInside / reading.insideCount >= 0.5,
                            reading,
                        };
                    },
                    {
                        message:
                            "The ticked box should be painted filled with the theme's blue",
                        timeout: slowed(10000),
                    },
                )
                .toMatchObject({ boxFound: true, mostlyBlueInside: true });
            return reading!.box!;
        },
    ))!;

    await step(
        "Tick the box again: it is unticked, the answer is no longer correct, and only the box's blue outline is painted, with no red and no blue beside it",
        async () => {
            await realClick(checkBox);
            await moveAway();
            await expect(
                checkBox,
                "The first check box should be unticked",
            ).not.toBeChecked();
            await expect(
                choice,
                "The first answer should no longer be marked as the correct one",
            ).not.toHaveClass(/\bcorrect-answer\b/);
            // A box the size of the ticked one, white inside, with no blue outside where the
            // ticked box was and no red anywhere in the strip.
            let reading: IStripReading | undefined;
            await expect
                .poll(
                    async () => {
                        reading = readStrip(
                            await captureBoxStrip(page, choice),
                            tickedBox,
                        );
                        return {
                            boxFound:
                                reading.box !== undefined &&
                                reading.insideCount > 0,
                            blueInside: reading.blueInside,
                            notWhiteInside:
                                reading.insideCount - reading.whiteInside,
                            // A few of each kind of stray pixel is enough to show where they are.
                            blueOutsideTickedBox: reading.blueOutside.slice(
                                0,
                                5,
                            ),
                            red: reading.red.slice(0, 5),
                        };
                    },
                    {
                        message: `The unticked box should be painted white inside its blue outline, with nothing red or blue left beside it (the ticked box was at ${JSON.stringify(tickedBox)} in the strip)`,
                        timeout: slowed(10000),
                    },
                )
                .toEqual({
                    boxFound: true,
                    blueInside: 0,
                    notWhiteInside: 0,
                    blueOutsideTickedBox: [],
                    red: [],
                });
            const box = reading!.box!;
            expect(
                Math.abs(
                    box.right - box.left - (tickedBox.right - tickedBox.left),
                ) <= 1 &&
                    Math.abs(
                        box.bottom -
                            box.top -
                            (tickedBox.bottom - tickedBox.top),
                    ) <= 1,
                `The unticked box's outline (${JSON.stringify(box)}) should be the size of the ticked box (${JSON.stringify(tickedBox)})`,
            ).toBe(true);
            await waitForSnapshotStreamIdle(page);
        },
    );

    await step(
        "Show another page and the quiz again: the answer is saved as not correct, and its box is unticked",
        async () => {
            const other = (await getPages(page)).find(
                (p) => p.id !== quizPageId,
            );
            await goToPage(page, other!.id);
            await goToPage(page, quizPageId);
            const reloaded = editablePageFrame(page)
                .locator(".checkbox-and-textbox-choice")
                .first();
            await expect(
                reloaded.locator(".bloom-editable[lang='en']").first(),
                "Sanity check: the first answer is the one the test typed",
            ).toHaveText(ANSWER);
            await expect(
                reloaded,
                "The first answer should be saved as not correct",
            ).not.toHaveClass(/\bcorrect-answer\b/);
            await expect(
                reloaded.locator(":scope > input.styled-check-box"),
                "The first check box should still be unticked",
            ).not.toBeChecked();
        },
    );
});
