// Publishing a narrated book whose text scrolls in every format that Publish > Audio or Video
// offers: Facebook, Feature Phone, YouTube and Mp3 Audio.
//
// Automates the manual test "Publish Video All Formats" (Test Case ID 234). The case asks for
// "an audio book with scrolling text": the test makes a Device 16x9 Portrait book whose one page
// has more narrated lines than its text box can show, so the box scrolls as Bloom Player reads it.
//
// What the test checks of each of the case's "Verify" lines:
// - "Ensure preview doesn't choke": the preview plays the whole book to its end.
// - "Ensure you publish to all formats": for each format, chosen in the Format menu as a person
//   chooses it, Bloom records the book, says nothing failed, and Save... writes a file named for
//   the book's title, of that format's kind: an H.264 MP4 with the narration's sound track for
//   Facebook and YouTube, an H.263 3GP with the sound track for Feature Phone, and an MP3 that
//   lasts as long as the narration for Mp3 Audio.
//
// Left to a person: that the text scrolls smoothly and in step with the narration, and how each
// file looks and sounds when played.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { getUiString } from "../helpers/api";
import {
    audioVideoScreenButton,
    getAudioVideoSettings,
    playAudioVideoPreviewToTheEnd,
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    clickInGroup,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    fillTextBoxPastItsBottom,
    getTextBoxView,
} from "../helpers/overflowMarks";
import { setPageSize } from "../helpers/pageSize";
import {
    addNarration,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getMp4DurationSeconds, getMp4TrackKinds } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-all-formats",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "All Formats Book";
const L1 = "en";
/** The sample narration that addNarration gives each sentence, and how long it plays. */
const SAMPLE_SECONDS = 1.6;

interface IFormat {
    /** The format's value in Bloom's settings. */
    format: string;
    /** The localization id and English label of the format in the Format menu. */
    l10nKey: string;
    label: string;
    /** The extension of the file that Bloom saves. */
    extension: string;
    /** The sample entry of the video track's codec in the file, or undefined for audio alone. */
    videoCodec?: string;
}

const FORMATS: IFormat[] = [
    {
        format: "facebook",
        l10nKey: "PublishTab.RecordVideo.Facebook",
        label: "Facebook",
        extension: ".mp4",
        videoCodec: "avc1",
    },
    {
        format: "feature",
        l10nKey: "PublishTab.RecordVideo.FeaturePhone",
        label: "Feature Phone",
        extension: ".3gp",
        videoCodec: "s263",
    },
    {
        format: "youtube",
        l10nKey: "PublishTab.RecordVideo.YouTube",
        label: "YouTube",
        extension: ".mp4",
        videoCodec: "avc1",
    },
    {
        format: "mp3",
        l10nKey: "PublishTab.RecordVideo.Mp3",
        label: "Mp3 Audio",
        extension: ".mp3",
    },
];

/**
 * Choose `format` in the Audio or Video screen's Format menu, as a person does, and wait until
 * Bloom keeps it.
 */
async function chooseFormat(page: Page, format: IFormat): Promise<void> {
    const current = (await getAudioVideoSettings(page)).format;
    const currentItem = FORMATS.find((f) => f.format === current);
    if (!currentItem)
        throw new Error(`Bloom has the unknown format "${current}" chosen.`);
    if (current === format.format) return;
    await page
        .locator(".MuiSelect-select")
        .filter({
            hasText: await getUiString(
                page,
                currentItem.l10nKey,
                currentItem.label,
            ),
        })
        .click();
    await page
        .getByRole("option")
        .filter({
            hasText: await getUiString(page, format.l10nKey, format.label),
        })
        .click();
    await expect
        .poll(async () => (await getAudioVideoSettings(page)).format, {
            timeout: slowed(30000),
            message: `Bloom did not keep the format ${format.label}`,
        })
        .toBe(format.format);
}

/**
 * Press Save..., answer the Save As dialog with `filePath`, wait until Bloom has written the whole
 * file there, and return the name that the dialog suggested and the file's bytes. `isWhole` says
 * whether bytes read from the file are a whole file of the kind expected.
 */
async function saveRecording(
    page: Page,
    bloomPid: number,
    filePath: string,
    isWhole: (bytes: Buffer) => boolean,
): Promise<{ suggested: string; bytes: Buffer }> {
    const foregroundBefore = await getForegroundWindow();
    await (
        await audioVideoScreenButton(page, "PublishTab.Save", "Save...")
    ).click();
    const suggested = await answerSaveAsDialog(
        bloomPid,
        filePath,
        slowed(120000),
        foregroundBefore,
    );
    // Bloom copies the file there after the dialog closes (RecordVideoWindow.SaveVideo).
    await expect
        .poll(
            () => {
                if (!fs.existsSync(filePath)) return "no file";
                try {
                    return isWhole(fs.readFileSync(filePath))
                        ? "whole"
                        : "not whole";
                } catch (e) {
                    return String(e);
                }
            },
            {
                timeout: slowed(60000),
                message: `Bloom did not finish writing ${filePath}.`,
            },
        )
        .toBe("whole");
    return { suggested, bytes: fs.readFileSync(filePath) };
}

/** Whether the bytes are a whole MP4 or 3GP file: one whose movie header can be read. */
function isWholeMovie(bytes: Buffer): boolean {
    getMp4DurationSeconds(bytes);
    return true;
}

/**
 * The sample entry types of the tracks in an MP4 or 3GP file (`moov/trak/mdia/minf/stbl/stsd`):
 * after the stsd box's version and flags (4 bytes), its entry count (4) and the first entry's
 * size (4) comes the entry's type, which names the codec, such as "avc1" for H.264 or "s263" for
 * H.263.
 */
