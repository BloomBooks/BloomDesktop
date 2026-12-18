// Publish > Audio or Video as Feature Phone, for a narrated book at each page size and orientation
// that the case names: A5 and Device 16x9, each in portrait and in landscape.
//
// Automates part of the manual test "Feature Phone Video Check" (Test Case ID 241).
//
// What the test checks of each of the case's "Verify" lines:
// - "Test at least A5, 16x9, portrait, landscape": the test records the same narrated book as
//   Feature Phone at A5 Portrait, A5 Landscape, Device 16x9 Portrait and Device 16x9 Landscape.
//   For each, Bloom must make a 3GP video that a feature phone can play: H.263 pictures of
//   352x288 (CIF, one of the few sizes that the first H.263 allows, whatever the book's
//   orientation), shown at that size with square pixels, an AAC sound track at 8000 samples a
//   second, and a length of at least the narration's.
// - "Make sure that videos put on a feature phone look right, sound right": left to a person.
//   Only a person with a real feature phone can judge how the video looks and sounds on it.
//
// Recording captures the real screen, in a window of Bloom's own on top of every other, and
// Bloom refuses to record at a display scaling other than 100%. So the test runs where Bloom
// behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { getUiString } from "../helpers/api";
import {
    getAudioVideoSettings,
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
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
import { setPageSize } from "../helpers/pageSize";
import {
    addNarration,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import {
    getMp4Audio,
    getMp4DurationSeconds,
    getMp4VideoEncoding,
    getMp4VideoSize,
} from "../helpers/videos";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-feature-phone-layouts",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // Bloom keeps the videos it records in its temp folder, where the test finds them. A folder of
    // the test's own keeps other programs' files out of that search.
    tempFolderName: "TempFeaturePhone",
});

const BOOK_TITLE = "Feature Phone Book";
const L1 = "en";
/** The sample narration that addNarration gives each sentence, and how long it plays. */
const SAMPLE_SECONDS = 1.6;

/** The page sizes and orientations that the case asks for, by their layout ids. */
const LAYOUTS = [
    "A5Portrait",
    "A5Landscape",
    "Device16x9Portrait",
    "Device16x9Landscape",
    "A5Portrait",
];

/**
 * Choose Feature Phone in the Audio or Video screen's Format menu, as a person does, and wait
 * until Bloom keeps it.
 */
async function chooseFeaturePhone(page: Page): Promise<void> {
    if ((await getAudioVideoSettings(page)).format === "feature") return;
    // The menu's button shows the chosen format's label, and opens a list of every format.
    await page
        .locator(".MuiSelect-select")
        .filter({ has: page.locator("img, svg") })
        .first()
        .click();
    await page
        .getByRole("listbox")
        .getByRole("option", {
            name: await getUiString(
                page,
                "PublishTab.RecordVideo.FeaturePhone",
                "Feature Phone",
            ),
        })
        .click();
    await expect
        .poll(async () => (await getAudioVideoSettings(page)).format, {
            timeout: slowed(30000),
            message: "Bloom did not keep the format Feature Phone",
        })
        .toBe("feature");
}

/** Every file under `folder`, at any depth, whose name ends with `extension`. */
function filesUnder(folder: string, extension: string): string[] {
    return fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
        .map((entry) => Path.join(entry.parentPath, entry.name));
}

test("a narrated book records as a Feature Phone video of 352x288 H.263 with 8 kHz sound at A5 and 16x9, portrait and landscape [Test Case ID 241]", async ({
    bloomApp,
    step,
}) => {
    // Recording captures the real screen in a window that Bloom puts on top of every other, which
    // would take the developer's screen, and Bloom refuses to record at a display scaling other
    // than 100%. It runs where Bloom behaves as it does for a user: on CI, or with
    // BLOOM_E2E_DONT_DISTURB=0.
    test.skip(
        launchWithDontDisturb(),
        "Recording would take the developer's screen; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
    );
    test.setTimeout(slowed(1200000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const tempDir = bloomApp.tempDir!;

    const made = await step(
        `Make a book titled "${BOOK_TITLE}" with one narrated page`,
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", L1, BOOK_TITLE);
            await addPage(page, "Just Text", 1);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "test setup: the book should have one content page",
            ).toBe(1);
            await goToPage(page, contentPages[0].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                "This book plays on a feature phone. It has two sentences.",
            );
            await openToolboxWithTalkingBook(page);
            const ids = await addNarration(
                page,
                await findBookFolder(page, BOOK_TITLE),
                L1,
            );
            return { contentPageId: contentPages[0].id, sentences: ids.length };
        },
    );
    if (!made) throw new Error("The book was not made.");
    expect(
        made.sentences,
        "test setup: the page should have narrated sentences",
    ).toBeGreaterThan(0);
    const narrationSeconds = made.sentences * SAMPLE_SECONDS;

    for (const layout of LAYOUTS) {
        await step(
            `Draw the book at ${layout}, record it as Feature Phone, and check the video`,
            async () => {
                await switchTab(page, "edit");
                await goToPage(page, made.contentPageId);
                await setPageSize(page, layout);
                // Leave the page, which makes Bloom write it to the file.
                const cover = (await getPages(page)).find(
                    (p) => !p.isContentPage,
                );
                await goToPage(page, cover!.id);

                await showAudioVideoPreview(page);
                await chooseFeaturePhone(page);
                // The cover and end pages have no narration; a short delay keeps each recording
                // short. It is set up through the API, since its slider is not what the case
                // tests, and after the format, since the screen posts all its settings when the
                // format changes.
                await setAudioVideoSettings(page, {
                    pageTurnDelay: 1,
                    pageRange: [],
                });
                const before = new Set(filesUnder(tempDir, ".3gp"));
                await recordAudioVideo(page);
                const madeFiles = filesUnder(tempDir, ".3gp").filter(
                    (f) => !before.has(f),
                );
                expect(
                    madeFiles,
                    `At ${layout}, Bloom made no .3gp video in its temp folder ${tempDir}`,
                ).not.toEqual([]);
                // Bloom records the screen to one temp file and writes the finished video to
                // another; the finished one is the last written.
                const newest = madeFiles.reduce((a, b) =>
                    fs.statSync(a).mtimeMs >= fs.statSync(b).mtimeMs ? a : b,
                );
                const video = fs.readFileSync(newest);

                expect.soft(
                    getMp4VideoEncoding(video),
                    `At ${layout}, the Feature Phone video should be H.263 (s263) pictures of 352x288, the size that H.263 allows`,
                ).toEqual({ codec: "s263", width: 352, height: 288 });
                expect.soft(
                    getMp4VideoSize(video),
                    `At ${layout}, the Feature Phone video should be shown at 352x288, with square pixels, so that the book is not stretched`,
                ).toEqual({ width: 352, height: 288 });
                expect.soft(
                    getMp4Audio(video),
                    `At ${layout}, the Feature Phone video should carry the narration as AAC at 8000 samples a second`,
                ).toEqual({ codec: "mp4a", sampleRate: 8000 });
                expect.soft(
                    getMp4DurationSeconds(video),
                    `At ${layout}, the Feature Phone video should last at least as long as the narration's ${narrationSeconds} s`,
                ).toBeGreaterThan(narrationSeconds - 1);
            },
        );
    }
});
