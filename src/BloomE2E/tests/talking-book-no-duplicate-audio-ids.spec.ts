// Making copies of narrated text in a Talking Book must never leave two recordable elements with
// one id. Bloom names a recording's file after the id of the text it narrates, so two elements
// with one id play one recording, and recording either overwrites the other's. Automates the
// manual test "No Duplicate Audio IDs" (Test Case ID 508).
//
// The card records both kinds of narration (by sentence and by whole text box), then copies them
// every way a person can: Duplicate Page, Copy Page and Paste Page, and copying the text of one
// box into others. Then it leaves the book, comes back, and makes a BloomPUB, looking for errors
// about audio ids each time.
//
// What such an error would say: when Bloom opens a book whose recordable elements share an id, it
// gives each duplicate a new id (Book.FixDuplicateAudioIdInBookPages), and, when the shared id had
// a recording, tells the person that they may need to record again. Under --e2e that message goes
// to stderr, which the test reads with bloomApp.takeNonFatalProblems(); a crash or a problem
// report shows as a problem dialog, which fails the test (failOnBloomProblem). Since the repair
// is silent when the shared id had no recording, the test also reads the book's file before
// leaving it and checks the ids there: each id appears once, each copied page carries its
// recordings under ids of its own, and opening the book again changes no id. (Text pasted on
// another page loses its recordings, BL-17441, so the test checks only its ids.)
//
// A test cannot record from a microphone (AUTOMATION-DEBT.md, "Recording audio needs a real
// microphone"): the sentences get their narration from addNarration, and the whole text box from
// the tool's Import Recording button, which writes the same file a recording would and marks the
// box as holding a whole-text-box recording.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { readBook, type IPageContents } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    editBook,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
    type IBookPage,
} from "../helpers/bookMaking";
import { copyFromSelection, pasteFromClipboard } from "../helpers/clipboard";
import { setBranding } from "../helpers/collectionSettings";
import { moveCaretToEnd } from "../helpers/keys";
import { duplicatePageWithButton } from "../helpers/pageList";
import { runPageMenuCommand } from "../helpers/pageThumbnails";
import {
    getStagedNarrationIds,
    openPublishDestination,
    showBloomPubPreview,
    stageBloomPub,
} from "../helpers/publish";
import {
    addNarration,
    getNarrationSentences,
    importNarration,
    narrationFilePath,
    openToolboxWithTalkingBook,
    setRecordingMode,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "no-duplicate-audio-ids", languages: ["en"] },
});

const kTextGroup = ".bloom-translationGroup";

/** The ids of the recordable elements on the page being shown, in document order. */
const getRecordingIds = async (page: Page) =>
    (await getNarrationSentences(page)).map((s) => s.id);

/**
 * Wait until Bloom lists one page more than `before`, and return it. Paste Page puts the pasted
 * page after the page being shown.
 */
async function waitForNewPage(
    page: Page,
    before: IBookPage[],
    action: string,
): Promise<IBookPage> {
    let added: IBookPage | undefined;
    await expect
        .poll(
            async () => {
                const pages = await getPages(page);
                added = pages.find((p) => !before.some((b) => b.id === p.id));
                return pages.length;
            },
            {
                timeout: slowed(60000),
                message: `${action} did not add a page.`,
            },
        )
        .toBe(before.length + 1);
    return added!;
}

/** Copy a page with the page menu's Copy Page and paste it with Paste Page; return the copy. */
async function copyAndPastePage(
    page: Page,
    pageId: string,
): Promise<IBookPage> {
    await goToPage(page, pageId);
    const before = await getPages(page);
    await runPageMenuCommand(page, pageId, "Copy Page");
    await runPageMenuCommand(page, pageId, "Paste Page");
    return waitForNewPage(page, before, "Paste Page");
}

/** Every id of a recordable element in the saved book's numbered pages, page by page. */
function idsByPage(pages: IPageContents[]): Map<string, string[]> {
    return new Map(pages.map((p) => [p.id, p.audioSentenceIds]));
}

