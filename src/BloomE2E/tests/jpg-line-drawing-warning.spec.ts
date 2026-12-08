// Adding a black-and-white line drawing saved as a JPEG makes Bloom warn that JPEG is a poor format
// for line art, and lets the person go ahead or cancel. Bloom checks a JPEG it is given for lots of
// white and few colours (JpegWarningDialog.ShouldWarnAboutJpeg) and, when it looks like line art,
// shows the WinForms "JPEG Warning" box (EditingView.ShouldBailOutBecauseUserAgreedNotToUseJpeg).
//
// Automates the manual test "JPG Line Drawing Warning" (Test Case ID 264).
//
// The manual case adds a line drawing from the team's drive; the test draws its own, black lines on
// white, and saves it as a JPEG. One test adds the picture with the picture menu's Paste image, and
// the other with the Image Chooser ("Choose image from your computer..."), which Bloom checks too
// (ImageGalleryApi.HandleImageGalleryResult, BL-17237). Each answers the box over UI Automation
// (helpers/winformsJpegWarning.ts): "Cancel this import" must leave the picture box empty, and "Use
// the JPEG file" must put the JPEG on the page.

import * as fs from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
} from "../helpers/bookMaking";
import { clickCanvasElementMenuItem } from "../helpers/canvasElements";
import { copyToClipboard } from "../helpers/clipboard";
import {
    cancelImageChooser,
    pickFileInImageChooser,
} from "../helpers/imageChooser";
import {
    chooseImageFileInChooser,
    getImagePlacement,
    selectFirstPictureBox,
} from "../helpers/images";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import {
    answerJpegWarning,
    type JpegWarningChoice,
} from "../helpers/winformsJpegWarning";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "jpg-line-drawing-warning", languages: ["en"] },
});

/** What an empty picture box shows. */
const PLACEHOLDER = "placeHolder.png";
/** The Paste image command on a picture's "..." menu, by its localization id. */
const PASTE_IMAGE_COMMAND = "EditTab.Image.PasteImage";
/** The "Choose image from your computer..." command on that menu, by its localization id. */
const CHOOSE_IMAGE_COMMAND = "EditTab.Image.ChooseImage";

/**
 * Draw a line drawing, black strokes on white, in the page's browser, and save it at `filePath`
 * as a JPEG, as a scanned drawing saved as a JPG is, or as an opaque lossy WebP.
 */
async function writeLineDrawing(
    page: Page,
    filePath: string,
    mimeType: "image/jpeg" | "image/webp",
): Promise<void> {
    const dataUrl = await page.evaluate((mimeType) => {
        const canvas = document.createElement("canvas");
        canvas.width = 400;
        canvas.height = 300;
        // No alpha channel, so that a WebP is a simple lossy one, which Bloom converts to a JPEG.
        const g = canvas.getContext("2d", { alpha: false })!;
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.strokeStyle = "#000000";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(200, 150, 100, 0, Math.PI * 2);
        g.moveTo(50, 50);
        g.lineTo(350, 250);
        g.stroke();
        return canvas.toDataURL(mimeType, 0.92);
    }, mimeType);
    expect(
        dataUrl.startsWith(`data:${mimeType};`),
        `test setup: the browser should encode the drawing as ${mimeType}`,
    ).toBe(true);
    fs.writeFileSync(filePath, Buffer.from(dataUrl.split(",")[1], "base64"));
}

/** A way to add the line drawing to the empty picture box of the page being edited. */
interface IRoute {
    /** How the picture is added, for messages, e.g. "Paste image". */
    how: string;
    /** Add the picture. Returns once Bloom has the picture, which may be while its box is open. */
    add: () => Promise<unknown>;
}

/**
 * Add the line drawing by `route` and answer the JPEG Warning box with `choice`. Fails when the box
 * did not appear.
 */
