// Drive the Image Chooser, the dialog that "Choose image from your computer..." opens on any
// picture (ImageGalleryDialog.tsx, which hosts the bloom-image-gallery package).
//
// Its "Open File..." button, under "This Computer", ends in a native file picker
// (imageGallery/pickLocalImageFile), which would hang a run (AUTOMATION-DEBT.md, "Native OS
// dialogs hang automation"). That picker is a BloomOpenFileDialog, so armFileChooser answers it
// instead, and everything else in the dialog is clicked the way a person clicks it. Use this when
// the test is about what happens to the picture element the dialog was opened on, which the
// dialog holds from the moment it opens until "Use this image". Tests that only need a picture
// in place take the faster route in helpers/images.ts or helpers/inlineImages.ts.
//
// The gallery package gives its buttons no test ids, so this finds them by their English labels.
// The suite runs Bloom in English (helpers/uiLanguage.ts changes that only on purpose).

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import { armFileChooser } from "./talkingBook";
import { slowed } from "../fixtures/slowMode";

const kOpenFileLabel = "Open File...";
const kUseThisImageLabel = "Use this image";
const kCancelLabel = "Cancel";

/**
 * The open Image Chooser in one document. The dialog is rendered by ShowEditViewDialog, which puts
 * it in the document of the page being edited, but the shell is searched too, so a change of host
 * document fails on the label rather than on a missing dialog.
 */
function chooserIn(frame: Frame | Page): Locator {
    return frame.getByRole("dialog").filter({
        has: frame.getByRole("button", { name: kOpenFileLabel }),
    });
}

/** Wait until the Image Chooser is showing, and return it, in whichever document holds it. */
export async function waitForImageChooser(page: Page): Promise<Locator> {
    const candidates = [chooserIn(editablePageFrame(page)), chooserIn(page)];
    let found: Locator | undefined;
    await expect
        .poll(
            async () => {
                for (const candidate of candidates) {
                    if (await candidate.isVisible().catch(() => false)) {
                        found = candidate;
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: slowed(30000),
                message: `The Image Chooser, with its "${kOpenFileLabel}" button, never showed.`,
            },
        )
        .toBe(true);
    return found!;
}

/**
 * In the Image Chooser that is open, open the file at `filePath` from this computer, and wait until
 * the dialog offers to use it. Returns the dialog and its "Use this image" button, not yet clicked,
 * for a test about what happens when that button is clicked, such as one that offers a file Bloom
 * cannot read.
 */
export async function pickFileInImageChooser(
    page: Page,
    filePath: string,
): Promise<{ chooser: Locator; use: Locator }> {
    const chooser = await waitForImageChooser(page);
    // Armed immediately before the click that opens the picker, because it answers one picker
    // only, and a path left armed would answer some later test's picker.
    await armFileChooser(page, filePath);
    await chooser.getByRole("button", { name: kOpenFileLabel }).click();
    const use = chooser.getByRole("button", { name: kUseThisImageLabel });
    await expect(
        use,
        `After "${kOpenFileLabel}" was answered with ${filePath}, the Image Chooser never ` +
            `enabled "${kUseThisImageLabel}", so it did not take the file.`,
    ).toBeEnabled({ timeout: slowed(30000) });
    return { chooser, use };
}

/** Close the Image Chooser `chooser` with its Cancel button, and wait until it has gone. */
export async function cancelImageChooser(chooser: Locator): Promise<void> {
    await chooser.getByRole("button", { name: kCancelLabel }).click();
    await expect(
        chooser,
        `The Image Chooser stayed open after "${kCancelLabel}".`,
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/** The ways a person closes the Image Chooser without using a picture. */
export type ImageChooserCloseWay = "Escape key" | "close button" | "Cancel";

/**
 * Close the Image Chooser `chooser` the way `how` says, and wait until it has gone: by pressing
 * Escape, by clicking the x at the top right of its title bar (BloomDialog's DialogTitle, labeled
 * "Close"), or by clicking its Cancel button.
 */
export async function closeImageChooser(
    page: Page,
    chooser: Locator,
    how: ImageChooserCloseWay,
): Promise<void> {
    switch (how) {
        case "Escape key":
            await page.keyboard.press("Escape");
            break;
        case "close button":
            await chooser.getByRole("button", { name: "Close" }).click();
            break;
        case "Cancel":
            await chooser.getByRole("button", { name: kCancelLabel }).click();
            break;
    }
    await expect(
        chooser,
        `The Image Chooser stayed open after the ${how}.`,
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/**
 * In the Image Chooser that is open, choose the picture at `filePath` from this computer and click
 * "Use this image", the way a person does. Returns once the dialog has closed. What the picture
 * element then shows is the caller's question. `beforeUse`, when given, is called with the dialog
 * once it offers the file and before "Use this image" is clicked, for a test of what the dialog
 * shows about the file.
 */
export async function chooseFileInImageChooser(
    page: Page,
    filePath: string,
    beforeUse?: (chooser: Locator) => Promise<void>,
): Promise<void> {
    const { chooser, use } = await pickFileInImageChooser(page, filePath);
    if (beforeUse) await beforeUse(chooser);
    await use.click();
    await expect(
        chooser,
        `The Image Chooser stayed open after "${kUseThisImageLabel}". It stays open when Bloom ` +
            `could not add the picture, and shows a message saying so.`,
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/** What the Image Chooser shows about the picture it offers (bloom-image-gallery's ImageDetails). */
export interface IChooserPictureDetails {
    /** The "Dimensions" line as shown, such as "4000 × 3000"; empty when the dialog shows none. */
    dimensions: string;
    /** The width in pixels of the preview the browser loaded; 0 when it could not load it. */
    previewWidth: number;
    /** The height in pixels of the preview the browser loaded; 0 when it could not load it. */
    previewHeight: number;
}

/**
 * Read what the open Image Chooser `chooser` shows about the picture it offers: the preview, once
 * the browser has loaded it or failed to, and the "Dimensions" line beside it.
 */
export async function readChooserPictureDetails(
    chooser: Locator,
): Promise<IChooserPictureDetails> {
    const preview = chooser.locator("#details-image");
    await expect(
        preview,
        "The Image Chooser shows no preview of the picture it offers.",
    ).toBeVisible({ timeout: slowed(30000) });
    await expect
        .poll(
            () => preview.evaluate((img) => (img as HTMLImageElement).complete),
            {
                timeout: slowed(30000),
                message: "The Image Chooser's preview never finished loading.",
            },
        )
        .toBe(true);
    const { previewWidth, previewHeight } = await preview.evaluate((img) => ({
        previewWidth: (img as HTMLImageElement).naturalWidth,
        previewHeight: (img as HTMLImageElement).naturalHeight,
    }));
    // Each line of the details is an element holding two spans, the label and the value.
    const line = chooser
        .getByText("Dimensions", { exact: true })
        .locator("xpath=..");
    const dimensions =
        (await line.count()) === 0
            ? ""
            : ((await line.locator("span").nth(1).textContent()) ?? "").trim();
    return { dimensions, previewWidth, previewHeight };
}
