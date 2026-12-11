// Import Recording asks "Replace with new audio?" only when the text box that it is about to write
// to already has a recording, whatever the Talking Book tool's buttons said a moment before.
//
// When a person clicks in another text box, the tool asks Bloom whether that box has a recording
// and then enables or disables its Check button. Until Bloom answers, the buttons still describe
// the box that the person left. These tests hold Bloom's answers back for a few seconds, so that
// Import Recording is pressed while the buttons are still out of date, as it was in the nightly
// failure of BL-17448: there the question came up for a second box that had no recording, the
// test never answered it, and the import never happened.

import { expect, test } from "../fixtures/bloomTest";
import type { Page } from "@playwright/test";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { apiPost } from "../helpers/api";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    acceptProposedTimings,
    clickImportRecording,
    importNarration,
    isCheckEnabled,
    narrationFilePath,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
    silentMp3Frames,
} from "../helpers/talkingBook";
import { slowed } from "../fixtures/slowMode";
import * as fs from "node:fs";
import * as Path from "node:path";

test.use({
    collectionSpec: {
        name: "import-recording-replace-question",
        languages: ["en"],
        // Import Recording and whole-text-box recording need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const kGroup = ".bloom-translationGroup";

/** How long Bloom's answers to "has this box a recording?" are held back. */
const kStatusDelayMs = 5000;

/**
 * Make a Basic Book with an "Image in Middle" page, whose two text boxes each get a sentence, and
 * open the Talking Book tool on it in whole-text-box mode. Returns the book's folder.
 */
async function makeTwoBoxPage(page: Page): Promise<string> {
    const folder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Image in Middle");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await expect(
        editablePageFrame(page).locator(kGroup),
        "test setup: the page should have two text boxes",
    ).toHaveCount(2);
    await typeInGroup(page, kGroup, L1, "The first box. Its end.", 0, false);
    await typeInGroup(page, kGroup, L1, "The second box. Its end.", 1, false);
    await waitForSnapshotStreamIdle(page);
    await apiPost(
        page,
        "talkingBook/defaultAudioRecordingMode",
        "TextBox",
        "application/json",
    );
    await openToolboxWithTalkingBook(page);
    return folder;
}

/** Hold back every answer Bloom gives to the tool's "has this box a recording?" question. */
async function delayRecordingStatus(page: Page): Promise<void> {
    await page
        .context()
        .route("**/audio/checkForAnyRecording*", async (route) => {
            await new Promise((resolve) => setTimeout(resolve, kStatusDelayMs));
            await route.fallback();
        });
}

/** The id of the English box of the `index`th translation group: its recording's file name. */
async function boxId(page: Page, index: number): Promise<string> {
    return (
        (await editablePageFrame(page)
            .locator(kGroup)
            .nth(index)
            .locator(`.bloom-editable[lang="${L1}"]`)
            .getAttribute("id")) ?? ""
    );
}

function writeRecording(path: string, silenceSeconds: number): string {
    fs.writeFileSync(
        path,
        Buffer.concat([
            silentMp3Frames(silenceSeconds),
            fs.readFileSync(sampleNarrationFile),
        ]),
    );
    return path;
}

test("imports into a box without a recording without asking to replace one, even before the tool knows which box it is on", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const folder = await makeTwoBoxPage(page);
    await importNarration(page, folder, kGroup, L1, sampleNarrationFile, 0);
    // As in the nightly failure, Adjust Timings splits the first box first. After that the tool
    // shows the box's Check button as enabled; straight after an import it shows it as the next
    // step to take instead.
    await acceptProposedTimings(page);
    await expect
        .poll(() => isCheckEnabled(page), {
            message:
                "test setup: Check should be enabled for the first box, which now has a recording",
        })
        .toBe(true);

    await delayRecordingStatus(page);
    const second = writeRecording(testInfo.outputPath("second.mp3"), 0.5);
    // importNarration waits for the file that the import leaves; it fails if Bloom asks to
    // replace audio instead, since nothing answers that question.
    await importNarration(page, folder, kGroup, L1, second, 1);
    expect(
        fs.existsSync(narrationFilePath(folder, await boxId(page, 1))),
        "the second box's recording should be named after the second box",
    ).toBe(true);
});

test("asks before replacing a box's recording, even before the tool knows which box it is on", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const folder = await makeTwoBoxPage(page);
    await importNarration(page, folder, kGroup, L1, sampleNarrationFile, 0);
    const firstFile = narrationFilePath(folder, await boxId(page, 0));
    const before = fs.readFileSync(firstFile);

    // Stand in the second box, which has no recording, until the tool says so.
    await clickInGroup(page, kGroup, L1, 1);
    await expect
        .poll(() => isCheckEnabled(page), {
            message:
                "test setup: Check should be disabled for the second box, which has no recording",
        })
        .toBe(false);

    await delayRecordingStatus(page);
    const replacement = writeRecording(
        testInfo.outputPath("replacement.mp3"),
        0.5,
    );
    await clickImportRecording(page, kGroup, L1, replacement, 0);
    await expect(
        page.getByRole("button", { name: "Replace", exact: true }),
        "Import Recording should ask before it replaces the first box's recording",
    ).toBeVisible({ timeout: slowed(30000) });
    expect(
        fs.readFileSync(firstFile).equals(before),
        "the first box's recording should be untouched while Bloom asks",
    ).toBe(true);

    await page.getByRole("button", { name: "Replace", exact: true }).click();
    const replacementBytes = fs.readFileSync(Path.resolve(replacement));
    await expect
        .poll(
            () => {
                try {
                    return fs.readFileSync(firstFile).equals(replacementBytes);
                } catch {
                    return false;
                }
            },
            {
                timeout: slowed(60000),
                message: `Answering Replace never replaced ${firstFile}.`,
            },
        )
        .toBe(true);
});
