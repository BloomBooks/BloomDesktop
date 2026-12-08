// The Impairment Visualizer tool shows how a page's pictures would look to a reader with a visual
// impairment. Its Cataracts box blurs, darkens and yellows them; its Color Blindness box draws over
// each picture a copy whose colours are changed the way a reader with the kind of colour blindness
// chosen below it (Red-Green, Blue-Yellow or Complete) would see them.
//
// Automates the manual test "Impairment Visualizer Options" (Test Case ID 597): turn the tool on,
// try each option, and check that the picture changes as it should.
//
// The picture is three stripes, pure red, green and blue, so each option's effect shows as a change
// in the colours that the window paints in the middle of each stripe, read from screenshots:
// - Cataracts: every stripe is much darker but keeps its hue, the yellow behind the picture takes
//   the blue out of it, and the blur mixes red and green just beside the edge between them, where
//   they are unmixed without it.
// - Red-Green: red and green both turn into shades of yellow-brown (red at least green, green at
//   least blue), so the two can no longer be told apart by hue.
// - Blue-Yellow: red stays red, and blue loses its blue, coming out as a dark teal (as much green
//   as blue, and some of each).
// - Complete: every stripe is grey, and the three are still different greys.
// Turning an option off brings the picture's own colours back.

import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import {
    describeRgba,
    type IRgba,
    isRgbaClose,
    makeVerticalStripesPng,
    readPaintedColorAt,
} from "../helpers/paintedPixels";
import { expandTool, setToolTurnedOn, toolboxFrame } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "impairment-visualizer", languages: ["en"] },
});

const RED: IRgba = { r: 255, g: 0, b: 0, a: 255 };
const GREEN: IRgba = { r: 0, g: 255, b: 0, a: 255 };
const BLUE: IRgba = { r: 0, g: 0, b: 255, a: 255 };

/** The tool's panel in the toolbox. */
const TOOL_BODY = ".impairmentVisualizerBody";

/** The colours painted in the middle of each stripe of the picture. */
interface IStripes {
    red: IRgba;
    green: IRgba;
    blue: IRgba;
    /** The red stripe, EDGE_OFFSET pixels from where it meets the green stripe. */
    redByEdge: IRgba;
    /** The green stripe, EDGE_OFFSET pixels from where it meets the red stripe. */
    greenByEdge: IRgba;
}

/**
 * How far from the edge between the red and the green stripe, in pixels of the window, the test
 * reads each of them: far enough that scaling the picture blends nothing there, and near enough
 * that a blur does.
 */
const EDGE_OFFSET = 2;

function describeStripes(stripes: IStripes): string {
    return `red stripe ${describeRgba(stripes.red)}, green stripe ${describeRgba(
        stripes.green,
    )}, blue stripe ${describeRgba(stripes.blue)}, red by the edge ${describeRgba(
        stripes.redByEdge,
    )}, green by the edge ${describeRgba(stripes.greenByEdge)}`;
}

/**
 * The colours the window paints in the middle of each stripe of the page's picture: the picture,
 * or whatever the tool draws in its place. Read across the picture's box, which the tool's
 * colour-blindness drawing fills too.
 */
async function readStripes(page: Page): Promise<IStripes> {
    const picture = editablePageFrame(page).locator(FIRST_IMAGE).first();
    await picture.evaluate((img) =>
        img.scrollIntoView({ block: "center", inline: "center" }),
    );
    const box = await picture.boundingBox();
    if (!box) throw new Error("The page's picture has no box on screen.");
    const at = (fraction: number) =>
        readPaintedColorAt(page, {
            x: box.x + fraction * box.width,
            y: box.y + box.height / 2,
        });
    const edge = box.x + box.width / 3;
    const near = (x: number) =>
        readPaintedColorAt(page, { x, y: box.y + box.height / 2 });
    return {
        red: await at(1 / 6),
        green: await at(1 / 2),
        blue: await at(5 / 6),
        redByEdge: await near(edge - EDGE_OFFSET),
        greenByEdge: await near(edge + EDGE_OFFSET),
    };
}

/**
 * Wait until the colours painted in the stripes satisfy `check`, and fail, saying `what` was
 * expected and what was painted last, if they never do. The tool draws its colour-blindness copy
 * of a picture a moment after the click, once the picture has loaded.
 */
async function expectStripes(
    page: Page,
    what: string,
    check: (stripes: IStripes) => boolean,
): Promise<IStripes> {
    let last: IStripes | undefined;
    try {
        await expect
            .poll(
                async () => {
                    last = await readStripes(page);
                    return check(last);
                },
                { timeout: slowed(30000) },
            )
            .toBe(true);
    } catch {
        throw new Error(
            `Expected ${what}, but the page painted: ${
                last ? describeStripes(last) : "nothing that could be read"
            }.`,
        );
    }
    return last!;
}

/**
 * The picture's own colours, as the window paints them with no impairment shown. Beside the edge
 * between the red and the green stripe they are still unmixed, so a blend there later is a blur.
 */
