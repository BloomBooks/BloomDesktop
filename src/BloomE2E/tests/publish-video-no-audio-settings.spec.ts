// Publish > Audio or Video for a book that has no narration: the Format menu offers "Mp3 Audio" but
// will not take it, because an audio file of a book with nothing to hear would be empty; the video
// formats record at the sizes that the menu gives for them; and with no narration to wait for,
// each page of the video lasts as long as the page-turn setting says (3 seconds unless changed).
//
// Automates the manual test "No-Audio Video Settings" (Test Case ID 229).
//
// What the tests check of each of the case's "Verify" lines:
// - "mp3 output is disabled": the first test chooses Mp3 Audio in the Format menu of a book with
//   no narration, and Bloom keeps a video format. Mp3 Audio is a menu item that Bloom disables
//   itself (AudioVideoOptionsGroup.tsx asks publish/av/isMP3FormatSupported and puts any other
//   format back when it is chosen), so a choice is the only way to see that it is disabled. Then
//   the test narrates a page and chooses Mp3 Audio again, which Bloom now keeps: that shows that
//   the first refusal came from the missing audio.
// - "video dimensions correspond to output settings": the second test records the book once as
//   Facebook and once as Feature Phone, and expects each video's picture to be the size that
//   publish/av/getUpdatedFormatDimensions gives for that format, which is what the Format menu
//   shows for it (the "Actual" size where the screen is too small for the ideal one).
// - "pages turn with the selected frequency (default is every 3 seconds)": the first test reads
//   the 3-second default from a book that has never had the setting changed. The second test
//   records the Facebook video at that default and the Feature Phone video at 2 seconds, and
//   expects each video to last about as many page turns as the book has pages, at that video's
//   setting.
//
// Recording captures the real screen, in a window of Bloom's own on top of every other, and
// Bloom refuses to record at a display scaling other than 100%. So the second test runs where
// Bloom behaves as it does for a user, on CI or with BLOOM_E2E_DONT_DISTURB=0, and the first one
// runs everywhere.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { apiGetJson, getUiString } from "../helpers/api";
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
import {
    addNarration,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getMp4DurationSeconds, getMp4VideoSize } from "../helpers/videos";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-no-audio-settings",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // Bloom keeps the videos it records in its temp folder, where the second test finds them. A
    // folder of the test's own keeps other programs' files out of that search.
    tempFolderName: "TempNoAudio",
});

const BOOK_TITLE = "No Audio Video";
const LANG = "en";
/** The page-turn setting that a book has before anyone changes it. */
const DEFAULT_PAGE_TURN_DELAY = 3;
/** The page-turn setting that the Feature Phone video is recorded at. */
const FEATURE_PHONE_PAGE_TURN_DELAY = 2;

/** One format's sizes, as publish/av/getUpdatedFormatDimensions gives them. */
interface IFormatDimensions {
    format: string;
    desiredWidth: number;
    desiredHeight: number;
    actualWidth: number;
    actualHeight: number;
}

/**
 * Make a book with a title and two pages of text and no narration, show its last page and then
 * its cover, which makes Bloom write the last page to the file, and return the content pages.
 */
async function makeBookWithoutAudio(page: Page) {
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", LANG, BOOK_TITLE);
    await addPage(page, "Just Text", 2);
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "test setup: the book should have two content pages",
    ).toBe(2);
    for (const [index, contentPage] of contentPages.entries()) {
        await goToPage(page, contentPage.id);
        await typeInGroup(
            page,
            ".bloom-translationGroup",
            LANG,
            `Page ${index + 1} has words and no sound.`,
        );
    }
    const cover = (await getPages(page)).find((p) => !p.isContentPage);
    await goToPage(page, cover!.id);
    return contentPages;
}

/** Each format of the Format menu: its localization id and English label. */
const kFormatLabels: Record<string, { l10nId: string; english: string }> = {
    facebook: {
        l10nId: "PublishTab.RecordVideo.Facebook",
        english: "Facebook",
    },
    feature: {
        l10nId: "PublishTab.RecordVideo.FeaturePhone",
        english: "Feature Phone",
    },
    youtube: { l10nId: "PublishTab.RecordVideo.YouTube", english: "YouTube" },
    mp3: { l10nId: "PublishTab.RecordVideo.Mp3", english: "Mp3 Audio" },
};

