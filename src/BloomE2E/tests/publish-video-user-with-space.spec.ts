// Publishing a video for a person whose Windows user name has a space in it. Such a person's temp
// folder is C:\Users\<user name>\AppData\Local\Temp, so every path Bloom hands ffmpeg for its
// temporary files has a space in it; once, one of them went to ffmpeg unquoted and Bloom could not
// make a video at all (BL-12027).
//
// Automates the manual test "Publish Video User With Space" (Test Case ID 239).
//
// The manual case needs a Windows account whose name has a space. The test gives Bloom what such
// an account gives it: a temp folder whose path has a space (tempFolderName), which is where
// Bloom puts the files it records, mixes and merges the video in. It records a short narrated
// book as a video, the way a person does with the Record button, and checks that Bloom finished
// it there.
//
// The same test automates the manual test "Comma Decimal Video Recording" (Test Case ID 240),
// which records a short video with Windows set to a regional format whose decimal separator is a
// comma. Bloom runs in the invariant culture whatever the machine's regional format is
// (UserCulture.UseInvariantCulture, BL-16981), and no code on the way to a video reads the user's
// format (UserCulture.Current), so the numbers that Bloom writes into ffmpeg's arguments are the
// same on a comma machine as in this test. The test therefore does not change the machine's
// culture, which would change it for everything else the developer runs.

import * as fs from "fs";
import * as Path from "path";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import { showAudioVideoPreview } from "../helpers/audioVideoPublish";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { realClick } from "../helpers/realClick";
import {
    addNarration,
    getNarrationSentences,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-user-with-space",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    tempFolderName: "Temp of A User",
});

const BOOK_TITLE = "Video With Space";

/** Every file under `folder`, at any depth. */
function filesUnder(folder: string): string[] {
    return fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => Path.join(entry.parentPath, entry.name));
}

test("Bloom records a narrated book as a video when its temp folder's path has a space [Test Case ID 239] [Test Case ID 240]", async ({
    bloomApp,
}) => {
    test.setTimeout(slowed(600000));
    const tempDir = bloomApp.tempDir!;
    expect(tempDir, "The temp folder Bloom was given has no space.").toContain(
        " ",
    );
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    // A book with one narrated page: the narration is what makes Bloom mix the sound into the
    // recorded video, the step that BL-12027 broke.
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
    await addPage(page, "Just Text", 1);
    const contentPages = await getContentPages(page);
    expect(contentPages.length).toBe(1);
    await goToPage(page, contentPages[0].id);
    await typeInGroup(page, ".bloom-translationGroup", "en", "Hello.");
    await openToolboxWithTalkingBook(page);
    expect(
        (await getNarrationSentences(page)).map((s) => s.languageTag),
        "The Talking Book tool did not mark the sentence.",
    ).toEqual(["en"]);
    await addNarration(page, await findBookFolder(page, BOOK_TITLE), "en");
    // Leave the page, which makes Bloom write it to the file.
    const cover = (await getPages(page)).find((p) => !p.isContentPage);
    await goToPage(page, cover!.id);

    await showAudioVideoPreview(page);
    const videoFilesBefore = new Set(
        filesUnder(tempDir).filter((f) => f.endsWith(".mp4")),
    );

    await page
        .getByRole("button", {
            name: await getUiString(
                page,
                "PublishTab.RecordVideo.Record",
                "Record",
            ),
            exact: true,
        })
        .click();

    // Bloom plays the book in a window of its own while ffmpeg records it, then mixes the
    // narration in, saying what it is doing in a progress box, which offers Close once Bloom is
    // done, whether or not it managed.
    const progressLog = page.getByTestId("progress-box-log");
    const progressDialog = page
        .getByRole("dialog")
        .filter({ has: progressLog });
    const close = progressDialog.getByRole("button", {
        name: await getUiString(page, "Common.Close", "Close"),
        exact: true,
    });
    await expect(close, "Bloom never finished making the video").toBeVisible({
        timeout: slowed(240000),
    });
    const messages = (await progressLog.locator("p").allInnerTexts()).map((m) =>
        m.trim(),
    );
    expect(
        messages.filter((m) => /fail|error|denied/i.test(m)),
        `Making the video reported a problem. The progress box said:\n${messages.join("\n")}`,
    ).toEqual([]);
    await realClick(close);
    await expect(progressDialog, "the progress box did not close").toBeHidden();

    // Play Recording comes on only once Bloom has a whole video, narration and all, to play.
    await expect(
        page.getByRole("button", {
            name: await getUiString(
                page,
                "PublishTab.RecordVideo.Play",
                "Play Recording",
            ),
            exact: true,
        }),
        `Bloom has no video to play. The progress box said:\n${messages.join("\n")}`,
    ).toBeEnabled();

    // The finished video is in the temp folder with the space, with the narration mixed in. The
    // screen recording that Bloom starts from has no sound, so a video with a sound track is one
    // that went through the merge.
    const newVideos = filesUnder(tempDir).filter(
        (f) => f.endsWith(".mp4") && !videoFilesBefore.has(f),
    );
    expect(
        newVideos.filter(hasSoundTrack),
        `Bloom made no video with the narration in it in its temp folder ${tempDir}. ` +
            `New videos there: ${JSON.stringify(newVideos)}`,
    ).not.toEqual([]);
});

/**
 * Whether an MP4 file has a sound track: one of its tracks has a handler ("hdlr") box whose
 * handler type is "soun". The box is the four bytes "hdlr", four of version and flags, four
 * unused, then the type.
 */
function hasSoundTrack(mp4Path: string): boolean {
    return /hdlr[\s\S]{8}soun/.test(
        fs.readFileSync(mp4Path).toString("latin1"),
    );
}
