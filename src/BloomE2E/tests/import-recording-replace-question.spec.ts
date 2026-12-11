// Import Recording asks "Replace with new audio?" only when the text box that it is about to write
// to already has a recording, whatever the Talking Book tool's buttons said a moment before.
//
// When a person clicks in another text box, the tool asks Bloom whether that box has a recording
// and then enables or disables its Check button. Until Bloom answers, the buttons still describe
// the box that the person left. These tests hold Bloom's answers back for a few seconds, so that
// Import Recording is pressed while the buttons are still out of date. A person who presses it
// within a moment of moving to another box sees the same thing.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    acceptProposedTimings,
    importNarration,
    isCheckEnabled,
    narrationFilePath,
    openToolboxWithTalkingBook,
    replaceNarrationByImport,
    sampleNarrationFile,
    writeSecondSampleNarration,
} from "../helpers/talkingBook";
import { slowed } from "../fixtures/slowMode";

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
 * Make a Basic Book with an "Image in Middle" page, whose two text boxes each get two sentences,
 * and open the Talking Book tool on it in whole-text-box mode. Returns the book's folder.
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

test("imports into a box without a recording without asking to replace one, even before the tool knows which box it is on", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const folder = await makeTwoBoxPage(page);
    await importNarration(page, folder, kGroup, L1, sampleNarrationFile, 0);
    // The out-of-date state this test needs is a Check button shown as enabled for the first box.
    // Straight after an import the tool shows it as the next step to take instead; after Adjust
    // Timings it shows it as enabled.
    await acceptProposedTimings(page);
    await expect
        .poll(() => isCheckEnabled(page), {
            message:
                "test setup: Check should be enabled for the first box, which now has a recording",
        })
        .toBe(true);

    await delayRecordingStatus(page);
    const second = testInfo.outputPath("second.mp3");
    writeSecondSampleNarration(second);
    // importNarration waits for the file that the import leaves; it fails if Bloom asks to
    // replace audio instead, since nothing answers that question.
    await importNarration(page, folder, kGroup, L1, second, 1);
    const secondId =
        (await groupTextBox(page, kGroup, L1, 1).getAttribute("id")) ?? "";
    expect(
        fs.existsSync(narrationFilePath(folder, secondId)),
        "the second box's recording should be named after the second box",
    ).toBe(true);
});

test("asks before replacing a box's recording, even before the tool knows which box it is on", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const folder = await makeTwoBoxPage(page);
    await importNarration(page, folder, kGroup, L1, sampleNarrationFile, 0);

    // Stand in the second box, which has no recording, until the tool says so.
    await clickInGroup(page, kGroup, L1, 1);
    await expect
        .poll(() => isCheckEnabled(page), {
            message:
                "test setup: Check should be disabled for the second box, which has no recording",
        })
        .toBe(false);

    await delayRecordingStatus(page);
    const replacement = testInfo.outputPath("replacement.mp3");
    writeSecondSampleNarration(replacement);
    // Fails unless Bloom asks before replacing the first box's recording.
    await replaceNarrationByImport(page, folder, kGroup, L1, replacement);
});
