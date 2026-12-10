// The Impairment Visualizer tool shows how a page's pictures would look to a reader with a visual
// impairment. For colour blindness it draws, over each picture, a copy whose colours are changed the
// way a reader with the kind chosen would see them. A picture placed over another picture with the
// Canvas tool is a picture of its own, so it gets a copy of its own, which must stay in front of the
// copy of the picture behind it: in Bloom 5.4 the copy of the picture behind covered it
// (BL-11731).
//
// Automates the manual test "Impairment Visualizer Overlays" (Test Case ID 598): try the tool with a
// picture on a picture.
//
// The picture behind is three stripes, pure red, green and blue; the picture in front is pure
// green, over the blue stripe. So the colour that the window paints in the middle of the picture in
// front tells whether it is still in front and was changed: hidden, it would show the blue stripe's
// colour; unchanged, pure green.
//
// The test does not tick Cataracts: with a picture on a picture, Cataracts blends the picture in
// front with the one behind it, and over the blue stripe it paints the picture in front black
// (BL-15697, open).

import * as Path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    clearCanvasElementSelection,
    dragPaletteItemOntoCanvas,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import {
    describeRgba,
    type IRgba,
    isRgbaClose,
    makeSolidColorPng,
    makeVerticalStripesPng,
    readPaintedColorAt,
} from "../helpers/paintedPixels";
import {
    enableToolForBook,
    expandTool,
    setToolTurnedOn,
    toolboxFrame,
} from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