async function addAndAnswerJpegWarning(
    page: Page,
    bloomPid: number,
    route: IRoute,
    choice: JpegWarningChoice,
): Promise<void> {
    const before = await getImagePlacement(page);
    expect(
        before.fileName,
        "test setup: the page's picture box starts with no picture",
    ).toBe(PLACEHOLDER);
    // The box is modal and Bloom shows it while handling the picture, so watch for it while the
    // picture is added.
    const [warning] = await Promise.all([
        answerJpegWarning(bloomPid, slowed(60000), choice),
        route.add(),
    ]);
    expect(
        warning,
        `Bloom should show the JPEG Warning box when a line drawing saved as a JPEG is added with ${route.how}`,
    ).not.toBeNull();
    // It is the JPEG warning: the box shows Bloom's strings for it, in the UI language.
    const [title, text] = await Promise.all([
        getUiString(page, "EditTab.JpegWarningDialog.WindowTitle", ""),
        getUiString(page, "EditTab.JpegWarningDialog.WarningText", ""),
    ]);
    expect(
        text.length,
        "test setup: Bloom should have a JPEG warning text",
    ).toBeGreaterThan(0);
    expect(warning!.title, "the box's title").toBe(title);
    expect(
        normalizeLineEnds(warning!.message),
        "the box should show the JPEG warning",
    ).toBe(normalizeLineEnds(text));
    // A person who presses OK without reading gets the safe answer.
    expect(
        warning!.cancelWasSelected,
        '"Cancel this import" should be the choice selected when the box opens',
    ).toBe(true);
}

function normalizeLineEnds(s: string): string {
    return s.replace(/\r\n/g, "\n").trim();
}

/**
 * Wait until the page being edited shows the JPEG added by `route` in its picture box, and check
 * that Bloom kept it as a JPEG.
 */
async function expectJpegShown(page: Page, route: IRoute): Promise<void> {
    await expect
        .poll(
            async () => {
                const placement = await getImagePlacement(page);
                return placement.fileName !== PLACEHOLDER && placement.loaded;
            },
            {
                timeout: slowed(60000),
                message: `after "Use the JPEG file" the page never showed the picture added with ${route.how}`,
            },
        )
        .toBe(true);
    const fileName = (await getImagePlacement(page)).fileName;
    expect(
        fileName.toLowerCase().endsWith(".jpg"),
        `the page should show the picture added with ${route.how} as the JPEG, but shows ${fileName}`,
    ).toBe(true);
}

/** Check, after leaving the page and coming back, that Bloom saved no picture in its box. */
async function expectPictureBoxStillEmpty(page: Page): Promise<void> {
    await reloadPageBeingEdited(page);
    expect(
        (await getImagePlacement(page)).fileName,
        'after "Cancel this import" the picture box should still be empty',
    ).toBe(PLACEHOLDER);
}

/**
 * Write the line drawing to `filePath` as `mimeType`, make a book with one content page that has an
 * empty picture box, and go to that page.
 */
async function makeBookAndLineDrawing(
    page: Page,
    filePath: string,
    mimeType: "image/jpeg" | "image/webp" = "image/jpeg",
): Promise<void> {
    await writeLineDrawing(page, filePath, mimeType);
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "test setup: the book should have the one content page just added",
    ).toBe(1);
    await goToPage(page, contentPages[0].id);
}

test("pasting a black-and-white line drawing saved as a JPEG shows the JPEG Warning, whose Cancel leaves the picture out and whose Use puts it in [Test Case ID 264]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The picture menu's helpers find it by English labels, and a fresh Bloom takes the operating
    // system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const jpegPath = testInfo.outputPath("tc264 line drawing.jpg");
    const paste: IRoute = {
        how: "Paste image",
        add: async () => {
            await selectFirstPictureBox(page);
            await clickCanvasElementMenuItem(page, PASTE_IMAGE_COMMAND);
        },
    };

    await step("Make a book with a page that has a picture box", async () => {
        await makeBookAndLineDrawing(page, jpegPath);
        await copyToClipboard(page, { picture: jpegPath });
    });

    await step(
        'Paste the JPEG line drawing, and answer the warning with "Cancel this import"',
        async () => {
            await addAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                paste,
                "cancelImport",
            );
            await expectPictureBoxStillEmpty(page);
        },
    );

    await step(
        'Paste it again, and answer the warning with "Use the JPEG file"',
        async () => {
            await addAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                paste,
                "useJpeg",
            );
            await expectJpegShown(page, paste);
        },
    );
});