/**
 * Choose `format` (such as "mp3") in the Audio or Video screen's Format menu, as a person does,
 * and return the format that Bloom then keeps for recording the book.
 *
 * Choosing another format makes the screen post its settings to publish/av/settings; for a format
 * that Bloom refuses (Mp3 Audio for a book with no narration), the screen then posts a video format
 * in its place, in the same click. So Bloom has settled once the screen has posted at least once
 * since the choice, no post is still on its way, and the menu shows the format that Bloom keeps.
 * Choosing the format already chosen changes nothing, and the screen posts nothing.
 */
async function chooseFormat(page: Page, format: string): Promise<string> {
    const labelOf = (f: string) =>
        getUiString(page, kFormatLabels[f].l10nId, kFormatLabels[f].english);
    const mustPost = (await getAudioVideoSettings(page)).format !== format;
    // The menu's button shows the chosen format's label, and opens a list of every format.
    const formatButton = page
        .locator(".MuiSelect-select")
        .filter({ has: page.locator("img, svg") })
        .first();
    await formatButton.click();
    const list = page.getByRole("listbox");
    await expect(list, "The Format menu did not open").toBeVisible({
        timeout: slowed(15000),
    });

    let posted = 0;
    let unfinished = 0;
    const isSettingsPost = (r: Request) =>
        r.method() === "POST" && r.url().includes("publish/av/settings");
    const onRequest = (r: Request) => {
        if (isSettingsPost(r)) {
            posted++;
            unfinished++;
        }
    };
    const onDone = (r: Request) => {
        if (isSettingsPost(r)) unfinished--;
    };
    page.on("request", onRequest);
    page.on("requestfinished", onDone);
    page.on("requestfailed", onDone);
    try {
        await list.getByRole("option", { name: await labelOf(format) }).click();
        await expect(list, "The Format menu did not close").toBeHidden({
            timeout: slowed(15000),
        });
        let kept = "";
        await expect
            .poll(
                async () => {
                    if (mustPost && posted === 0)
                        return "the screen has not posted the choice";
                    if (unfinished > 0)
                        return "a post of the settings is on its way";
                    kept = (await getAudioVideoSettings(page)).format;
                    const shown = (await formatButton.innerText()).trim();
                    return shown === (await labelOf(kept))
                        ? "settled"
                        : `the menu shows "${shown}" while Bloom keeps ${kept}`;
                },
                {
                    timeout: slowed(30000),
                    message: `Bloom's format never settled after choosing ${format}`,
                },
            )
            .toBe("settled");
        return kept;
    } finally {
        page.off("request", onRequest);
        page.off("requestfinished", onDone);
        page.off("requestfailed", onDone);
    }
}

/** Every file under `folder`, at any depth, whose name ends with `extension`. */
function filesUnder(folder: string, extension: string): string[] {
    return fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
        .map((entry) => Path.join(entry.parentPath, entry.name));
}

test("Mp3 Audio cannot be chosen for a book without narration, and pages turn every 3 seconds unless changed [Test Case ID 229]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const contentPages = await step(
        "Make a book with two pages of text and no narration",
        () => makeBookWithoutAudio(page),
    );
    if (!contentPages) throw new Error("The book was not made.");

    await step(
        "On the Audio or Video screen, choose Mp3 Audio: Bloom keeps a video format",
        async () => {
            await showAudioVideoPreview(page);
            expect(
                (await getAudioVideoSettings(page)).pageTurnDelay,
                "A book whose page-turn setting nobody changed should turn its pages every 3 seconds",
            ).toBe(DEFAULT_PAGE_TURN_DELAY);
            expect(
                (await getAudioVideoSettings(page)).format,
                "test setup: a new book should start with a video format",
            ).not.toBe("mp3");
            expect(
                await chooseFormat(page, "mp3"),
                "Bloom took Mp3 Audio for a book that has no narration",
            ).not.toBe("mp3");
        },
    );

    await step(
        "Narrate a page and choose Mp3 Audio again: Bloom now keeps it",
        async () => {
            await switchTab(page, "edit");
            await goToPage(page, contentPages[0].id);
            await openToolboxWithTalkingBook(page);
            await addNarration(
                page,
                await findBookFolder(page, BOOK_TITLE),
                LANG,
            );
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            await showAudioVideoPreview(page);
            expect(
                await chooseFormat(page, "mp3"),
                "Bloom did not take Mp3 Audio even for a narrated book, so its refusal for the book without narration says nothing",
            ).toBe("mp3");
        },
    );
});

