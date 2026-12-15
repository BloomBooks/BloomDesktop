// Bloom still opens, edits and publishes one of the oldest books on Bloom Library: "Stone Fish"
// (https://bloomlibrary.org/book/WnihTjVSLk), uploaded on 10 July 2014 and made with Bloom 2.0.1049,
// whose .htm says BloomFormatVersion 2.0.
//
// Automates the manual test "Open Oldest Book" (Test Case ID 682).
//
// A person downloads the book with the website's "Download into Bloom Editor" button, a trip
// through the system browser that a test cannot drive; the test copies the book's files the way
// Bloom's download does (helpers/bloomLibraryDownload.ts), so it needs bloomlibrary.org to be
// reachable, and makes its book from that copy, as MAKE A BOOK USING THIS SOURCE does.
//
// The case asks the tester to see that the pages, the PDF, the BloomPUB preview and the ePUB
// preview "look okay". What a script can tell of that is whether each story page is there, in its
// place, with its own picture and its own words; how they look is left to a person, as the pull
// request says. What each story page should show is read from the 2014 file before Bloom opens the
// book, so a page that Bloom's update of the old book loses or mixes up fails the Edit tab's check
// rather than becoming what the publications are expected to show. The book is a shell in Tok
// Pisin with English titles, so the collection's Language 1 is Tok Pisin and every story page has
// words in it. The ePUB screen needs a Pro subscription or better.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { activePreviewPage, goToPreviewPage } from "../helpers/bloomPlayer";
import { bookHtmlPath, readBookMeta } from "../helpers/bookHtml";
import {
    editablePageFrame,
    getPages,
    goToPage,
    type IBookPage,
    makeBookFromBookInCollection,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubPreviewPictures,
    openEpubPublishScreen,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import { readImageFileSize } from "../helpers/images";
import {
    getShownPagePictures,
    getShownPageWords,
    readStoryPagesOfHtml,
} from "../helpers/pageContent";
import {
    type IPicturePoint,
    isRgbaClose,
    readImageFileColors,
} from "../helpers/paintedPixels";
import {
    choosePdfMode,
    getPdfPreviewPageCount,
    getPdfPreviewPageDrawing,
    getPdfPreviewPictureColors,
} from "../helpers/pdfPrint";
import {
    isPublishedNameOf,
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getBloomVersion, switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kTokPisin = "tpi";

test.use({
    collectionSpec: {
        name: "oldest-book",
        languages: [kTokPisin, "en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** "Stone Fish", made with Bloom 2.0.1049 and uploaded on 10 July 2014. */
const kBookId = "WnihTjVSLk";
const kStoryPageCount = 9;

/** What the test types on a story page, to see that editing works on a page of the old book. */
const kTyped = "Nilpis i swim long solwara bilong test.";

/** The only text group on a story page. */
const kTextGroup = ".bloom-translationGroup";

/** A 5 by 5 grid of points over a picture, for telling two pictures of one size apart. */
const kGrid: IPicturePoint[] = Array.from({ length: 25 }, (_, i) => ({
    name: `${i % 5},${Math.floor(i / 5)}`,
    x: ((i % 5) + 0.5) / 5,
    y: (Math.floor(i / 5) + 0.5) / 5,
}));

/** A story page: its id in the new book, and the picture and words the 2014 file gave it. */
interface IStoryPage {
    id: string;
    picture: string;
    words: string;
}

/** Text without its white space, for comparing words that each publication breaks differently. */
function squeeze(text: string): string {
    return text.replace(/\s+/g, "");
}

/**
 * Check that a page, wherever it is drawn, shows the story page's picture, loaded, as its only
 * picture, and the story page's words.
 */
async function expectStoryPageShown(
    pageElement: Locator,
    storyPage: IStoryPage,
    where: string,
): Promise<void> {
    const pictures = await getShownPagePictures(pageElement);
    expect(
        pictures.map((p) => ({
            isTheStoryPicture: isPublishedNameOf(p.file, storyPage.picture),
            loaded: p.loaded,
        })),
        `${where} should show ${storyPage.picture}, loaded, and no other picture. ` +
            `It shows ${JSON.stringify(pictures)}.`,
    ).toEqual([{ isTheStoryPicture: true, loaded: true }]);
    expect(
        squeeze(await getShownPageWords(pageElement, kTokPisin)),
        `${where} should show the page's Tok Pisin words.`,
    ).toBe(squeeze(storyPage.words));
}

test("the oldest book on Bloom Library opens, edits and publishes [Test Case ID 682]", async ({
    bloomApp,
    step,
}) => {
    // Downloading the book, then a PDF, a BloomPUB and an ePUB of fifteen pages.
    test.setTimeout(slowed(900000));

    let originalHtml = "";
    const downloaded = await step(
        "Download Stone Fish from Bloom Library into the collection",
        async () => {
            let folder = "";
            await bloomApp.restart(async () => {
                folder = await downloadBookFromBloomLibrary(
                    kBookId,
                    bloomApp.collectionDir,
                );
                // Read before Bloom starts, so nothing Bloom does to the old book is in it.
                originalHtml = fs.readFileSync(bookHtmlPath(folder), "utf8");
            });
            return folder;
        },
    );
    if (!downloaded) throw new Error("The book was not downloaded.");
    expect(
        originalHtml,
        "The downloaded book should be the one Bloom 2.0.1049 made.",
    ).toContain('content="Bloom Version 2.0.1049');
    expect(originalHtml).toMatch(
        /<meta name="BloomFormatVersion" content="2.0"/,
    );

    // The Publish tab's helpers find its tabs and buttons by their English labels, and a fresh
    // Bloom takes the operating system's UI language. Changing it gives Bloom a new shell page,
    // which bloomApp.page then holds.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const original = await readStoryPagesOfHtml(page, originalHtml, kTokPisin);
    expect(
        original.map((p) => p.pictures.length),
        "Each of the 2014 file's story pages should have one picture.",
    ).toEqual(Array(kStoryPageCount).fill(1));
    expect(
        original.filter((p) => !p.words.trim()),
        "Each of the 2014 file's story pages should have Tok Pisin words.",
    ).toEqual([]);

    const book = await step("Make a book using this source", async () =>
        makeBookFromBookInCollection(page, downloaded),
    );
    if (!book) throw new Error("No book was made from the download.");

    let pages: IBookPage[] = [];
    const storyPages: IStoryPage[] = [];
    await step(
        "Go to every page: each story page shows its own picture and words",
        async () => {
            pages = await getPages(page);
            const ids = pages.filter((p) => p.isContentPage).map((p) => p.id);
            expect(
                ids.length,
                "The new book should have the old book's nine story pages.",
            ).toBe(kStoryPageCount);
            ids.forEach((id, i) =>
                storyPages.push({
                    id,
                    picture: original[i].pictures[0],
                    words: original[i].words,
                }),
            );
            for (const bookPage of pages) {
                await goToPage(page, bookPage.id);
                const shown = editablePageFrame(page).locator(".bloom-page");
                const storyIndex = ids.indexOf(bookPage.id);
                if (storyIndex < 0) {
                    expect(
                        (await getShownPagePictures(shown)).filter(
                            (p) => !p.loaded,
                        ),
                        `The Edit tab's ${bookPage.caption} shows pictures that did not load.`,
                    ).toEqual([]);
                    continue;
                }
                await expectStoryPageShown(
                    shown,
                    storyPages[storyIndex],
                    `The Edit tab's story page ${storyIndex + 1}`,
                );
            }
        },
    );

    await step("Type on a story page: Bloom keeps and saves it", async () => {
        const edited = storyPages[2];
        await goToPage(page, edited.id);
        await typeInGroup(page, kTextGroup, kTokPisin, kTyped);
        // Leaving the page saves it.
        await goToPage(page, storyPages[3].id);
        await goToPage(page, edited.id);
        edited.words = kTyped;
        await expectStoryPageShown(
            editablePageFrame(page).locator(".bloom-page"),
            edited,
            "Story page 3, after typing on it and coming back,",
        );
        await expect
            .poll(
                () =>
                    fs
                        .readFileSync(bookHtmlPath(book), "utf8")
                        .includes(kTyped),
                {
                    timeout: slowed(15000),
                    message:
                        "Bloom did not save what was typed into the book's file.",
                },
            )
            .toBe(true);
    });

    await step(
        "Make a Simple PDF: each story page draws its own picture and words",
        async () => {
            await choosePdfMode(page, "Simple");
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have one page for each page of the book.",
            ).toBe(pages.length);
            for (const [i, storyPage] of storyPages.entries()) {
                const index = pages.findIndex((p) => p.id === storyPage.id);
                const where = `The PDF's page ${index + 1} (story page ${i + 1})`;
                const file = Path.join(book, storyPage.picture);
                const size = readImageFileSize(file);
                const expected = await readImageFileColors(page, file, kGrid);
                const drawn = await getPdfPreviewPictureColors(
                    page,
                    index,
                    kGrid,
                );
                // Two of the story pictures are the same size, so the colours tell them apart.
                expect(
                    drawn.filter(
                        (p) =>
                            p.width === size.width &&
                            p.height === size.height &&
                            p.colors.every((color, k) =>
                                isRgbaClose(
                                    color,
                                    { ...expected[k], a: 255 },
                                    8,
                                ),
                            ),
                    ).length,
                    `${where} should draw ${storyPage.picture}. It draws: ` +
                        JSON.stringify(drawn),
                ).toBe(1);
                const { texts } = await getPdfPreviewPageDrawing(page, index);
                expect(
                    squeeze(texts.map((run) => run.text).join("")),
                    `${where} should draw the page's Tok Pisin words.`,
                ).toContain(squeeze(storyPage.words));
            }
        },
    );

    await step(
        "Preview the BloomPUB: each story page shows its own picture and words",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            for (const [i, storyPage] of storyPages.entries()) {
                await goToPreviewPage(page, player, storyPage.id);
                await expectStoryPageShown(
                    activePreviewPage(player),
                    storyPage,
                    `The BloomPUB preview's story page ${i + 1}`,
                );
            }
        },
    );

    await step(
        "Preview the ePUB: each story page shows its own picture and words",
        async () => {
            await openEpubPublishScreen(page);
            await showEpubPreview(page);
            for (const [i, storyPage] of storyPages.entries()) {
                const { frame } = await showEpubPreviewPage(page, storyPage.id);
                const where = `The ePUB preview's story page ${i + 1}`;
                expect(
                    (await getEpubPreviewPictures(frame)).filter((p) =>
                        isPublishedNameOf(p.file, storyPage.picture),
                    ).length,
                    `${where} should show ${storyPage.picture}.`,
                ).toBe(1);
                await expectStoryPageShown(
                    frame.locator(".bloom-page"),
                    storyPage,
                    where,
                );
            }
        },
    );

    await step(
        "Read the book's file: this Bloom's version and format 2.1",
        async () => {
            await switchTab(page, "collection");
            const version = await getBloomVersion(page);
            expect(
                readBookMeta(book, "Generator"),
                "The book's Generator should name the Bloom that saved it.",
            ).toMatch(
                new RegExp(
                    `^Bloom Version ${version.replace(/\./g, "\\.")} \\(apparent build date: .+\\)$`,
                ),
            );
            expect(
                readBookMeta(book, "BloomFormatVersion"),
                "The book's BloomFormatVersion should be the one this Bloom writes.",
            ).toBe("2.1");
        },
    );
});
