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
// preview "look okay". What a script can tell of that is whether each page is there and shows its
// own picture and its own words; how they look is left to a person, as the pull request says. The
// book is a shell in Tok Pisin with English titles, so the collection's Language 1 is Tok Pisin and
// every page has words in it. The ePUB screen needs a Pro subscription or better.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGet } from "../helpers/api";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    editablePageFrame,
    getPages,
    goToPage,
    type IBookPage,
    makeBookFromBookInCollection,
    typeInGroup,
} from "../helpers/bookMaking";
import { activePreviewPage, goToPreviewPage } from "../helpers/bloomPlayer";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubPreviewPictures,
    openEpubPublishScreen,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import { readImageFileSize } from "../helpers/images";
import {
    choosePdfMode,
    getPdfPreviewPageCount,
    getPdfPreviewPageDrawing,
    getPdfPreviewPicturesByPage,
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
import { switchTab } from "../helpers/workspace";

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
const kContentPageCount = 9;

/** What the test typed on a page, to see that editing works on a page of the old book. */
const kTyped = "Nilpis i swim long solwara bilong test.";

/** A content page as the Edit tab showed it: its picture's file and the start of its Tok Pisin. */
interface IContentPage {
    id: string;
    picture: string;
    words: string;
}

/** Text without its white space, for comparing words that each publication breaks differently. */
function squeeze(text: string): string {
    return text.replace(/\s+/g, "");
}

/**
 * The first few words of a page's Tok Pisin, enough to tell the page from every other: each page
 * of the book starts differently.
 */
function startOf(text: string): string {
    return text.trim().split(/\s+/).slice(0, 4).join(" ");
}

/**
 * The pictures a page shows, by file name, and whether each has loaded: an <img> whose file
 * arrived, or an element whose CSS background is the picture (as Bloom Player draws every
 * picture, BloomPubMaker.ConvertImagesToBackground) and whose file the browser can load. Bloom's
 * own controls (the format gear) and the subscription's branding are left out.
 */
async function getShownPictures(
    pageElement: Locator,
): Promise<{ file: string; loaded: boolean }[]> {
    return pageElement.evaluate(async (pageEl) => {
        const fileOf = (url: string) =>
            decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? "");
        const results: { file: string; loaded: boolean }[] = [];
        for (const img of pageEl.querySelectorAll<HTMLImageElement>(
            ".bloom-imageContainer img, .bloom-canvas img",
        )) {
            if (!img.checkVisibility({ visibilityProperty: true })) continue;
            if (!img.complete) await img.decode().catch(() => undefined);
            results.push({
                file: fileOf(img.getAttribute("src") ?? ""),
                loaded: img.naturalWidth > 0,
            });
        }
        for (const el of pageEl.querySelectorAll<HTMLElement>(
            ".bloom-imageContainer, .bloom-canvas, .bloom-background-image-in-style-attr",
        )) {
            const url = /url\(["']?([^"')]+)["']?\)/.exec(
                el.style.backgroundImage,
            )?.[1];
            if (!url || !el.checkVisibility({ visibilityProperty: true }))
                continue;
            const probe = new Image();
            probe.src = new URL(url, document.baseURI).href;
            const loaded = await probe
                .decode()
                .then(() => probe.naturalWidth > 0)
                .catch(() => false);
            results.push({ file: fileOf(url), loaded });
        }
        return results;
    });
}

/** The words a page shows in the language with this tag, its boxes' text run together. */
async function getShownWords(
    pageElement: Locator,
    languageTag: string,
): Promise<string> {
    return pageElement.evaluate(
        (pageEl, lang) =>
            [...pageEl.querySelectorAll<HTMLElement>(".bloom-editable")]
                .filter(
                    (box) =>
                        box.getAttribute("lang") === lang &&
                        box.checkVisibility({ visibilityProperty: true }),
                )
                .map((box) => box.innerText)
                .join(" "),
        languageTag,
    );
}

