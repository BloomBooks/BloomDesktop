// The Bloom Accessibility Checker's "Accessibility Checklist" tab lists the checks that Bloom makes
// of a book itself (AccessibilityCheckers.cs): audio for all text, descriptions for all images, and
// audio for all image descriptions. A book that is accessible must pass them all, and a problem
// that the tab lists must be one that the book really has.
//
// Automates the manual test "Accessibility Checklist Valid Errors" (Test Case ID 248): the
// checklist has only valid errors, and none for the two accessible books that the case before it
// ("Accessible Books ePUB Readers", Test Case ID 244) downloads: a portrait one like "Aminata" and
// a landscape one like "Bo". The test uses those two books from bloomlibrary.org, so it needs
// bloomlibrary.org to be reachable. A person downloads them with the website's "Download into
// Bloom Editor" button, a trip through the system browser that a test cannot drive; the test
// copies each book's files the way Bloom's download does (helpers/bloomLibraryDownload.ts).
//
// For each book, the test opens the checker from the ePUB screen and expects every automatic
// check to pass with no problem listed. Then, to see that the problems the tab lists are the
// book's real ones, it deletes two of Aminata's recordings while Bloom is closed, one of a
// page's text and one of the same page's image description, and expects the two audio checks
// each to list that one page, with the text whose recording is gone, while the check of
// descriptions still passes.

import * as fs from "fs";
import * as Path from "path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    openAccessibilityChecker,
    openAccessibilityChecklistTab,
    readAutomaticCheckResults,
} from "../helpers/accessibilityChecker";
import { bookHtmlPath } from "../helpers/bookHtml";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { openEpubPublishScreen } from "../helpers/epubPublish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "a11y-checklist-valid-errors",
        // Both books are in English, and the checks look at the collection's Language 1.
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The two accessible books on bloomlibrary.org, each with English text and recordings. */
const kBooks = [
    {
        // https://bloomlibrary.org/book/oio92dZiu0, 16x9 portrait.
        name: "Aminata and the red spiky ball",
        id: "oio92dZiu0",
    },
    {
        // https://bloomlibrary.org/book/1BMJGyHsm2, 16x9 landscape.
        name: "Bo, Messy and Shampoo",
        id: "1BMJGyHsm2",
    },
];

/** One recorded sentence of a book: the id that names its file in audio/, and its text. */
interface IRecordedSentence {
    id: string;
    text: string;
}

/** A numbered page with a recorded sentence in its text and one in its image description. */
interface IPageWithRecordings {
    pageNumber: string;
    textSentence: IRecordedSentence;
    descriptionSentence: IRecordedSentence;
}

/**
 * The first numbered page of the book in `bookFolder` whose shown text and shown English image
 * description each have a recorded sentence with a file in audio/, read from the book's file.
 * `page` is used only as a DOM parser.
 */
async function findPageWithRecordings(
    page: Page,
    bookFolder: string,
): Promise<IPageWithRecordings> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const audioFiles = fs.readdirSync(Path.join(bookFolder, "audio"));
    const recorded = new Set(audioFiles.map((name) => Path.parse(name).name));
    const pages = await page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        // The boxes the checks look at (AccessibilityCheckers.GetFirstTextOnPageWithMissingAudio).
        const sentencesIn = (groups: string) =>
            Array.from(
                dom.querySelectorAll(
                    `${groups} > .bloom-editable.bloom-visibility-code-on`,
                ),
            ).flatMap((editable) =>
                [editable, ...Array.from(editable.querySelectorAll("*"))]
                    .filter(
                        (e) => e.classList.contains("audio-sentence") && e.id,
                    )
                    .map((e) => ({
                        id: e.id,
                        text: (e.textContent ?? "").trim(),
                    })),
            );
        return Array.from(dom.querySelectorAll(".bloom-page[data-page-number]"))
            .filter((p) => p.getAttribute("data-page-number"))
            .map((p) => {
                const scope = `.bloom-page[id="${p.id}"] .bloom-translationGroup:not(.bloom-recording-optional)`;
                return {
                    pageNumber: p.getAttribute("data-page-number")!,
                    text: sentencesIn(`${scope}:not(.bloom-imageDescription)`),
                    description: sentencesIn(`${scope}.bloom-imageDescription`),
                };
            });
    }, html);
    for (const p of pages) {
        const textSentence = p.text.find((s) => recorded.has(s.id) && s.text);
        const descriptionSentence = p.description.find(
            (s) => recorded.has(s.id) && s.text,
        );
        if (textSentence && descriptionSentence)
            return {
                pageNumber: p.pageNumber,
                textSentence,
                descriptionSentence,
            };
    }
    throw new Error(
        `No numbered page of ${Path.basename(bookFolder)} has recorded text and a recorded image description.`,
    );
}