function getSampleEntryTypes(movie: Buffer): string[] {
    return [...movie.toString("latin1").matchAll(/stsd[\s\S]{12}(.{4})/g)].map(
        (m) => m[1],
    );
}

/**
 * How many seconds an MP3 file of Bloom's plays: its size after any ID3 tag, at the constant
 * 64 kbps that Bloom records MP3 at (the Format menu's "64 kbps"). Throws when the file does not
 * start with an MP3 frame after the tag.
 */
function getMp3Seconds(mp3: Buffer): number {
    let start = 0;
    if (mp3.toString("latin1", 0, 3) === "ID3") {
        // The tag's size is four 7-bit bytes after its 6-byte start, not counting its 10-byte header.
        const size = (mp3[6] << 21) | (mp3[7] << 14) | (mp3[8] << 7) | mp3[9];
        start = 10 + size;
    }
    if (
        mp3.length < start + 2 ||
        mp3[start] !== 0xff ||
        (mp3[start + 1] & 0xe0) !== 0xe0
    )
        throw new Error(
            `The file has no MP3 frame at byte ${start}; it starts with ${mp3.toString("hex", 0, 16)}.`,
        );
    return ((mp3.length - start) * 8) / 64000;
}

test("a narrated book with scrolling text previews to its end and publishes in every audio and video format [Test Case ID 234]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // Save... asks for the file in the native Save As dialog, which Windows activates whatever
    // --dont-disturb says, so this would take the developer's keyboard. It runs where Bloom
    // behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
    test.skip(
        launchWithDontDisturb(),
        "The Save As dialog would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
    );
    test.setTimeout(slowed(1200000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const outputFolder = testInfo.outputPath("saved-files");
    fs.mkdirSync(outputFolder, { recursive: true });

    const sentenceCount = await step(
        `Make a Device 16x9 Portrait book titled "${BOOK_TITLE}" whose page has more narrated lines than its text box shows`,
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
            await setPageSize(page, "Device16x9Portrait");
            const box = await clickInGroup(page, ".bloom-translationGroup", L1);
            await fillTextBoxPastItsBottom(page, box, "lines of text", 2);
            expect(
                (await getTextBoxView(box)).hidden,
                "test setup: the text box should hold more than it shows, so that its text scrolls",
            ).toBeGreaterThan(0);
            await openToolboxWithTalkingBook(page);
            const ids = await addNarration(
                page,
                await findBookFolder(page, BOOK_TITLE),
                L1,
            );
            // Leave the page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            return ids.length;
        },
    );
    if (!sentenceCount) throw new Error("The book was not made.");
    const narrationSeconds = sentenceCount * SAMPLE_SECONDS;

    await step("Preview the book and play it to its end", async () => {
        // The cover and end pages have no narration; a short delay keeps each recording short.
        // It is set up through the API, since its slider is not what the case tests.
        await setAudioVideoSettings(page, { pageTurnDelay: 1, pageRange: [] });
        await showAudioVideoPreview(page);
        await playAudioVideoPreviewToTheEnd(page);
    });

    for (const format of FORMATS) {
        await step(
            `Choose ${format.label}, record the book, and save it`,
            async () => {
                await chooseFormat(page, format);
                await recordAudioVideo(page);
                // Bloom suggests the name that the book's last file of the same kind was saved
                // under (FilePathMemory), and the title before there is one. Facebook and YouTube
                // both save an .mp4, so each file is saved under the title, in a folder of its
                // own, and the title is what every format should suggest.
                const formatFolder = Path.join(outputFolder, format.format);
                fs.mkdirSync(formatFolder, { recursive: true });
                const filePath = Path.join(
                    formatFolder,
                    `${BOOK_TITLE}${format.extension}`,
                );
                const saved = await saveRecording(
                    page,
                    bloomApp.bloomPid,
                    filePath,
                    format.videoCodec
                        ? isWholeMovie
                        : (bytes) => getMp3Seconds(bytes) > 0,
                );
                // Windows leaves the extension out of the box where Explorer hides known
                // extensions.
                expect(
                    saved.suggested.replace(
                        new RegExp(`\\${format.extension}$`, "i"),
                        "",
                    ),
                    `For ${format.label}, the Save As dialog should suggest the book's title as the file's name`,
                ).toBe(BOOK_TITLE);
                if (format.videoCodec) {
                    expect(
                        getMp4TrackKinds(saved.bytes).sort(),
                        `The ${format.label} video should have a picture and the narration's sound`,
                    ).toEqual(["soun", "vide"]);
                    expect(
                        getSampleEntryTypes(saved.bytes),
                        `The ${format.label} video should be encoded with ${format.videoCodec}`,
                    ).toContain(format.videoCodec);
                    expect(
                        getMp4DurationSeconds(saved.bytes),
                        `The ${format.label} video should last at least as long as the narration`,
                    ).toBeGreaterThan(narrationSeconds - 1);
                } else {
                    const seconds = getMp3Seconds(saved.bytes);
                    // Mp3 turns pages with no narration at once, so the file lasts about as long
                    // as the narration.
                    expect(
                        seconds,
                        `The MP3 should last about as long as the narration's ${narrationSeconds} s`,
                    ).toBeGreaterThan(narrationSeconds - 1);
                    expect(
                        seconds,
                        `The MP3 should last about as long as the narration's ${narrationSeconds} s`,
                    ).toBeLessThan(narrationSeconds + 10);
                }
            },
        );
    }
});
