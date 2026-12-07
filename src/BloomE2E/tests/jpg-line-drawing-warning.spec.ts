// Adding a black-and-white line drawing saved as a JPEG makes Bloom warn that JPEG is a poor format
// for line art, and lets the person go ahead or cancel. Bloom checks a JPEG it is given for lots of
// white and few colours (JpegWarningDialog.ShouldWarnAboutJpeg) and, when it looks like line art,
// shows the WinForms "JPEG Warning" box (EditingView.ShouldBailOutBecauseUserAgreedNotToUseJpeg).
//
// Automates the manual test "JPG Line Drawing Warning" (Test Case ID 264).
//
// The manual case adds a line drawing from the team's drive; the test draws its own, black lines on
// white, and saves it as a JPEG. It pastes the picture with the picture menu's Paste image, the one
// route on which Bloom still checks a JPEG: the Image Chooser adds one with no warning (BL-17237).
// It answers the box over UI Automation (helpers/winformsJpegWarning.ts): "Cancel this import"
// must leave the picture box empty, and "Use the JPEG file" must put the JPEG on the page.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
} from "../helpers/bookMaking";
import { clickCanvasElementMenuItem } from "../helpers/canvasElements";
import { copyToClipboard } from "../helpers/clipboard";
import { getImagePlacement, selectFirstPictureBox } from "../helpers/images";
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

/**
 * Draw a line drawing, black strokes on white, in the page's browser, and save it as a JPEG at
 * `filePath`, as a scanned drawing saved as a JPG is.
 */
async function writeLineDrawingJpeg(
    page: Page,
    filePath: string,
): Promise<void> {
    const dataUrl = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 400;
        canvas.height = 300;
        const g = canvas.getContext("2d")!;
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.strokeStyle = "#000000";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(200, 150, 100, 0, Math.PI * 2);
        g.moveTo(50, 50);
        g.lineTo(350, 250);
        g.stroke();
        return canvas.toDataURL("image/jpeg", 0.92);
    });
    fs.writeFileSync(filePath, Buffer.from(dataUrl.split(",")[1], "base64"));
}

/**
 * Choose Paste image on the empty picture box of the page being edited, and answer the JPEG
 * Warning box with `choice`. Fails when the box did not appear.
 */
async function pasteAndAnswerJpegWarning(
    page: Page,
    bloomPid: number,
    choice: JpegWarningChoice,
): Promise<void> {
    const before = await getImagePlacement(page);
    expect(
        before.fileName,
        "test setup: the page's picture box starts with no picture",
    ).toBe(PLACEHOLDER);
    await selectFirstPictureBox(page);
    // The box is modal and Bloom shows it while handling the paste, so watch for it while the
    // menu command is chosen.
    const [warning] = await Promise.all([
        answerJpegWarning(bloomPid, slowed(60000), choice),
        clickCanvasElementMenuItem(page, PASTE_IMAGE_COMMAND),
    ]);
    expect(
        warning,
        "Bloom should show the JPEG Warning box when a line drawing saved as a JPEG is pasted",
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
    await writeLineDrawingJpeg(page, jpegPath);

    await step("Make a book with a page that has a picture box", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        const contentPages = (await getPages(page)).filter(
            (p) => p.isContentPage,
        );
        expect(
            contentPages.length,
            "test setup: the book should have the one content page just added",
        ).toBe(1);
        await goToPage(page, contentPages[0].id);
        await copyToClipboard(page, { picture: jpegPath });
    });

    await step(
        'Paste the JPEG line drawing, and answer the warning with "Cancel this import"',
        async () => {
            await pasteAndAnswerJpegWarning(
                page,
                bloomApp.bloomPid,
                "cancelImport",
            );
            // Leaving the page and coming back shows what Bloom saved.
            await reloadPageBeingEdited(page);
            expect(
                (await getImagePlacement(page)).fileName,
                'after "Cancel this import" the picture box should still be empty',
            ).toBe(PLACEHOLDER);
        },
    );

    await step(
        'Paste it again, and answer the warning with "Use the JPEG file"',
        async () => {
            await pasteAndAnswerJpegWarning(page, bloomApp.bloomPid, "useJpeg");
            await expect
                .poll(
                    async () => {
                        const placement = await getImagePlacement(page);
                        return (
                            placement.fileName !== PLACEHOLDER &&
                            placement.loaded
                        );
                    },
                    {
                        timeout: slowed(60000),
                        message:
                            'after "Use the JPEG file" the page never showed the pasted picture',
                    },
                )
                .toBe(true);
            const fileName = (await getImagePlacement(page)).fileName;
            expect(
                fileName.toLowerCase().endsWith(".jpg"),
                `the page should show the picture as the JPEG that was pasted, but shows ${fileName}`,
            ).toBe(true);
        },
    );
});