/** Delete every file in the book's audio folder that records the sentence `id`. */
function deleteRecording(bookFolder: string, id: string): void {
    const audioFolder = Path.join(bookFolder, "audio");
    const files = fs
        .readdirSync(audioFolder)
        .filter((name) => Path.parse(name).name === id);
    expect(files, `No recording of sentence ${id} to delete.`).not.toEqual([]);
    for (const name of files) fs.rmSync(Path.join(audioFolder, name));
}

/**
 * Select the book, open the checker from its ePUB screen, and read the checklist's checks. Bloom has
 * one checker window, which keeps what it showed when it is opened again, so call this once for
 * each launch of Bloom.
 */
async function checkBook(page: Page, bookFolder: string, title: string) {
    await switchTab(page, "collection");
    await selectBook(page, bookFolder);
    await openEpubPublishScreen(page);
    const checker = await openAccessibilityChecker(page);
    await expect(
        checker.locator("#accessibilityCheckReactRoot .book-name"),
        "The checker should be about the selected book.",
    ).toHaveText(title);
    await openAccessibilityChecklistTab(checker);
    return readAutomaticCheckResults(checker);
}

test("the Accessibility Checklist lists no problem for two accessible books, and lists the problems a book really has [Test Case ID 248]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    // The problems' words that this test reads are in English. The UI language is a user
    // setting, so it lasts through the restarts below.
    await step("Show Bloom in English", () =>
        setUiStateViaApi(bloomApp, "en", false),
    );

    const folders = (await step(
        "Download the two accessible books from Bloom Library into the collection",
        async () => {
            const downloaded: string[] = [];
            await bloomApp.restart(async () => {
                for (const book of kBooks)
                    downloaded.push(
                        await downloadBookFromBloomLibrary(
                            book.id,
                            bloomApp.collectionDir,
                        ),
                    );
            });
            return downloaded;
        },
    ))!;
    expect(folders, "The books were not downloaded.").toHaveLength(
        kBooks.length,
    );

    for (const [i, book] of kBooks.entries()) {
        if (i > 0)
            await step("Start Bloom again, for a fresh checker window", () =>
                bloomApp.restart(),
            );
        await step(
            `"${book.name}" passes every automatic check of the Accessibility Checklist`,
            async () => {
                const results = await checkBook(
                    bloomApp.page,
                    folders[i],
                    book.name,
                );
                for (const [check, result] of Object.entries(results))
                    expect(
                        result,
                        `The "${check}" check of "${book.name}" should pass with no problem.`,
                    ).toEqual({ result: "passed", problems: [] });
            },
        );
    }

    const aminata = folders[0];
    const target = (await step(
        "Find a page of Aminata with recorded text and a recorded image description",
        () => findPageWithRecordings(bloomApp.page, aminata),
    ))!;

    await step(
        `Delete the recordings of one sentence of page ${target.pageNumber}'s text and one of its image description, while Bloom is closed`,
        () =>
            bloomApp.restart(async () => {
                deleteRecording(aminata, target.textSentence.id);
                deleteRecording(aminata, target.descriptionSentence.id);
            }),
    );

    await step(
        `The two audio checks list page ${target.pageNumber}, and only it, with the text whose recording is gone`,
        async () => {
            const results = await checkBook(
                bloomApp.page,
                aminata,
                kBooks[0].name,
            );
            expect(
                results.audioForAllText,
                "The text check should list the page whose text lost its recording.",
            ).toEqual({
                result: "failed",
                problems: [
                    {
                        message: `Some text is missing a recording on page ${target.pageNumber}`,
                        problemText: target.textSentence.text,
                    },
                ],
            });
            expect(
                results.audioForAllImageDescriptions,
                "The image description check should list the page whose description lost its recording.",
            ).toEqual({
                result: "failed",
                problems: [
                    {
                        message: `Some text is missing a recording for an image description on page ${target.pageNumber}`,
                        problemText: target.descriptionSentence.text,
                    },
                ],
            });
            expect(
                results.descriptionsForAllImages,
                "Every picture still has its description, so that check should still pass.",
            ).toEqual({ result: "passed", problems: [] });
        },
    );
});
