// Bloom copes with a long, picture-heavy book: the 109-page "Dai-Chinese-English Book of Everyday
// Things" (https://bloomlibrary.org/book/mtpBEpRapj), a Tai Lue, Chinese and English picture
// dictionary.
//
// Automates the parts of the manual test "Large Dictionary Performance" (Test Case ID 670) that a
// script can check:
// - the Edit with AI tray holds a picture of every page of the book that has one, through the
//   book's last page, even though no page but the first was visited (BL-16852: Bloom once offered
//   the AI image editor only the pictures of pages that had been opened);
// - after jumps between far-apart pages, every picture of the page shown has loaded, and none is
//   left as a placeholder;
// - a PDF, an ePUB and a BloomPUB of the whole book each complete.
// How long each of these takes, and how Bloom's memory behaves, is what the case is for, and stays
// with a person, as the pull request says.
//
// A person downloads the book with the website's "Download into Bloom Editor" button, a trip
// through the system browser that a test cannot drive; the test copies the book's files the way
// Bloom's download does (helpers/bloomLibraryDownload.ts), so it needs bloomlibrary.org to be
// reachable. The ePUB screen needs a Pro subscription or better, and the AI image editor an
// Enterprise one.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    aiImageEditorFrame,
    cancelAiImageEditor,
    declineOpenRouterWelcome,
    launchAiImageEditorWithoutOpenRouterKey,
    openAiImageEditorFromPicture,
} from "../helpers/aiImageEditor";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import { bookHtmlPath, readSavedPagePictures } from "../helpers/bookHtml";
import {
    editablePageFrame,
    editBook,
    getPages,
    goToPage,
    type IBookPage,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubPreviewContentFolder,
    openEpubPublishScreen,
    showEpubPreview,
} from "../helpers/epubPublish";
import { getShownPagePictures } from "../helpers/pageContent";
import { choosePdfMode, getPdfPreviewPageCount } from "../helpers/pdfPrint";
import { openPublishDestination, stageBloomPub } from "../helpers/publish";
import { hideToolbox } from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "large-dictionary",
        languages: ["khb", "zh-CN", "en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** "Dai-Chinese-English Book of Everyday Things", 109 pages. */
const kBookId = "mtpBEpRapj";

/** How many far-apart jumps the test makes between pages, as the case asks for at least 20. */
const kJumpCount = 20;

/** The placeholder Bloom shows in an empty picture slot. */
const kPlaceholder = "placeHolder.png";

/**
 * The ids, in book order, of the saved book's pages that hold a picture that the AI image editor
 * can work on: a PNG or JPEG in a picture slot that is not the placeholder. `page` is used only as
 * a DOM parser.
 */
async function readPagesWithPictures(
    page: Page,
    bookFolder: string,
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, placeholder }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            return Array.from(dom.querySelectorAll("div.bloom-page[id]"))
                .filter((pageDiv) =>
                    Array.from(
                        pageDiv.querySelectorAll(
                            ".bloom-canvas img, .bloom-imageContainer img",
                        ),
                    ).some((img) => {
                        const file = decodeURIComponent(
                            (img.getAttribute("src") ?? "").split("?")[0],
                        );
                        return (
                            /\.(png|jpe?g)$/i.test(file) &&
                            file.toLowerCase() !== placeholder.toLowerCase()
                        );
                    }),
                )
                .map((pageDiv) => pageDiv.id);
        },
        { source: html, placeholder: kPlaceholder },
    );
}

/**
 * The page ids of the pictures in the AI image editor's tray of book pictures, in the order the
 * tray shows them. Each tray item's id is "<page id>:<slot number>" (AiImageEditorApi's
 * EnumerateBookImages).
 */
async function readTrayPageIds(page: Page): Promise<string[]> {
    return aiImageEditorFrame(page)
        .getByTestId("thumbnail-strip-bookImages")
        .locator(
            '[data-testid="thumbnail-strip-item-bookImages"][data-strip-item-id]',
        )
        .evaluateAll((items) =>
            items.map(
                (item) =>
                    (item.getAttribute("data-strip-item-id") ?? "").split(
                        ":",
                    )[0],
            ),
        );
}

/**
 * The order of `kJumpCount` jumps between far-apart pages: from one end of the book to the other
 * and in towards the middle, so that each jump crosses at least a third of the book.
 */
function farApartJumps(pages: IBookPage[]): IBookPage[] {
    const n = pages.length;
    const jumps: IBookPage[] = [];
    for (let i = 0; jumps.length < kJumpCount; i++) {
        const step = i % Math.floor(n / 6);
        jumps.push(i % 2 === 0 ? pages[step] : pages[n - 1 - step]);
    }
    return jumps;
}