function isPictureAsItIs(stripes: IStripes): boolean {
    return (
        isRgbaClose(stripes.red, RED, 12) &&
        isRgbaClose(stripes.green, GREEN, 12) &&
        isRgbaClose(stripes.blue, BLUE, 12) &&
        isRgbaClose(stripes.redByEdge, RED, 12) &&
        isRgbaClose(stripes.greenByEdge, GREEN, 12)
    );
}

/** The brightest of a colour's three channels. */
function brightest(color: IRgba): number {
    return Math.max(color.r, color.g, color.b);
}

/** True when the colour is a grey: its channels are within `tolerance` of one another. */
function isGrey(color: IRgba, tolerance = 6): boolean {
    return brightest(color) - Math.min(color.r, color.g, color.b) <= tolerance;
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

test("each Impairment Visualizer option changes the picture as that impairment would [Test Case ID 597]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(240000));

    await step(
        "Make a book with a picture of red, green and blue stripes",
        async () => {
            const picturePath = Path.join(testInfo.outputDir, "stripes.png");
            await makeVerticalStripesPng(page, picturePath, 300, 200, [
                RED,
                GREEN,
                BLUE,
            ]);
            await makeBookFromTemplate(page, "Basic Book");
            const pageId = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, pageId);
            await chooseImageFile(page, picturePath);
        },
    );

    await step("Turn on the Impairment Visualizer under More...", async () => {
        await setToolTurnedOn(page, "impairmentVisualizer", true);
        await expandTool(page, "impairmentVisualizer", TOOL_BODY);
        await expectStripes(
            page,
            "the picture's own red, green and blue before any option is ticked",
            isPictureAsItIs,
        );
    });

    await step(
        "Tick Cataracts and check the picture is darkened and yellowed",
        async () => {
            await setOption(
                page,
                "EditTab.Toolbox.ImpairmentVisualizer.Cataracts",
                "Cataracts",
                true,
            );
            await expectStripes(
                page,
                "each stripe much darker but still its own colour, no blue left in the blue stripe, and red and green blurred into each other by their edge",
                (s) =>
                    [s.red, s.green, s.blue].every(
                        (c) => brightest(c) <= 0.6 * 255,
                    ) &&
                    s.red.r > s.red.g + 30 &&
                    s.red.r > s.red.b + 30 &&
                    s.green.g > s.green.r + 30 &&
                    s.green.g > s.green.b + 30 &&
                    s.blue.b <= 30 &&
                    s.redByEdge.g >= 6 &&
                    s.greenByEdge.r >= 6,
            );
        },
    );

    await step(
        "Untick Cataracts and check the picture's own colours come back",
        async () => {
            await setOption(
                page,
                "EditTab.Toolbox.ImpairmentVisualizer.Cataracts",
                "Cataracts",
                false,
            );
            await expectStripes(
                page,
                "the picture's own red, green and blue once Cataracts is unticked",
                isPictureAsItIs,
            );
        },
    );

    await step(
        "Tick Color Blindness, choose Red-Green, and check red and green look alike",
        async () => {
            await setOption(
                page,
                "EditTab.Toolbox.ImpairmentVisualizer.ColorBlindness",
                "Color Blindness",
                true,
            );
            await chooseColorBlindness(page, "RedGreen");
            await expectStripes(
                page,
                "the red and the green stripe both a shade of yellow-brown",
                (s) => isYellowBrown(s.red) && isYellowBrown(s.green),
            );
        },
    );

    await step(
        "Choose Blue-Yellow and check blue loses its blue while red stays red",
        async () => {
            await chooseColorBlindness(page, "BlueYellow");
            await expectStripes(
                page,
                "the red stripe still red, and the blue stripe a dark teal with as much green as blue",
                (s) =>
                    s.red.r >= 200 &&
                    s.red.g <= 60 &&
                    s.red.b <= 60 &&
                    Math.abs(s.blue.b - s.blue.g) <= 25 &&
                    s.blue.b <= 130 &&
                    s.blue.b >= 50 &&
                    s.blue.g >= 50 &&
                    s.blue.r <= 30,
            );
        },
    );

    await step(
        "Choose Complete and check every stripe is a different grey",
        async () => {
            await chooseColorBlindness(page, "Complete");
            await expectStripes(
                page,
                "every stripe grey, the green lightest and the blue darkest",
                (s) =>
                    isGrey(s.red) &&
                    isGrey(s.green) &&
                    isGrey(s.blue) &&
                    s.green.g > s.red.g + 40 &&
                    s.red.g > s.blue.g + 15,
            );
        },
    );

    await step(
        "Untick Color Blindness and check the picture's own colours come back",
        async () => {
            await setOption(
                page,
                "EditTab.Toolbox.ImpairmentVisualizer.ColorBlindness",
                "Color Blindness",
                false,
            );
            await expectStripes(
                page,
                "the picture's own red, green and blue once Color Blindness is unticked",
                isPictureAsItIs,
            );
        },
    );
});