// Putting a picture over a picture takes the Canvas tool, which is a Pro feature, so the collection
// is on the Test enterprise subscription.
test.use({
    collectionSpec: {
        name: "impairment-visualizer-overlays",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const RED: IRgba = { r: 255, g: 0, b: 0, a: 255 };
const GREEN: IRgba = { r: 0, g: 255, b: 0, a: 255 };
const BLUE: IRgba = { r: 0, g: 0, b: 255, a: 255 };

/** The tool's panel in the toolbox. */
const TOOL_BODY = ".impairmentVisualizerBody";

/** The picture box of a Basic Text & Image page, onto which a person drops a picture. */
const PICTURE_BOX = ".bloom-canvas";

/** The colours painted at three places: the picture in front, and two stripes of the one behind. */
interface IColors {
    /** The middle of the picture in front, which is pure green. */
    front: IRgba;
    /** The middle of the red stripe of the picture behind. */
    red: IRgba;
    /** A point of the blue stripe of the picture behind that the picture in front leaves bare. */
    blue: IRgba;
}

function describeColors(colors: IColors): string {
    return `the picture in front ${describeRgba(colors.front)}, the red stripe behind ${describeRgba(
        colors.red,
    )}, the blue stripe behind ${describeRgba(colors.blue)}`;
}

interface IBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

function isInside(point: { x: number; y: number }, box: IBox): boolean {
    return (
        point.x >= box.x &&
        point.x <= box.x + box.width &&
        point.y >= box.y &&
        point.y <= box.y + box.height
    );
}

async function requireBox(locator: Locator, what: string): Promise<IBox> {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`${what} has no box on screen.`);
    return box;
}

/**
 * Read the colours the window paints at the three places, wherever the pictures are on screen now:
 * the pictures, or whatever the tool draws in their place.
 */
async function readColors(page: Page, front: Locator): Promise<IColors> {
    const behind = editablePageFrame(page).locator(FIRST_IMAGE).first();
    await behind.evaluate((img) =>
        img.scrollIntoView({ block: "center", inline: "center" }),
    );
    const behindBox = await requireBox(behind, "The picture behind");
    const frontBox = await requireBox(front, "The picture in front");
    const frontMiddle = {
        x: frontBox.x + frontBox.width / 2,
        y: frontBox.y + frontBox.height / 2,
    };
    const redMiddle = {
        x: behindBox.x + behindBox.width / 6,
        y: behindBox.y + behindBox.height / 2,
    };
    // The blue stripe, 4 pixels in from the top or the bottom of the picture behind, whichever the
    // picture in front leaves bare.
    const blueX = behindBox.x + (5 * behindBox.width) / 6;
    const blueCandidates = [
        { x: blueX, y: behindBox.y + 4 },
        { x: blueX, y: behindBox.y + behindBox.height - 4 },
    ];
    const bluePoint = blueCandidates.find((p) => !isInside(p, frontBox));
    if (!bluePoint || isInside(redMiddle, frontBox))
        throw new Error(
            `Test setup: the picture in front (${JSON.stringify(frontBox)}) should leave the middle ` +
                `of the red stripe and the top or bottom of the blue stripe of the picture behind ` +
                `(${JSON.stringify(behindBox)}) bare.`,
        );
    return {
        front: await readPaintedColorAt(page, frontMiddle),
        red: await readPaintedColorAt(page, redMiddle),
        blue: await readPaintedColorAt(page, bluePoint),
    };
}

/**
 * Wait until the colours painted satisfy `check`, and fail, saying `what` was expected and what was
 * painted last, if they never do. The tool draws its colour-blindness copy of each picture a moment
 * after the click, once the picture has loaded.
 */
async function expectColors(
    page: Page,
    front: Locator,
    what: string,
    check: (colors: IColors) => boolean,
): Promise<IColors> {
    let last: IColors | undefined;
    try {
        await expect
            .poll(
                async () => {
                    last = await readColors(page, front);
                    return check(last);
                },
                { timeout: slowed(30000) },
            )
            .toBe(true);
    } catch {
        throw new Error(
            `Expected ${what}, but the page painted: ${
                last ? describeColors(last) : "nothing that could be read"
            }.`,
        );
    }
    return last!;
}

/** Both pictures' own colours, as the window paints them with no impairment shown. */
function isAsItIs(colors: IColors): boolean {
    return (
        isRgbaClose(colors.front, GREEN, 12) &&
        isRgbaClose(colors.red, RED, 12) &&
        isRgbaClose(colors.blue, BLUE, 12)
    );
}

/** True when the colour is a grey: its channels are within `tolerance` of one another. */
function isGrey(color: IRgba, tolerance = 6): boolean {
    return (
        Math.max(color.r, color.g, color.b) -
            Math.min(color.r, color.g, color.b) <=
        tolerance
    );
}

/**
 * True when the colour is a yellow, orange or brown: red at least green, green at least blue, and
 * enough green beside the red that it is not a pure red.
 */
function isYellowBrown(color: IRgba): boolean {
    return (
        color.r >= color.g &&
        color.g >= color.b &&
        color.g >= 0.3 * color.r &&
        color.r - color.b > 60
    );
}

/**
 * Tick or untick one of the tool's check boxes, found by its label in the UI's language, the way a
 * person does, and wait until the box shows the state asked for.
 */
async function setOption(
    page: Page,
    l10nKey: string,
    englishLabel: string,
    on: boolean,
): Promise<void> {
    const label = await getUiString(page, l10nKey, englishLabel);
    const box = toolboxFrame(page)
        .locator(`${TOOL_BODY} .bloom-checkbox-form-control-label`)
        .filter({ hasText: label })
        .locator('input[type="checkbox"]');
    await expect(
        box,
        `the tool should show one "${label}" check box`,
    ).toHaveCount(1);
    if ((await box.isChecked()) !== on) await box.click();
    await expect(
        box,
        `the "${label}" check box should be ${on ? "ticked" : "unticked"}`,
    ).toBeChecked({ checked: on });
}

/** Choose one kind of colour blindness with its radio button, and wait until it is chosen. */
async function chooseColorBlindness(
    page: Page,
    kind: "RedGreen" | "BlueYellow" | "Complete",
): Promise<void> {
    const radio = toolboxFrame(page).locator(
        `${TOOL_BODY} input[type="radio"][value="${kind}"]`,
    );
    await radio.click();
    await expect(
        radio,
        `the ${kind} radio button should be chosen`,
    ).toBeChecked();
}

const COLOR_BLINDNESS = "EditTab.Toolbox.ImpairmentVisualizer.ColorBlindness";

test("the Impairment Visualizer changes a picture placed over a picture, and keeps it in front [Test Case ID 598]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));

    const frontIndex = await step(
        "Make a book with a picture of red, green and blue stripes, and put a green picture over its blue stripe",
        async () => {
            const stripesPath = Path.join(testInfo.outputDir, "stripes.png");
            await makeVerticalStripesPng(page, stripesPath, 300, 200, [
                RED,
                GREEN,
                BLUE,
            ]);
            const greenPath = Path.join(testInfo.outputDir, "green.png");
            await makeSolidColorPng(page, greenPath, 100, 100, GREEN);
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            const pageId = await addPageAndGetId(page, "Basic Text & Image");
            // A person turns the Canvas tool on under the toolbox's "More..." to put a picture on
            // the picture of an ordinary page, whose picture box does not open it when clicked.
            await enableToolForBook(page, bookFolder, "canvas");
            await goToPage(page, pageId);
            await chooseImageFile(page, stripesPath);
            const index = await dragPaletteItemOntoCanvas(
                page,
                "image",
                { xFraction: 0.83, yFraction: 0.5 },
                PICTURE_BOX,
            );
            await chooseImageFile(page, greenPath, canvasElement(page, index));
            // The selected picture's frame and handles would be painted over the pictures.
            await clearCanvasElementSelection(page);
            return index;
        },
    );
    const front = canvasElement(page, frontIndex!)
        .locator(".bloom-imageContainer img")
        .first();

    await step("Turn on the Impairment Visualizer under More...", async () => {
        await setToolTurnedOn(page, "impairmentVisualizer", true);
        await expandTool(page, "impairmentVisualizer", TOOL_BODY);
        await expectColors(
            page,
            front,
            "the green picture in front of the red and blue stripes before any option is ticked",
            isAsItIs,
        );
    });

    await step(
        "Tick Color Blindness, choose Red-Green, and check the picture in front is changed and still in front",
        async () => {
            await setOption(page, COLOR_BLINDNESS, "Color Blindness", true);
            await chooseColorBlindness(page, "RedGreen");
            await expectColors(
                page,
                front,
                "the green picture in front a shade of yellow-brown, like the red stripe behind, and the blue stripe still blue",
                (c) =>
                    isYellowBrown(c.front) &&
                    isYellowBrown(c.red) &&
                    c.blue.b > c.blue.r + 60 &&
                    c.blue.b > c.blue.g + 30,
            );
        },
    );

    await step(
        "Choose Blue-Yellow and check the picture in front is changed and still in front",
        async () => {
            await chooseColorBlindness(page, "BlueYellow");
            await expectColors(
                page,
                front,
                "the green picture in front a light cyan, the red stripe behind still red, and the blue stripe behind a dark teal",
                (c) =>
                    c.front.g >= 180 &&
                    c.front.b >= 180 &&
                    c.front.r <= c.front.g - 60 &&
                    c.red.r >= 200 &&
                    c.red.g <= 60 &&
                    c.red.b <= 60 &&
                    Math.abs(c.blue.b - c.blue.g) <= 25 &&
                    c.blue.b <= 130 &&
                    c.blue.g >= 50 &&
                    c.blue.r <= 30,
            );
        },
    );

    await step(
        "Choose Complete and check the picture in front is a light grey in front of a dark grey",
        async () => {
            await chooseColorBlindness(page, "Complete");
            await expectColors(
                page,
                front,
                "every place grey, the picture in front much lighter than the blue stripe behind",
                (c) =>
                    isGrey(c.front) &&
                    isGrey(c.red) &&
                    isGrey(c.blue) &&
                    c.front.g > c.blue.g + 60,
            );
        },
    );

    await step(
        "Untick Color Blindness and check both pictures' own colours come back",
        async () => {
            await setOption(page, COLOR_BLINDNESS, "Color Blindness", false);
            await expectColors(
                page,
                front,
                "both pictures' own colours once Color Blindness is unticked",
                isAsItIs,
            );
        },
    );
});
