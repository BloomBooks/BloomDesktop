// Recordings that a book no longer uses are deleted from its audio folder [Test Case ID 511].
//
// A person records a paragraph sentence by sentence, then records the same paragraph again as one
// whole text box. The text box then plays only the whole-box recording, so each sentence's
// recording is left over. When the person edits another book and comes back, Bloom brings the
// book up to date (Book.EnsureUpToDate), which deletes every audio file that the book no longer
// refers to (BookStorage.CleanupUnusedAudioFiles). The test checks that the sentence recordings
// are gone then, and that the whole-box recording, which the book still uses, is not.
//
// Recording needs a microphone, so the test gets its audio the ways the suite allows
// (helpers/talkingBook.ts): the sentence recordings by putting the mp3 where a recording of each
// sentence goes, and the whole-text-box recording through the tool's real Import Recording button.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { clickBookTile, readBookId } from "../helpers/collection";
import { setBranding } from "../helpers/collectionSettings";
import {
    addNarration,
    getRecordingMode,
    importNarration,
    isCheckEnabled,
    narrationFilePath,
    openToolboxWithTalkingBook,
    waitForSentencesMarked,
    waitForWholeBoxRecording,
} from "../helpers/talkingBook";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "talking-book-cleanup-sentence-recordings",
        languages: ["en"],
    },
});

const group = ".bloom-translationGroup";
const sentences = ["The cat sat down.", "The dog ran away."];

test("deletes sentence recordings replaced by a whole-text-box recording once the book is opened again [Test Case ID 511]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));

    // "By Whole Text Box" is a Pro-tier feature (FeatureRegistry's WholeTextBoxAudio), and so is
    // Import Recording, which this test uses to record the paragraph again as one text box.
    await setBranding(page, "Sample-Pro");

    // The book keeps the folder Bloom made for it: it gets no title, and Bloom renames a book's
    // folder only after its title.
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const bookId = readBookId(bookFolder);
    await addPage(page, "Just Text", 1);
    await setContentLanguages(page, ["en"]);
    const contentPage = (await getContentPages(page))[0];
    await goToPage(page, contentPage.id);
    await typeInGroup(page, group, "en", sentences.join(" "));
    await openToolboxWithTalkingBook(page);

    let sentenceIds: string[] = [];
    await test.step("record the paragraph by sentence", async () => {
        await clickInGroup(page, group, "en");
        expect(await getRecordingMode(page)).toBe("By Sentence");
        sentenceIds = await waitForSentencesMarked(
            page,
            group,
            "en",
            sentences,
        );
        expect(await addNarration(page, bookFolder, "en")).toEqual(sentenceIds);

        // The tool learns of a recording when it loads the page, so leave the Edit tab and come
        // back to the page; the tool then knows the sentences are recorded (Check is enabled).
        await switchTab(page, "collection");
        await switchTab(page, "edit");
        await goToPage(page, contentPage.id);
        await openToolboxWithTalkingBook(page);
        await clickInGroup(page, group, "en");
        await expect
            .poll(() => isCheckEnabled(page), {
                timeout: slowed(30000),
                message:
                    "The tool never enabled Check for the recorded sentences, so it does not know about the recordings.",
            })
            .toBe(true);
        for (const id of sentenceIds)
            expect(
                fs.existsSync(narrationFilePath(bookFolder, id)),
                `The recording of sentence ${id} is missing before the paragraph was recorded again.`,
            ).toBe(true);
    });

    let wholeBoxId = "";
    await test.step("record the same paragraph again by whole text box", async () => {
        // importNarration chooses By Whole Text Box before it imports.
        await importNarration(page, bookFolder, group, "en");
        wholeBoxId = await waitForWholeBoxRecording(
            page,
            bookFolder,
            group,
            "en",
        );
        expect(
            sentenceIds,
            "The whole-text-box recording took the id of one of the sentences.",
        ).not.toContain(wholeBoxId);
    });

    await test.step("edit another book, then come back to the first one", async () => {
        // makeBookFromTemplate leaves this book for the Collections tab, then edits the new book.
        const otherBookFolder = await makeBookFromTemplate(page, "Basic Book");
        expect(otherBookFolder).not.toBe(bookFolder);
        await switchTab(page, "collection");
        await clickBookTile(page, bookId);
        await switchTab(page, "edit");
        await goToPage(page, contentPage.id);
    });

    await test.step("the sentence recordings are gone from the audio folder, and the whole-text-box recording stays", async () => {
        for (const id of sentenceIds)
            await expect
                .poll(() => fs.existsSync(narrationFilePath(bookFolder, id)), {
                    timeout: slowed(30000),
                    message: `The recording of sentence ${id} is still in the book's audio folder, although the book no longer uses it.`,
                })
                .toBe(false);
        expect(
            fs.existsSync(narrationFilePath(bookFolder, wholeBoxId)),
            "The whole-text-box recording, which the book still uses, was deleted too.",
        ).toBe(true);
    });
});
