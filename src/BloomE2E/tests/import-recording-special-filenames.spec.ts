// Import Recording takes an mp3 whose file name holds characters that mean something in a URL or
// to the shell -- "+", "%", "#", "&", ";" -- or that are not ASCII, and the narration it makes
// plays back.
//
// Automates the manual test "Import Audio Special Filenames" (Test Case ID 493).
//
// Such names are a risk because the tool hands the chosen path to Bloom URL-encoded
// (audioRecording.ts importRecordingAsync posts it to fileIO/copyFile, which decodes it): a "+"
// read as a space, or a "%41" decoded a second time, names a file that is not there, and nothing
// is imported.
//
// Each name gets its own page, and each file holds different audio (the suite's sample repeated a
// different number of times), so a test can tell which file became which page's narration, and
// which one the tool played. A play is read from the toolbox's player: the file it started (Bloom
// names a narration file after the id of the text box it narrates), and the length of the audio
// it played to its end.
//
// Not checked: the case asks the tester to watch Bloom's Performance Measuring while doing this;
// that is a person's look at memory and timing, not a pass/fail check of the import.
//
// Import Recording is a Pro feature, so the last test takes the subscriber's book below Pro, as
// .claude/skills/add-e2e-test/SKILL.md asks for every gated feature: someone with no subscription
// makes a book from it, translates its text, plays the imported narration and publishes it to
// BloomPUB and PDF, while Import Recording stays out of reach; and the subscriber's own book still
// publishes, with its narration, below Pro.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { expectPreviewPageToPlayRecordings } from "../helpers/bloomPlayer";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    getFeatureStatus,
    restartWithCollectionSettings,
    setBranding,
} from "../helpers/collectionSettings";
import { closeFormatDialog, openFormatDialog } from "../helpers/formatDialog";
import { choosePdfMode, getPdfPreviewPageCount } from "../helpers/pdfPrint";
import {
    isPublishingBlockedNoticeShowing,
    openPublishDestination,
    openPublishTab,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    expectNarrationToBe,
    getCurrentAudioSegmentText,
    getNarrationSentences,
    importNarration,
    isImportRecordingEnabled,
    measureMp3Duration,
    narrationFilePath,
    openToolboxWithTalkingBook,
    playCurrentNarration,
    sampleNarrationFile,
    isRecordingModeWithheldBySubscription,
} from "../helpers/talkingBook";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "import-recording-special-filenames",
        languages: ["en"],
    },
});

const kGroup = ".bloom-translationGroup";

/**
 * The names of the files imported, one per page. Each is a name Windows allows, holding characters
 * that a URL, a query string or a decoder treats specially.
 */
const kFileNames = [
    // A "+" is a space to a form decoder.
    "plus+sign+take+1.mp3",
    // A "%41" or "%2B" decoded twice becomes "A" or "+".
    "percent 100% %41 %2B.mp3",
    // "#" ends a URL's path, "&" and ";" split a query, and the rest are quoted or reserved.
    "hash # amp & semi; comma, (paren) [bracket] 'apos' ~tilde $dollar =equals @at !bang.mp3",
    // Accented, non-Latin and combining characters.
    "naïve café ünï 日本語 नमस्ते.mp3",
];

test("imports and plays recordings whose file names hold special characters [Test Case ID 493]", async ({
    page,
}) => {
    test.setTimeout(slowed(600000));

    // Import Recording is a Pro-tier feature (FeatureRegistry's WholeTextBoxAudio).
    await setBranding(page, "Sample-Pro");

    // The files to import, in a folder of their own whose name is special too. File i holds the
    // sample i+1 times over, so each has audio of its own length.
    const sourceFolder = test.info().outputPath("audio+files & más");
    fs.mkdirSync(sourceFolder, { recursive: true });
    const sample = fs.readFileSync(Path.resolve(sampleNarrationFile));
    const sources = kFileNames.map((name, i) => {
        const path = Path.join(sourceFolder, name);
        fs.writeFileSync(
            path,
            Buffer.concat(Array.from({ length: i + 1 }, () => sample)),
        );
        return path;
    });

    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", kFileNames.length);
    await setContentLanguages(page, ["en"]);
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "The book should have one content page per file to import.",
    ).toBe(kFileNames.length);

    // Sanity check: the files differ in length, so a play's length says which file it was.
    const durations: number[] = [];
    for (const source of sources)
        durations.push(await measureMp3Duration(page, source));
    expect(
        new Set(durations.map((d) => d.toFixed(1))).size,
        `The files to import should differ in length: ${durations}`,
    ).toBe(kFileNames.length);

    for (let i = 0; i < kFileNames.length; i++) {
        await test.step(`imports and plays "${kFileNames[i]}"`, async () => {
            await goToPage(page, contentPages[i].id);
            await typeInGroup(
                page,
                kGroup,
                "en",
                `Page ${i + 1} was recorded somewhere else.`,
            );
            await openToolboxWithTalkingBook(page);

            // THE ACTION UNDER TEST: the real Import Recording button, with the chooser answered
            // by the file with the special name.
            await importNarration(page, bookFolder, kGroup, "en", sources[i]);

            // The narration of this page's text box is that file's audio, byte for byte.
            let boxId = "";
            await expect
                .poll(
                    async () => {
                        const sentences = (
                            await getNarrationSentences(page)
                        ).filter((s) => s.languageTag === "en");
                        boxId = sentences.length === 1 ? sentences[0].id : "";
                        return fs.existsSync(
                            narrationFilePath(bookFolder, boxId),
                        );
                    },
                    {
                        timeout: slowed(15000),
                        message: `After importing "${kFileNames[i]}", the text box should be one recordable element with a narration file named after it.`,
                    },
                )
                .toBe(true);
            await expectNarrationToBe(
                bookFolder,
                boxId,
                sources[i],
                `The narration of page ${i + 1} should be the audio of "${kFileNames[i]}".`,
            );

            // And it plays: Check plays the box's narration to its end, and what it played is
            // that file's audio, by its length.
            const plays = await playCurrentNarration(page);
            expect(
                plays.length,
                `Check should play exactly one narration: ${JSON.stringify(plays)}`,
            ).toBe(1);
            expect(
                plays[0].file,
                "Check should play the narration of the text box.",
            ).toBe(boxId);
            expect(
                plays[0].duration,
                `Check should play the audio of "${kFileNames[i]}" (${durations[i]} s).`,
            ).toBeCloseTo(durations[i], 1);
        });
    }
});

