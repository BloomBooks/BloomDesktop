// A GIF item on a Custom Game page, duplicated. "Choose image from your computer..." on a GIF goes
// straight to a file picker that offers only GIF files, rather than to the Image Chooser that every
// other picture opens. The copy made by Duplicate must still be a GIF in that sense: once, its
// "Choose image" opened the Image Chooser, whose picker offers no GIFs (BL-15037).
//
// The picker is native, so a test cannot see what it lists. What decides it is the request the page
// makes, imageGallery/pickLocalImageFile with gifOnly, whose filter is then "GIF images|*.gif"
// (ImageGalleryApi.HandlePickLocalImageFile). So this checks that request, and answers the picker
// with a GIF through armFileChooser, which refuses a file the picker's filter would not allow.
//
// Automates "BL-15037 - Duplicated GIF item file chooser" (Test Case ID 691).

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    canvasElement,
    clickCanvasElementMenuItem,
    duplicateCanvasElement,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    dragGamePaletteItemOntoPage,
    makeBookWithGamePage,
} from "../helpers/games";
import { armFileChooser } from "../helpers/talkingBook";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "game-duplicated-gif-chooser",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The GIFs of the Games template, which this test copies to files of its own to choose. */
const kTemplateGifs = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "content",
    "templates",
    "template books",
    "Games",
);

/** The "Choose image from your computer..." command on a picture's "..." menu. */
const kChooseImageCommand = "EditTab.Image.ChooseImage";

/** The file name of the picture `element` shows, as its img's src names it. */
async function shownFileName(element: Locator): Promise<string> {
    const src = await element
        .locator(".bloom-imageContainer img")
        .first()
        .getAttribute("src");
    return Path.basename(decodeURIComponent((src ?? "").split("?")[0]));
}

/**
 * Select the GIF item `element`, choose "Choose image from your computer..." from its menu, and
 * answer the file picker that opens with the GIF at `gifPath`. Checks that the page asked for a
 * picker that offers only GIF files, and waits until the item shows the GIF. `what` names the item in the
 * failure messages.
 */
async function chooseGifFor(
    page: Page,
    element: Locator,
    gifPath: string,
    what: string,
): Promise<void> {
    const pickerRequests: Request[] = [];
    const notePicker = (request: Request) => {
        if (/\/imageGallery\/pickLocalImageFile/.test(request.url()))
            pickerRequests.push(request);
    };
    page.on("request", notePicker);
    try {
        await selectCanvasElementAt(element, what);
        // Armed immediately before the command that opens the picker, because it answers one
        // picker only, and a path left armed would answer some later picker.
        await armFileChooser(page, gifPath);
        await clickCanvasElementMenuItem(page, kChooseImageCommand);
        await expect
            .poll(() => pickerRequests.length, {
                timeout: slowed(30000),
                message:
                    `"Choose image from your computer..." on ${what} did not open the GIF file ` +
                    `picker (no imageGallery/pickLocalImageFile request). A picture that is not ` +
                    `a GIF opens the Image Chooser instead.`,
            })
            .toBe(1);
    } finally {
        page.off("request", notePicker);
    }
    const asked = JSON.parse(pickerRequests[0].postData() ?? "{}") as {
        gifOnly?: boolean;
    };
    expect(
        asked.gifOnly,
        `The file picker for ${what} should offer only GIF files`,
    ).toBe(true);
    const fileName = Path.basename(gifPath);
    await expect
        .poll(() => shownFileName(element), {
            timeout: slowed(30000),
            message: `${what} never showed ${fileName}, the GIF chosen for it.`,
        })
        .toBe(fileName);
}

test("a duplicated GIF item's Choose image opens the GIF-only file picker and takes a GIF [Test Case ID 691]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));

    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    const firstGif = testInfo.outputPath("tc691-first.gif");
    const secondGif = testInfo.outputPath("tc691-second.gif");
    fs.copyFileSync(Path.join(kTemplateGifs, "smiling-flowers.gif"), firstGif);
    fs.copyFileSync(Path.join(kTemplateGifs, "sad-face.gif"), secondGif);

    await makeBookWithGamePage(page, "Custom Game");

    const original = await step(
        "Drag a GIF item from the Game tool and choose a GIF for it",
        async () => {
            const index = await dragGamePaletteItemOntoPage(page, "gif", {
                xFraction: 0.3,
                yFraction: 0.4,
            });
            const element = canvasElement(page, index);
            await expect(
                element,
                "The Game tool's GIF item should make a canvas element marked as a GIF",
            ).toHaveClass(/\bbloom-gif\b/);
            await chooseGifFor(page, element, firstGif, "the GIF item");
            return element;
        },
    );
    if (!original) throw new Error("The GIF item was never added.");

    const copy = await step("Duplicate the GIF item", async () => {
        await selectCanvasElementAt(original, "the GIF item");
        const index = await duplicateCanvasElement(page);
        const element = canvasElement(page, index);
        expect(
            await shownFileName(element),
            "The copy should show the GIF of the item it was duplicated from",
        ).toBe(Path.basename(firstGif));
        return element;
    });
    if (!copy) throw new Error("The GIF item was never duplicated.");

    await step(
        "On the copy, Choose image opens the GIF file picker, and the copy takes the GIF chosen",
        async () => {
            await chooseGifFor(
                page,
                copy,
                secondGif,
                "the copy of the GIF item",
            );
            expect(
                await shownFileName(original),
                "Choosing a GIF for the copy should leave the original's GIF alone",
            ).toBe(Path.basename(firstGif));
        },
    );
});