test("choosing a black-and-white line drawing saved as a JPEG in the Image Chooser shows the JPEG Warning, whose Cancel leaves the picture out and whose Use puts it in [Test Case ID 264]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The picture menu's and the Image Chooser's helpers find them by English labels, and a fresh
    // Bloom takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const jpegPath = testInfo.outputPath("tc264 line drawing chosen.jpg");
    // The Image Chooser that the line drawing was last chosen in.
    let chooser: Locator | undefined;
    const choose: IRoute = {
        how: "the Image Chooser",
        // Chooses the line drawing in the Image Chooser that is still open, or else opens one.
        add: async () => {
            if (!chooser || !(await chooser.isVisible())) {
                await selectFirstPictureBox(page);
                await clickCanvasElementMenuItem(page, CHOOSE_IMAGE_COMMAND);
            }
            const picked = await pickFileInImageChooser(page, jpegPath);
            chooser = picked.chooser;
            await picked.use.click();
        },
    };

    await step("Make a book with a page that has a picture box", async () => {
        await makeBookAndLineDrawing(page, jpegPath);
    });

    await step(
        'Choose the JPEG line drawing in the Image Chooser, and answer the warning with "Cancel this import"',
        async () => {
            await addAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                choose,
                "cancelImport",
            );
            // Only the import is cancelled: the chooser stays open, so that the person can choose
            // another picture or close it.
            await expect(
                chooser!,
                'after "Cancel this import" the Image Chooser should stay open',
            ).toBeVisible();
            await cancelImageChooser(chooser!);
            await expectPictureBoxStillEmpty(page);
        },
    );

    await step(
        'Choose it again and cancel the import, then choose it once more in the chooser that stays open, and answer the warning with "Use the JPEG file"',
        async () => {
            await addAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                choose,
                "cancelImport",
            );
            await expect(
                chooser!,
                'after "Cancel this import" the Image Chooser should stay open',
            ).toBeVisible();
            // The person tries again in the same chooser: choose.add opens no new one while it is
            // open.
            await addAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                choose,
                "useJpeg",
            );
            await expect(
                chooser!,
                'after "Use the JPEG file" the Image Chooser should close',
            ).toHaveCount(0, { timeout: slowed(30000) });
            await expectJpegShown(page, choose);
        },
    );
});

// Bloom converts an opaque lossy WebP to a JPEG before adding it (ImageUtils
// .ConvertWebpToJpegOrPngAsNeeded). The box would then tell the person that the file they chose is a
// JPEG, which it is not, so a WebP gets no JPEG Warning.
test("choosing a black-and-white line drawing saved as a WebP in the Image Chooser shows no JPEG Warning [Test Case ID 264]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The picture menu's and the Image Chooser's helpers find them by English labels, and a fresh
    // Bloom takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const webpPath = testInfo.outputPath("tc264 line drawing.webp");

    await step("Make a book with a page that has a picture box", async () => {
        await makeBookAndLineDrawing(page, webpPath, "image/webp");
    });

    await step(
        "Choose the WebP line drawing in the Image Chooser: no JPEG Warning, and the page shows it",
        async () => {
            // A JPEG Warning box would hold the endpoint's reply, so the chooser would not close
            // and chooseImageFileInChooser would fail on that.
            const fileName = await chooseImageFileInChooser(page, webpPath);
            expect(
                fileName.toLowerCase().endsWith(".jpg"),
                `test setup: Bloom should have converted the WebP to a JPEG, but the page shows ${fileName}`,
            ).toBe(true);
        },
    );
});