test("copying narrated pages and text leaves no duplicate audio ids [Test Case ID 508]", async ({
    bloomApp,
}) => {
    test.setTimeout(slowed(600000));
    const page = bloomApp.page;

    // Recording by whole text box (here, Import Recording) is a Pro-tier feature; see
    // import-recording.spec.ts.
    await setBranding(page, "Sample-Pro");
    // The book is given no title, so it stays in the folder Bloom made for it.
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    await addPage(page, "Just Text");
    await addPage(page, "Just Text");
    await setContentLanguages(page, ["en"]);
    const [sentencePage, wholeBoxPage, pasteTargetPage] =
        await getContentPages(page);

    // "Record audio for ... individual sentences": two sentences, each with its own recording.
    await goToPage(page, sentencePage.id);
    await typeInGroup(page, kTextGroup, "en", "One. Two.");
    await openToolboxWithTalkingBook(page);
    await setRecordingMode(page, "By Sentence");
    const sentenceIds = await addNarration(page, bookFolder, "en");
    expect(
        (await getNarrationSentences(page)).map((s) => s.text.trim()),
        "sanity check: the Talking Book tool marked the page's two sentences",
    ).toEqual(["One.", "Two."]);

    // "... and whole text boxes."
    await goToPage(page, wholeBoxPage.id);
    await typeInGroup(page, kTextGroup, "en", "The whole box.");
    // The tool must have taken in the new page, as a person sees from its highlight, before Import
    // Recording: clicked while the tool still works on the page it left, the import's markup is
    // lost (1 run in 3).
    await waitForSentencesMarked(page, kTextGroup, "en", ["The whole box."]);
    await importNarration(page, bookFolder, kTextGroup, "en");
    await expect
        .poll(() => getRecordingIds(page), {
            message:
                "The imported recording should be the box's one recording.",
        })
        .toHaveLength(1);
    const [wholeBoxId] = await getRecordingIds(page);
    expect(
        fs.existsSync(narrationFilePath(bookFolder, wholeBoxId)),
        "sanity check: the whole box has its recording",
    ).toBe(true);

    // A box that recording by sentence will mark, for text pasted in below.
    await goToPage(page, pasteTargetPage.id);
    await typeInGroup(page, kTextGroup, "en", "Three.");
    await setRecordingMode(page, "By Sentence");
    await expect
        .poll(() => getRecordingIds(page), {
            message: "sanity check: the paste target's sentence is marked",
        })
        .toHaveLength(1);
    const [threeId] = await getRecordingIds(page);

    // "Copy and duplicate pages": each narrated page is duplicated, and copied and pasted.
    await goToPage(page, sentencePage.id);
    const duplicatedSentencePage = await duplicatePageWithButton(page);
    await goToPage(page, wholeBoxPage.id);
    const duplicatedWholeBoxPage = await duplicatePageWithButton(page);
    const pastedSentencePage = await copyAndPastePage(page, sentencePage.id);
    const pastedWholeBoxPage = await copyAndPastePage(page, wholeBoxPage.id);

    // "... and copy and paste text between boxes": the narrated sentences go into a box recorded
    // by sentence, and into the box recorded as a whole.
    await goToPage(page, sentencePage.id);
    const sourceBox = await clickInGroup(page, kTextGroup, "en");
    await sourceBox.press("Control+a");
    const copied = await copyFromSelection(page);
    for (const id of sentenceIds)
        expect(
            copied.html,
            "sanity check: the copy carries the sentences' markers and ids",
        ).toContain(id);

    // In a paragraph of their own, so that the first pasted sentence does not run into "Three."
    await goToPage(page, pasteTargetPage.id);
    const pasteTargetBox = await clickInGroup(page, kTextGroup, "en");
    await moveCaretToEnd(pasteTargetBox);
    await pasteTargetBox.press("Enter");
    await pasteFromClipboard(page);
    await expect
        .poll(
            async () =>
                (await getNarrationSentences(page)).map((s) => s.text.trim()),
            {
                timeout: slowed(30000),
                message:
                    "The pasted sentences never showed as recordable sentences in the box recorded by sentence.",
            },
        )
        .toEqual(["Three.", "One.", "Two."]);

    await goToPage(page, wholeBoxPage.id);
    await moveCaretToEnd(await clickInGroup(page, kTextGroup, "en"));
    await pasteFromClipboard(page);
    await expect(
        await clickInGroup(page, kTextGroup, "en"),
        "The paste never reached the box recorded as a whole.",
    ).toContainText("One. Two.", { timeout: slowed(30000) });

    // "Leave the book": leaving the Edit tab saves it. Its file now holds what every copy did.
    await switchTab(page, "collection");
    const saved = idsByPage((await readBook(page, bookFolder)).pages);
    const idsOn = (p: IBookPage) => saved.get(p.id) ?? [];

    expect(idsOn(sentencePage), "the sentences keep their ids").toEqual(
        sentenceIds,
    );
    expect(
        idsOn(wholeBoxPage),
        "Pasting into the box recorded as a whole should leave it one recording, its own.",
    ).toEqual([wholeBoxId]);
    for (const [copy, what] of [
        [duplicatedSentencePage, "The duplicated sentence page"],
        [pastedSentencePage, "The pasted sentence page"],
    ] as const)
        expect(idsOn(copy), `${what} should have two sentences.`).toHaveLength(
            2,
        );
    for (const [copy, what] of [
        [duplicatedWholeBoxPage, "The duplicated whole-box page"],
        [pastedWholeBoxPage, "The pasted whole-box page"],
    ] as const)
        expect(idsOn(copy), `${what} should have one recording.`).toHaveLength(
            1,
        );
    const pastedSentenceIds = idsOn(pasteTargetPage);
    expect(
        pastedSentenceIds,
        "The box that the sentences were pasted into should hold its own and the two pasted.",
    ).toHaveLength(3);
    expect(pastedSentenceIds[0]).toBe(threeId);

    // "Confirm there are no errors about audio IDs": no id is on two elements...
    const allIds = [...saved.values()].flat();
    const repeated = allIds.filter((id, i) => allIds.indexOf(id) !== i);
    expect(
        repeated,
        "These audio ids are on more than one element of the saved book.",
    ).toEqual([]);
    // ...and every copy of narrated text plays a recording of its own, so none has to share one.
    // The sentences pasted into a box on another page are left out: they lose their recordings
    // (BL-17441), and have only new ids of their own, which the check above covers.
    const narratedIdsByCopy: [string, string[]][] = [
        ["the original sentences", sentenceIds],
        ["the original whole box", [wholeBoxId]],
        ["the duplicated sentence page", idsOn(duplicatedSentencePage)],
        ["the pasted sentence page", idsOn(pastedSentencePage)],
        ["the duplicated whole-box page", idsOn(duplicatedWholeBoxPage)],
        ["the pasted whole-box page", idsOn(pastedWholeBoxPage)],
    ];
    const narratedIds = narratedIdsByCopy.flatMap(([, ids]) => ids);
    await expect
        .poll(
            () =>
                narratedIdsByCopy.flatMap(([what, ids]) =>
                    ids
                        .filter(
                            (id) =>
                                !fs.existsSync(
                                    narrationFilePath(bookFolder, id),
                                ),
                        )
                        .map((id) => `${id} (${what})`),
                ),
            {
                timeout: slowed(30000),
                message:
                    "These copies of narrated text have no recording under their own id.",
            },
        )
        .toEqual([]);

    // "... and return to it. Open Edit tab." A book with duplicate ids would be repaired here,
    // with a message when the shared id had a recording.
    await editBook(page, bookFolder);
    await goToPage(page, sentencePage.id);
    expect(await getRecordingIds(page)).toEqual(sentenceIds);
    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom reported a problem while the book was copied, saved and opened again.",
    ).toEqual([]);
    // Opening the book again changed no id: Bloom found nothing to repair, not even silently.
    await switchTab(page, "collection");
    expect(
        idsByPage((await readBook(page, bookFolder)).pages),
        "Opening the book again changed its audio ids, so Bloom found duplicates to repair.",
    ).toEqual(saved);

    // "Go to Publish / BloomPub / Preview. Verifying no errors."
    await editBook(page, bookFolder);
    await openPublishDestination(page, "BloomPUB");
    await showBloomPubPreview(page);
    expect(
        getStagedNarrationIds(await stageBloomPub(page)),
        "The BloomPUB should carry every recording, each under its own id.",
    ).toEqual([...narratedIds].sort());
    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom reported a problem while it made the BloomPUB.",
    ).toEqual([]);
});