/**
 * The id of the one recordable element in `languageTag` on the page being shown, which names its
 * narration file. A text box with a whole-text-box recording is one such element: the box itself.
 * Waits for the Talking Book tool, which must be open, to mark it.
 */
async function getOnlyRecordableId(
    page: Page,
    languageTag: string,
): Promise<string> {
    let id = "";
    await expect
        .poll(
            async () => {
                const ids = (await getNarrationSentences(page))
                    .filter((s) => s.languageTag === languageTag)
                    .map((s) => s.id);
                id = ids.length === 1 ? ids[0] : "";
                return ids;
            },
            {
                timeout: slowed(30000),
                message: `The Talking Book tool should mark one recordable "${languageTag}" element on the page.`,
            },
        )
        .toHaveLength(1);
    return id;
}

// Below Pro, a book whose narration was imported keeps it: the narration plays in the Edit tab and
// in the BloomPUB, the text translates, and the book publishes; only importing more is withheld
// (audioRecording.ts: "If the feature is disabled, we can't record in TextBox mode, but can still
// play back"). The subscriber imports the narration; Bloom then restarts on the same collection
// with no subscription and French as its first language, as for a translator who received the
// book, and puts the collection back as the spec made it at the end, for the tests that follow.
//
// Not checked: recording the translation. Recording needs a microphone (AUTOMATION-DEBT.md); the
// test checks that the French text is offered for recording.
test("below Pro, a book with an imported narration can be translated, played and published, but not given another import [Test Case ID 493]", async ({
    page,
    bloomApp,
    step,
}) => {
    // Two books made, two restarts, two BloomPUB previews and a PDF.
    test.setTimeout(slowed(600000));
    const englishText = "This page was recorded somewhere else.";
    const frenchText = "Cette page a été enregistrée ailleurs.";
    // One of the special names, so that the narration taken below Pro is one such import.
    const fileName = kFileNames[0];

    const original = await step(
        "As the subscriber, make a book and import a narration for its text",
        async () => {
            await setBranding(page, "Sample-Pro");
            const sourceFolder = test.info().outputPath("audio+files & más");
            fs.mkdirSync(sourceFolder, { recursive: true });
            const source = Path.join(sourceFolder, fileName);
            fs.copyFileSync(Path.resolve(sampleNarrationFile), source);

            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text");
            await setContentLanguages(page, ["en"]);
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await typeInGroup(page, kGroup, "en", englishText);
            await openToolboxWithTalkingBook(page);
            await importNarration(page, bookFolder, kGroup, "en", source);
            const boxId = await getOnlyRecordableId(page, "en");
            await expectNarrationToBe(
                bookFolder,
                boxId,
                source,
                `The subscriber's narration should be the audio of "${fileName}".`,
            );
            const duration = await measureMp3Duration(page, source);
            // Leaving the book writes it out; the restart kills Bloom rather than asking it to quit.
            await switchTab(page, "collection");
            return {
                bookFolder,
                pageId: contentPage.id,
                boxId,
                source,
                duration,
            };
        },
    );
    if (!original) throw new Error("The subscriber's book was not made.");

    const belowPro = await step(
        "Restart the collection with no subscription and French first",
        () =>
            restartWithCollectionSettings(bloomApp, {
                languages: ["fr", "en"],
            }),
    );
    if (!belowPro) throw new Error("Bloom never restarted below Pro.");

    await step(
        "Check Import Recording is now above the collection's tier",
        async () => {
            const status = await getFeatureStatus(
                belowPro,
                "WholeTextBoxAudio",
            );
            expect(
                status.enabled,
                `With no subscription, whole-text-box audio should be above the collection's tier. Bloom's whole answer: ${JSON.stringify(status)}`,
            ).toBe(false);
            // The PDF check below finds the Print button by its English name.
            await setUiStateViaApi(bloomApp, "en", false);
        },
    );

    const derivative = await step(
        "Make a book from the subscriber's book, as a translator does, with its narration",
        async () => {
            const folder = await makeBookFromBookInCollection(
                belowPro,
                original.bookFolder,
            );
            await expectNarrationToBe(
                folder,
                original.boxId,
                original.source,
                "The translator's book should hold the subscriber's narration, under the same name.",
            );
            // The new book's pages have ids of their own; its one content page is the copy.
            const contentPages = await getContentPages(belowPro);
            expect(
                contentPages.length,
                "The translator's book should have the subscriber's one content page.",
            ).toBe(1);
            return { folder, pageId: contentPages[0].id };
        },
    );
    if (!derivative) throw new Error("The translator's book was not made.");

    await step(
        "On the page: the text takes a translation, the imported narration plays, and Import Recording is withheld",
        async () => {
            await goToPage(belowPro, derivative.pageId);
            await setContentLanguages(belowPro, ["fr", "en"]);
            await typeInGroup(belowPro, kGroup, "fr", frenchText);
            // The format gear of the box being typed in works below Pro.
            await openFormatDialog(belowPro);
            await closeFormatDialog(belowPro);

            await openToolboxWithTalkingBook(belowPro);
            // The translation is there to be recorded.
            await getOnlyRecordableId(belowPro, "fr");

            await clickInGroup(belowPro, kGroup, "en");
            await expect
                .poll(() => getCurrentAudioSegmentText(belowPro), {
                    timeout: slowed(30000),
                    message:
                        "The Talking Book tool should move to the English text box when it is clicked.",
                })
                .toBe(englishText);
            // What is frozen: whole-text-box mode, which Import Recording works in, is withheld
            // behind the subscription badge, while By Sentence stays open for the translation.
            expect(
                await isRecordingModeWithheldBySubscription(
                    belowPro,
                    "By Whole Text Box",
                ),
                "Below Pro, whole-text-box mode should be withheld behind the subscription badge.",
            ).toBe(true);
            expect(
                await isRecordingModeWithheldBySubscription(
                    belowPro,
                    "By Sentence",
                ),
                "Recording by sentence needs no subscription.",
            ).toBe(false);
            const plays = await playCurrentNarration(belowPro);
            expect(
                plays,
                `Check should play the subscriber's narration of the English box to its end (${original.duration} s).`,
            ).toEqual([
                {
                    file: original.boxId,
                    duration: expect.closeTo(original.duration, 1),
                },
            ]);
            expect(
                await isImportRecordingEnabled(belowPro),
                "Below Pro, Import Recording should not be offered.",
            ).toBe(false);

            // Leaving the page writes it out.
            await switchTab(belowPro, "collection");
        },
    );

    await step(
        "Publish the translator's book: Publish is open, the BloomPUB plays the narration, and a PDF is made",
        async () => {
            await selectBook(belowPro, derivative.folder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                "Whole-text-box audio does not keep a book from being published, so the Publish tab should not block the translator's book.",
            ).toBe(false);
            await openPublishDestination(belowPro, "BloomPUB");
            const player = await showBloomPubPreview(belowPro);
            await expectPreviewPageToPlayRecordings(
                belowPro,
                player,
                derivative.pageId,
                [{ id: original.boxId, text: englishText }],
                "the translator's page, with the subscriber's narration",
            );

            await choosePdfMode(belowPro, "Simple");
            expect(
                await getPdfPreviewPageCount(belowPro),
                "Bloom should make a PDF of the translator's book.",
            ).toBeGreaterThan(0);
        },
    );

    await step(
        "The subscriber's own book below Pro: Publish is open, and the BloomPUB plays the narration",
        async () => {
            await switchTab(belowPro, "collection");
            await selectBook(belowPro, original.bookFolder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                "Whole-text-box audio does not keep a book from being published, so the Publish tab should not block the subscriber's book.",
            ).toBe(false);
            await openPublishDestination(belowPro, "BloomPUB");
            const player = await showBloomPubPreview(belowPro);
            await expectPreviewPageToPlayRecordings(
                belowPro,
                player,
                original.pageId,
                [{ id: original.boxId, text: englishText }],
                "the subscriber's page",
            );
            await switchTab(belowPro, "collection");
        },
    );

    await step("Put the collection back as the spec made it", async () => {
        await restartWithCollectionSettings(bloomApp, { languages: ["en"] });
    });
});