/** Check that a page of a publication shows the content page's picture, loaded, and its words. */
async function expectContentPageShown(
    pageElement: Locator,
    contentPage: IContentPage,
    where: string,
): Promise<void> {
    const pictures = await getShownPictures(pageElement);
    expect(
        pictures.filter((p) => isPublishedNameOf(p.file, contentPage.picture)),
        `${where} should show ${contentPage.picture}, loaded. It shows ${JSON.stringify(pictures)}.`,
    ).toEqual([expect.objectContaining({ loaded: true })]);
    expect(
        squeeze(await getShownWords(pageElement, kTokPisin)),
        `${where} should show the page's Tok Pisin words.`,
    ).toContain(squeeze(contentPage.words));
}

test("the oldest book on Bloom Library opens, edits and publishes [Test Case ID 682]", async ({
    bloomApp,
    step,
}) => {
    // Downloading the book, then a PDF, a BloomPUB and an ePUB of fifteen pages.
    test.setTimeout(900000);

    const downloaded = await step(
        "Download Stone Fish from Bloom Library into the collection",
        async () => {
            let folder = "";
            await bloomApp.restart(async () => {
                folder = await downloadBookFromBloomLibrary(
                    kBookId,
                    bloomApp.collectionDir,
                );
            });
            return folder;
        },
    );
    if (!downloaded) throw new Error("The book was not downloaded.");
    const originalHtml = fs.readFileSync(bookHtmlPath(downloaded), "utf8");
    expect(
        originalHtml,
        "The downloaded book should be the one Bloom 2.0.1049 made.",
    ).toContain('content="Bloom Version 2.0.1049');
    expect(originalHtml).toMatch(
        /<meta name="BloomFormatVersion" content="2.0"/,
    );

    const page = bloomApp.page;
    // The Publish tab's helpers find its tabs and buttons by their English labels, and a fresh
    // Bloom takes the operating system's UI language.
    if ((await getCurrentUiLanguageTag(page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);

    const book = await step("Make a book using this source", async () =>
        makeBookFromBookInCollection(page, downloaded),
    );
    if (!book) throw new Error("No book was made from the download.");

    let pages: IBookPage[] = [];
    const contentPages: IContentPage[] = [];
    await step(
        "Go to every page: each shows its picture and words",
        async () => {
            pages = await getPages(page);
            expect(
                pages.filter((p) => p.isContentPage).length,
                "The new book should have the old book's nine story pages.",
            ).toBe(kContentPageCount);
            for (const bookPage of pages) {
                await goToPage(page, bookPage.id);
                const shown = editablePageFrame(page).locator(".bloom-page");
                const pictures = await getShownPictures(shown);
                expect(
                    pictures.filter((p) => !p.loaded),
                    `The Edit tab's ${bookPage.caption} (${bookPage.id}) shows pictures that did not load.`,
                ).toEqual([]);
                if (!bookPage.isContentPage) continue;
                expect(
                    pictures.length,
                    `The Edit tab's page ${contentPages.length + 1} should show one picture: ${JSON.stringify(pictures)}.`,
                ).toBe(1);
                const words = await getShownWords(shown, kTokPisin);
                expect(
                    words.trim(),
                    `The Edit tab's page ${contentPages.length + 1} should show its Tok Pisin story.`,
                ).not.toBe("");
                contentPages.push({
                    id: bookPage.id,
                    picture: pictures[0].file,
                    words: startOf(words),
                });
            }
            expect(
                new Set(contentPages.map((p) => p.words)).size,
                "Each story page should show words of its own.",
            ).toBe(kContentPageCount);
            expect(
                new Set(contentPages.map((p) => p.picture)).size,
                "Each story page should show a picture of its own.",
            ).toBe(kContentPageCount);
        },
    );

    await step("Type on a story page: Bloom keeps and saves it", async () => {
        const edited = contentPages[2];
        await goToPage(page, edited.id);
        await typeInGroup(page, ".bloom-translationGroup", kTokPisin, kTyped);
        // Leaving the page saves it.
        await goToPage(page, contentPages[3].id);
        await goToPage(page, edited.id);
        expect(
            squeeze(
                await getShownWords(
                    editablePageFrame(page).locator(".bloom-page"),
                    kTokPisin,
                ),
            ),
            "The page should still show what was typed after going away and back.",
        ).toBe(squeeze(kTyped));
        await expect
            .poll(
                () =>
                    fs
                        .readFileSync(bookHtmlPath(book), "utf8")
                        .includes(kTyped),
                {
                    timeout: 15000,
                    message:
                        "Bloom did not save what was typed into the book's file.",
                },
            )
            .toBe(true);
        edited.words = startOf(kTyped);
    });

    await step(
        "Make a Simple PDF: each page draws its picture and words",
        async () => {
            await choosePdfMode(page, "Simple");
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have one page for each page of the book.",
            ).toBe(pages.length);
            const picturesByPage = await getPdfPreviewPicturesByPage(page);
            for (const contentPage of contentPages) {
                const index = pages.findIndex((p) => p.id === contentPage.id);
                const where = `The PDF's page ${index + 1}`;
                const size = readImageFileSize(
                    Path.join(book, contentPage.picture),
                );
                expect(
                    picturesByPage[index],
                    `${where} should draw ${contentPage.picture} (${size.width} by ${size.height}).`,
                ).toContainEqual(expect.objectContaining({ ...size }));
                const { texts } = await getPdfPreviewPageDrawing(page, index);
                expect(
                    squeeze(texts.map((run) => run.text).join("")),
                    `${where} should draw the page's Tok Pisin words.`,
                ).toContain(squeeze(contentPage.words));
            }
        },
    );

    await step(
        "Preview the BloomPUB: each story page shows its picture and words",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            for (const [i, contentPage] of contentPages.entries()) {
                await goToPreviewPage(page, player, contentPage.id);
                await expectContentPageShown(
                    activePreviewPage(player),
                    contentPage,
                    `The BloomPUB preview's story page ${i + 1}`,
                );
            }
        },
    );

    await step(
        "Preview the ePUB: each story page shows its picture and words",
        async () => {
            await openEpubPublishScreen(page);
            await showEpubPreview(page);
            for (const [i, contentPage] of contentPages.entries()) {
                const { frame } = await showEpubPreviewPage(
                    page,
                    contentPage.id,
                );
                const where = `The ePUB preview's story page ${i + 1}`;
                const pictures = await getEpubPreviewPictures(frame);
                expect(
                    pictures.filter((p) =>
                        isPublishedNameOf(p.file, contentPage.picture),
                    ).length,
                    `${where} should show ${contentPage.picture}. It shows ${JSON.stringify(pictures)}.`,
                ).toBe(1);
                await expectContentPageShown(
                    frame.locator(".bloom-page"),
                    contentPage,
                    where,
                );
            }
        },
    );

    await step(
        "Read the book's file: this Bloom's version and format 2.1",
        async () => {
            await switchTab(page, "collection");
            const version = (
                await apiGet(page, "app/versionNumber")
            ).body.trim();
            const html = fs.readFileSync(bookHtmlPath(book), "utf8");
            const meta = (name: string) =>
                new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(
                    html,
                )?.[1];
            expect(
                meta("Generator"),
                "The book's Generator should name the Bloom that saved it.",
            ).toMatch(
                new RegExp(
                    `^Bloom Version ${version.replace(/\./g, "\\.")} \\(apparent build date: .+\\)$`,
                ),
            );
            expect(
                meta("BloomFormatVersion"),
                "The book's BloomFormatVersion should be the one this Bloom writes.",
            ).toBe("2.1");
        },
    );
});