test("a book without narration records as Facebook and as Feature Phone at the sizes the Format menu gives, a page per page-turn setting [Test Case ID 229]", async ({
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
    test.setTimeout(slowed(900000));
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const tempDir = bloomApp.tempDir!;

    await step("Make a book with two pages of text and no narration", () =>
        makeBookWithoutAudio(page),
    );
    await showAudioVideoPreview(page);
    expect(
        (await getAudioVideoSettings(page)).pageTurnDelay,
        "A book whose page-turn setting nobody changed should turn its pages every 3 seconds",
    ).toBe(DEFAULT_PAGE_TURN_DELAY);
    // The video version of the book: its cover, the two content pages, and any end pages. The
    // Record These Pages slider has a position for each.
    const slider = page.locator(
        '.MuiSlider-root:has(input[type="range"][data-index="1"])',
    );
    const pageCount =
        Number(
            await slider.locator('input[data-index="1"]').getAttribute("max"),
        ) + 1;
    expect(
        pageCount,
        "test setup: the video should have at least the cover and the two content pages",
    ).toBeGreaterThanOrEqual(3);

    /**
     * Choose a format, turn pages every `delay` seconds, record the book, and return the format's
     * sizes as the Format menu gives them and the video that Bloom made, which it keeps in its
     * temp folder with `extension`.
     */
    const recordAs = async (
        format: string,
        extension: string,
        delay: number,
    ) => {
        const label = kFormatLabels[format].english;
        expect(
            await chooseFormat(page, format),
            `Bloom did not keep the ${label} format`,
        ).toBe(format);
        // The screen posts all its settings when the format changes, so the page-turn setting is
        // changed after the format. Its slider is not what the case tests.
        if ((await getAudioVideoSettings(page)).pageTurnDelay !== delay)
            await setAudioVideoSettings(page, { pageTurnDelay: delay });
        expect(
            (await getAudioVideoSettings(page)).pageTurnDelay,
            `Bloom did not keep the page-turn setting of ${delay} s`,
        ).toBe(delay);
        const dimensions = (
            await apiGetJson<IFormatDimensions[]>(
                page,
                "publish/av/getUpdatedFormatDimensions",
            )
        ).find((d) => d.format === format);
        expect(
            dimensions,
            `Bloom gave no sizes for the ${label} format`,
        ).toBeDefined();
        const before = new Set(filesUnder(tempDir, extension));
        await recordAudioVideo(page);
        const made = filesUnder(tempDir, extension).filter(
            (f) => !before.has(f),
        );
        // Bloom records the screen to one temp file and writes the finished video to another; the
        // finished one is the last written.
        expect(
            made,
            `Bloom made no ${extension} video in its temp folder ${tempDir}`,
        ).not.toEqual([]);
        const newest = made.reduce((a, b) =>
            fs.statSync(a).mtimeMs >= fs.statSync(b).mtimeMs ? a : b,
        );
        return { dimensions: dimensions!, video: fs.readFileSync(newest) };
    };

    /** Expect `video` to last about `pageCount` page turns of `delay` seconds. */
    const expectPageTurnsOf = (video: Buffer, delay: number, label: string) => {
        const seconds = getMp4DurationSeconds(video);
        const expected = pageCount * delay;
        // The recording starts and stops a little earlier or later each time; half a page turn
        // either way still tells one setting from another.
        expect(
            Math.abs(seconds - expected),
            `The ${label} video of ${pageCount} pages with no narration, turned every ${delay} s, should last about ${expected} s, but lasts ${seconds} s`,
        ).toBeLessThan((pageCount * delay) / 6 + 1);
    };

    const facebook = await step(
        "Record the book as Facebook, turning pages every 3 seconds",
        () => recordAs("facebook", ".mp4", DEFAULT_PAGE_TURN_DELAY),
    );
    if (!facebook) throw new Error("The Facebook video was not recorded.");
    expect(
        getMp4VideoSize(facebook.video),
        "The Facebook video is not the size that the Format menu gives for Facebook",
    ).toEqual({
        width: facebook.dimensions.actualWidth,
        height: facebook.dimensions.actualHeight,
    });
    expectPageTurnsOf(facebook.video, DEFAULT_PAGE_TURN_DELAY, "Facebook");

    const featurePhone = await step(
        "Record the book as Feature Phone, turning pages every 2 seconds",
        () => recordAs("feature", ".3gp", FEATURE_PHONE_PAGE_TURN_DELAY),
    );
    if (!featurePhone)
        throw new Error("The Feature Phone video was not recorded.");
    expect(
        getMp4VideoSize(featurePhone.video),
        "The Feature Phone video is not the size that the Format menu gives for Feature Phone",
    ).toEqual({
        width: featurePhone.dimensions.actualWidth,
        height: featurePhone.dimensions.actualHeight,
    });
    expectPageTurnsOf(
        featurePhone.video,
        FEATURE_PHONE_PAGE_TURN_DELAY,
        "Feature Phone",
    );
});