test("a 109-page picture dictionary offers every picture to Edit with AI, shows every picture after far jumps, and publishes [Test Case ID 670]", async ({
    bloomApp,
    step,
}) => {
    // Downloading 109 pages of pictures, then a PDF, an ePUB and a BloomPUB of them.
    test.setTimeout(slowed(1500000));

    const book = await step(
        "Download the dictionary from Bloom Library into the collection",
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
    if (!book) throw new Error("The book was not downloaded.");

    // The Publish tab's helpers find its tabs and buttons by their English labels, and a fresh
    // Bloom takes the operating system's UI language. Changing it gives Bloom a new shell page,
    // which bloomApp.page then holds.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let pages: IBookPage[] = [];
    await step("Open the book in Edit", async () => {
        // The preview of 109 pages keeps the window from taking a click for over a minute on a
        // GitHub runner, where the trace that Playwright records also copies it at every step.
        await editBook(page, book, slowed(300000));
        pages = await getPages(page);
        expect(
            pages.length,
            "The downloaded dictionary should have more than 100 pages.",
        ).toBeGreaterThan(100);
    });

    /** The pages of the book, as Bloom has saved it, that have a picture, in book order. */
    let withPictures: string[] = [];
    await step(
        "Edit with AI on the first picture: the tray holds a picture of every page that has one, through the last",
        async () => {
            await launchAiImageEditorWithoutOpenRouterKey(page);
            const before = await readPagesWithPictures(page, book);
            expect(
                before.length,
                "The dictionary should have pictures on most of its pages.",
            ).toBeGreaterThan(80);
            // The toolbox sometimes opens on the Image Description tool for this book, which
            // lays a page's picture out beside its description boxes and leaves "Edit with AI..."
            // out of the picture's menu. Shut it, then load the page without it.
            await hideToolbox(page);
            await goToPage(page, before[0]);
            // Before the editor shows its pictures, Bloom brings every page of the old book up
            // to date behind its "Update Book" progress dialog, which takes minutes here.
            await openAiImageEditorFromPicture(page, slowed(600000));
            await declineOpenRouterWelcome(page);
            // Opening the editor can bring the book's pages up to date first (BL-16852), so what
            // the tray should hold is read from the book as Bloom has saved it by now.
            withPictures = await readPagesWithPictures(page, book);
            const trayPages = await readTrayPageIds(page);
            expect(
                withPictures.filter((id) => !trayPages.includes(id)),
                "The Edit with AI tray leaves out the pictures of these pages: " +
                    withPictures
                        .filter((id) => !trayPages.includes(id))
                        .map(
                            (id) =>
                                pages.find((p) => p.id === id)?.caption ?? id,
                        )
                        .join(", "),
            ).toEqual([]);
            const lastPictured = withPictures[withPictures.length - 1];
            expect(
                trayPages.filter((id) => withPictures.includes(id)).pop(),
                `The Edit with AI tray should end on the book's last page with a picture (${
                    pages.find((p) => p.id === lastPictured)?.caption
                }).`,
            ).toBe(lastPictured);
            await cancelAiImageEditor(page);
        },
    );

    await step(
        `Jump ${kJumpCount} times between far-apart pages: every picture of each page loads`,
        async () => {
            for (const [i, target] of farApartJumps(pages).entries()) {
                await goToPage(page, target.id);
                const where = `Jump ${i + 1}, to page ${target.caption},`;
                const shown = await getShownPagePictures(
                    editablePageFrame(page).locator(".bloom-page"),
                );
                expect(
                    shown.filter((p) => !p.loaded),
                    `${where} left pictures that did not load.`,
                ).toEqual([]);
                // A page whose pictures all failed to show would pass the check above, since
                // only shown pictures are in the list.
                if (withPictures.includes(target.id))
                    expect(
                        shown.filter((p) => p.loaded && p.file !== kPlaceholder)
                            .length,
                        `${where} has a picture in the book but shows none.`,
                    ).toBeGreaterThan(0);
                const saved = await readSavedPagePictures(
                    page,
                    book,
                    target.id,
                );
                const savedPlaceholders = saved.elsewhere.filter(
                    (file) => file === kPlaceholder,
                ).length;
                expect(
                    shown.filter((p) => p.file === kPlaceholder).length,
                    `${where} shows a placeholder where the book has a picture.`,
                ).toBeLessThanOrEqual(savedPlaceholders);
            }
        },
    );

    // The case asks for a PDF of the booklet insides, but the book is A4, a size that Bloom makes
    // no booklet of (PublishModel.AllowPdfBooklet), so the test makes the Simple PDF of it.
    await step("Make a Simple PDF: it completes with every page", async () => {
        // On a GitHub runner, BloomPdfMaker makes a 420 MB PDF of this book in under 20 s, and
        // Ghostscript then takes over two minutes to compress it (about a second a page).
        await choosePdfMode(page, "Simple", { timeout: slowed(360000) });
        expect(
            await getPdfPreviewPageCount(page),
            "The PDF should have a page for every page of the book.",
        ).toBe(pages.length);
    });

    const contentPageIds = pages
        .filter((p) => p.isContentPage)
        .map((p) => p.id);

    await step(
        "Make the ePUB: it completes with every content page",
        async () => {
            await openEpubPublishScreen(page);
            // Bloom takes about a second a page to make an ePUB of this book.
            await showEpubPreview(page, slowed(900000));
            const folder = getEpubPreviewContentFolder(page);
            const pagesText = (
                fs.readdirSync(folder, { recursive: true }) as string[]
            )
                .filter((name) => name.toLowerCase().endsWith(".xhtml"))
                .map((name) => fs.readFileSync(Path.join(folder, name), "utf8"))
                .join("\n");
            // An ePUB validator objects to an id that starts with a digit, so Bloom puts an "i"
            // before one (EpubMaker.FixIllegalIds).
            expect(
                contentPageIds.filter(
                    (id) =>
                        !pagesText.includes(`id="${id}"`) &&
                        !pagesText.includes(`id="i${id}"`),
                ),
                "The ePUB leaves out these content pages of the book.",
            ).toEqual([]);
        },
    );

    await step(
        "Make the BloomPUB: it completes with every content page",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const staged = await stageBloomPub(page);
            const htm = fs
                .readdirSync(staged)
                .filter((name) => name.toLowerCase().endsWith(".htm"));
            expect(htm, "The BloomPUB should hold one .htm file.").toHaveLength(
                1,
            );
            const html = fs.readFileSync(Path.join(staged, htm[0]), "utf8");
            expect(
                contentPageIds.filter((id) => !html.includes(`id="${id}"`)),
                "The BloomPUB leaves out these content pages of the book.",
            ).toEqual([]);
        },
    );
});
