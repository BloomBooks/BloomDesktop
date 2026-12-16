// Import Recording asks "Replace with new audio?" only when the text box that it is about to write
// to already has a recording, whatever the Talking Book tool's buttons said a moment before.
//
// When a person clicks in another text box, the tool asks Bloom whether that box has a recording
// and then enables or disables its Check button. Until Bloom answers, the buttons still describe
// the box that the person left. These tests hold Bloom's answers back until Import Recording is
// pressed, so that it is pressed while the buttons are still out of date. A person who presses it
// within a moment of moving to another box sees the same thing.

import * as fs from "node:fs";
import type { Page, TestInfo } from "@playwright/test";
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
    clickImportRecording,
    expectNarrationToBe,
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

const kRecordingStatusUrl = "**/audio/checkForAnyRecording*";

let releaseHeldRecordingStatus: (() => void) | undefined;

/**
 * Hold back Bloom's answers to the tool's "has this box a recording?" question until the returned
 * function is called; questions asked after that are answered at once.
 */
async function holdRecordingStatus(page: Page): Promise<() => void> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
        release = resolve;
    });
    releaseHeldRecordingStatus = release;
    await page.context().route(kRecordingStatusUrl, async (route) => {
        await released;
        await route.fallback();
    });
    return release;
}

// The tests share one Bloom and its browser context, so a test's hold would otherwise outlive it.
test.afterEach(async ({ page }) => {
    releaseHeldRecordingStatus?.();
    releaseHeldRecordingStatus = undefined;
    await page.context().unroute(kRecordingStatusUrl);
});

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

    // Hold the answers until Import Recording is pressed, so that the tool's buttons are out of
    // date when it is pressed.
    const releaseRecordingStatus = await holdRecordingStatus(page);
    const second = testInfo.outputPath("second.mp3");
    writeSecondSampleNarration(second);
    // importNarration waits for the file that the import leaves; it fails if Bloom asks to
    // replace audio instead, since nothing answers that question.
    await importNarration(
        page,
        folder,
        kGroup,
        L1,
        second,
        1,
        releaseRecordingStatus,
    );
    const secondId =
        (await groupTextBox(page, kGroup, L1, 1).getAttribute("id")) ?? "";
    expect(
        fs.existsSync(narrationFilePath(folder, secondId)),
        "the second box's recording should be named after the second box",
    ).toBe(true);
});

/**
 * Record the first box, stand in the second box (which has no recording) until the tool says so.
 * Returns the book folder and a second recording to import.
 */
async function recordFirstBoxThenStandInSecond(
    page: Page,
    testInfo: TestInfo,
): Promise<{ folder: string; replacement: string }> {
    const folder = await makeTwoBoxPage(page);
    await importNarration(page, folder, kGroup, L1, sampleNarrationFile, 0);

    await clickInGroup(page, kGroup, L1, 1);
    await expect
        .poll(() => isCheckEnabled(page), {
            message:
                "test setup: Check should be disabled for the second box, which has no recording",
        })
        .toBe(false);

    const replacement = testInfo.outputPath("replacement.mp3");
    writeSecondSampleNarration(replacement);
    return { folder, replacement };
}

test("asks before replacing a box's recording, even before the tool knows which box it is on", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const { folder, replacement } = await recordFirstBoxThenStandInSecond(
        page,
        testInfo,
    );
    const releaseRecordingStatus = await holdRecordingStatus(page);
    // Fails unless Bloom asks before replacing the first box's recording.
    await replaceNarrationByImport(
        page,
        folder,
        kGroup,
        L1,
        replacement,
        releaseRecordingStatus,
    );
});

test("asks about the box the import will write to when the person moves to it while Bloom is still answering", async ({
    page,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const { folder, replacement } = await recordFirstBoxThenStandInSecond(
        page,
        testInfo,
    );
    const firstId =
        (await groupTextBox(page, kGroup, L1, 0).getAttribute("id")) ?? "";

    // Press Import Recording in the second box, and move to the first box, which has a
    // recording, while Bloom is still answering whether the second box has one.
    const releaseRecordingStatus = await holdRecordingStatus(page);
    await clickImportRecording(page, kGroup, L1, replacement, 1);
    await clickInGroup(page, kGroup, L1, 0);
    releaseRecordingStatus();

    const cancelButton = page.getByRole("button", {
        name: "Cancel",
        exact: true,
    });
    await expect(
        cancelButton,
        "Import Recording should ask before it replaces the first box's recording",
    ).toBeVisible({ timeout: slowed(30000) });
    await cancelButton.click();
    await expect(cancelButton).toBeHidden();
    await expectNarrationToBe(
        folder,
        firstId,
        sampleNarrationFile,
        "the first box's recording should be untouched after Cancel",
    );
});
