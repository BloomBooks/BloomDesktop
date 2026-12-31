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
// - a PDF, an ePUB and a BloomPUB of the whole book each complete;
// - each far jump, the ePUB (per page), and each page edit (move, add, duplicate, remove, and the
//   redraw of a changed page's thumbnail) take no longer than a ceiling that a person would notice,
//   and the time of going back to the Collections tab is noted, as the case asks;
// - Bloom's memory does not keep climbing over the jumps, comes back down after each publish, and
//   does not keep climbing over a second round of the page edits.
// Memory is read as the Performance tool counts it (helpers/processMemory.ts), after garbage
// collection. Whether each of these is slower than in the previous version of Bloom stays with a
// person, as the pull request says, since the test has no earlier Bloom to compare with.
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
import { apiPost } from "../helpers/api";
import {
    addPageAndGetId,
    editablePageFrame,
    editBook,
    getPages,
    goToPage,
    typeInGroup,
    waitForBloomToHavePageAsItIs,
    waitForEditTabSettled,
    type IBookPage,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubPreviewContentFolder,
    openEpubPublishScreen,
    showEpubPreview,
} from "../helpers/epubPublish";
import { getShownPagePictures } from "../helpers/pageContent";
import {
    confirmRemovePageDialog,
    duplicatePageWithButton,
    movePageToSlotOf,
    openRemovePageDialog,
} from "../helpers/pageList";
import { pageThumbnail } from "../helpers/pageThumbnails";
import { choosePdfMode, getPdfPreviewPageCount } from "../helpers/pdfPrint";
import { getMegabytesAfterGarbageCollection } from "../helpers/processMemory";
import { openPublishDestination, stageBloomPub } from "../helpers/publish";
import { hideToolbox } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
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

// The ceilings below are what a person would notice as slow, set well above what this book takes
// on a developer's machine, so that a busy test machine does not fail them; each is still far
// below what a fault that the case looks for (a page that takes seconds to draw, an ePUB that
// takes minutes more) would take. The times measured are written in the test's annotations.

/**
 * The longest that half of the far jumps may take to draw their page, from asking for it to its
 * having loaded with its pictures. The case measured under a second on a developer's machine; on
 * a GitHub runner the median was 1.6 to 1.8 s.
 */
const kMedianDrawMs = 3000;

/** The longest that any one far jump may take to draw its page. A GitHub runner once took 8.6 s. */
const kSlowestDrawMs = 12000;

/**
 * The longest that making the ePUB may take for each content page. The case measured about 1 s on
 * a developer's machine; a GitHub runner took 2.2 to 2.3 s.
 */
const kEpubMsPerPage = 4000;

/**
 * The longest that one page edit may take, from the click to Bloom having done it. On a GitHub
 * runner the slowest, moving a page, took about 8 s.
 */
const kPageEditMs = 15000;

// On a GitHub runner, two readings of Bloom's memory with nothing leaking between them differed by
// up to 165 MB, so each memory ceiling is set above that. A leak like BL-9757's, which made Bloom
// stop responding, adds hundreds of MB more with every round.

/** The most private memory, in MB, that the far jumps after the first five may add. */
const kMaxJumpGrowthMb = 250;

/** The most private memory, in MB, that each publish may leave behind once Bloom is back in Edit. */
const kMaxPublishGrowthMb = 250;

/** The most private memory, in MB, that the second round of page edits may add. */
const kMaxEditGrowthMb = 250;

/** The median of some numbers. */
function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** How long `action` takes, in milliseconds. */
async function timed(action: () => Promise<unknown>): Promise<number> {
    const started = Date.now();
    await action();
    return Date.now() - started;
}

/**
 * Show a page in the Edit tab, as goToPage does, and return how long the page took to draw: from
 * asking Bloom for it to the page's document being set up with every picture in, which is the delay
 * that a person sees. goToPage's own time also holds its waits for Bloom to have the page being
 * left and for the Edit tab to settle afterwards, which a person does not wait for.
 */
async function goToPageTimingTheDrawing(
    page: Page,
    pageId: string,
): Promise<number> {
    // goToPage's waits before it asks, so that the Edit tab acts on the request at once. Like
    // goToPage, ask again when the tab refuses because it began loading something in the moment
    // between the wait and the request, and time from the request that it took.
    let asked = 0;
    let refusal: unknown;
    await waitForBloomToHavePageAsItIs(page);
    for (let attempt = 0; attempt < 3; attempt++) {
        await waitForEditTabSettled(page);
        refusal = undefined;
        asked = Date.now();
        await apiPost(page, "editView/jumpToPage", pageId, "text/plain").catch(
            (error) => {
                refusal = error;
            },
        );
        if (refusal === undefined) break;
    }
    if (refusal !== undefined)
        throw new Error(
            `The Edit tab refused to show page ${pageId} three times running: ${refusal}`,
        );
    await expect
        .poll(
            async () =>
                (await page
                    .frame({ name: "page" })
                    ?.locator(`.bloom-page[id="${pageId}"]`)
                    .count()
                    .catch(() => 0)) ?? 0,
            {
                timeout: slowed(60000),
                message: `Bloom never showed page ${pageId} in the Edit tab.`,
            },
        )
        .toBe(1);
    // The page shows once its pictures and fonts are in (whenPageIsDrawn in editablePage.ts). The
    // document's load event comes later, since it also waits for the files that CKEditor loads,
    // which change nothing on screen. So wait for what whenPageIsDrawn waits for, then read from the
    // document's own timing when it was set up and when its last picture arrived, so that how
    // long this check takes to ask does not count.
    const drawn = await editablePageFrame(page).evaluate(async () => {
        const navigation = () =>
            performance.getEntriesByType(
                "navigation",
            )[0] as PerformanceNavigationTiming;
        // The page's id can be in the document before the document has finished being parsed.
        while (!navigation()?.domContentLoadedEventEnd)
            await new Promise((resolve) => requestAnimationFrame(resolve));
        const pictures = Array.from(
            document.querySelectorAll<HTMLImageElement>(".bloom-page img"),
        );
        await Promise.all([
            ...pictures.map((img) => img.decode().catch(() => undefined)),
            document.fonts.ready,
        ]);
        const sources = new Set(pictures.map((img) => img.currentSrc));
        // A picture from the browser's memory cache has no entry, and arrived with the document.
        const arrivals = performance
            .getEntriesByType("resource")
            .filter((entry) => sources.has(entry.name))
            .map((entry) => (entry as PerformanceResourceTiming).responseEnd);
        return (
            performance.timeOrigin +
            Math.max(navigation().domContentLoadedEventEnd, ...arrivals)
        );
    });
    await waitForEditTabSettled(page);
    return Math.round(drawn - asked);
}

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

/** Write a measurement into the test's annotations, where the report shows it. */
function notePerformance(description: string): void {
    test.info().annotations.push({ type: "performance", description });
}

test("a 109-page picture dictionary offers every picture to Edit with AI, shows every picture after far jumps, publishes, and stays quick without its memory climbing [Test Case ID 670]", async ({
    bloomApp,
    step,
}) => {
    // Downloading 109 pages of pictures, then a PDF, an ePUB and a BloomPUB of them, and two
    // rounds of page edits.
    test.setTimeout(slowed(2400000));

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

    await step(
        "Go back to the Collections tab and note how long it takes",
        async () => {
            // The case asks only that this time be noted, and gives no limit. The Collections tab
            // draws a preview of all 109 pages, which can keep the window from taking a click
            // for a minute on a GitHub runner.
            const ms = await timed(() =>
                switchTab(page, "collection", slowed(300000)),
            );
            notePerformance(`going back to the Collections tab: ${ms} ms`);
            await switchTab(page, "edit", slowed(300000));
            await waitForEditTabSettled(page);
        },
    );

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

    /** Bloom's private memory after the jumps, before anything is published. */
    let megabytesBeforePublishing = 0;
    await step(
        `Jump ${kJumpCount} times between far-apart pages: every picture of each page loads, each jump is quick, and memory does not keep climbing`,
        async () => {
            const drawMs: number[] = [];
            // Read after every fifth jump. The first five warm Bloom up (caches, the editor's
            // code), so the climb is counted from the reading after them.
            const megabytes: number[] = [];
            for (const [i, target] of farApartJumps(pages).entries()) {
                drawMs.push(await goToPageTimingTheDrawing(page, target.id));
                if ((i + 1) % 5 === 0)
                    megabytes.push(
                        await getMegabytesAfterGarbageCollection(
                            page,
                            bloomApp.bloomPid,
                        ),
                    );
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
            const described =
                `ms to draw each page: ${drawMs.join(", ")}; ` +
                `private MB after every fifth jump: ${megabytes.map((m) => m.toFixed(0)).join(", ")}`;
            notePerformance(described);
            // A time of 0 or less would mean that the page's document loaded before it was asked
            // for, so that the jump reused a document and the drawing was not timed at all.
            expect(
                Math.min(...drawMs),
                `A jump's drawing could not be timed (${described}).`,
            ).toBeGreaterThan(0);
            // Soft, like every ceiling of this test, so that one slow measurement does not hide
            // the others.
            expect
                .soft(
                    median(drawMs),
                    `The median far jump draws its page slower than a person would notice (${described}).`,
                )
                .toBeLessThan(slowed(kMedianDrawMs));
            expect
                .soft(
                    Math.max(...drawMs),
                    `A far jump draws its page slower than a person would notice (${described}).`,
                )
                .toBeLessThan(slowed(kSlowestDrawMs));
            expect
                .soft(
                    Math.max(...megabytes) - megabytes[0],
                    `Memory climbs over the far jumps (${described}).`,
                )
                .toBeLessThan(kMaxJumpGrowthMb);
            megabytesBeforePublishing = megabytes[megabytes.length - 1];
        },
    );

    /**
     * Go back to the Edit tab after a publish, and check that Bloom's memory has come back down to
     * near what it was before anything was published.
     */
    async function expectMemoryBackDownAfter(what: string): Promise<void> {
        await switchTab(page, "edit", slowed(300000));
        await waitForEditTabSettled(page);
        const megabytes = await getMegabytesAfterGarbageCollection(
            page,
            bloomApp.bloomPid,
        );
        const described = `private MB before publishing ${megabytesBeforePublishing.toFixed(0)}, back in Edit after the ${what} ${megabytes.toFixed(0)}`;
        notePerformance(described);
        expect
            .soft(
                megabytes - megabytesBeforePublishing,
                `Memory did not come back down after the ${what} (${described}).`,
            )
            .toBeLessThan(kMaxPublishGrowthMb);
    }

    // The case asks for a PDF of the booklet insides, but the book is A4, a size that Bloom makes
    // no booklet of (PublishModel.AllowPdfBooklet), so the test makes the Simple PDF of it.
    await step(
        "Make a Simple PDF: it completes with every page, and memory comes back down after it",
        async () => {
            // On a GitHub runner, BloomPdfMaker makes a 420 MB PDF of this book in under 20 s, and
            // Ghostscript then takes over two minutes to compress it (about a second a page).
            await choosePdfMode(page, "Simple", slowed(360000));
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have a page for every page of the book.",
            ).toBe(pages.length);
            await expectMemoryBackDownAfter("PDF");
        },
    );

    const contentPageIds = pages
        .filter((p) => p.isContentPage)
        .map((p) => p.id);

    await step(
        "Make the ePUB: it completes with every content page, takes no longer a page than a person would notice, and memory comes back down after it",
        async () => {
            await openEpubPublishScreen(page);
            // Bloom takes about a second a page to make an ePUB of this book.
            const ms = await timed(() => showEpubPreview(page, slowed(900000)));
            const msPerPage = Math.round(ms / contentPageIds.length);
            notePerformance(
                `ePUB: ${ms} ms for ${contentPageIds.length} content pages, ${msPerPage} ms a page`,
            );
            expect
                .soft(
                    msPerPage,
                    `The ePUB took ${ms} ms for ${contentPageIds.length} content pages.`,
                )
                .toBeLessThan(slowed(kEpubMsPerPage));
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
            await expectMemoryBackDownAfter("ePUB");
        },
    );

    await step(
        "Make the BloomPUB: it completes with every content page, and memory comes back down after it",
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
            await expectMemoryBackDownAfter("BloomPUB");
        },
    );

    // The case's page edits change the book, so they come last. The second round shows whether
    // they keep adding to Bloom's memory once the first has warmed Bloom up.
    const megabytesAfterRound: number[] = [];
    for (const round of [1, 2]) {
        await step(
            `Page edits, round ${round} of 2: move, add, change, duplicate and remove a page, each quickly`,
            async () => {
                const editMs: Record<string, number> = {};
                const content = (await getPages(page)).filter(
                    (p) => p.isContentPage,
                );
                // Move a page a few places on. The page list draws only the thumbnails near the
                // page being shown, so both pages of the drag are next to it.
                await goToPage(page, content[20].id);
                editMs.move = await timed(() =>
                    movePageToSlotOf(page, content[21].id, content[24].id),
                );

                let added = "";
                editMs.add = await timed(async () => {
                    added = await addPageAndGetId(page, "Just Text");
                });

                // Bloom redraws a page's thumbnail from the page as it saves it on leaving it.
                await goToPage(page, added);
                const text = `Round ${round} of the page edits`;
                await typeInGroup(page, ".bloom-translationGroup", "khb", text);
                editMs.thumbnail = await timed(async () => {
                    await goToPage(page, content[20].id);
                    await expect(
                        pageThumbnail(page, added),
                        "The changed page's thumbnail never showed the text typed on it.",
                    ).toContainText(text, { timeout: slowed(kPageEditMs) });
                });

                await goToPage(page, added);
                let copy: IBookPage | undefined;
                editMs.duplicate = await timed(async () => {
                    copy = await duplicatePageWithButton(page);
                });

                await goToPage(page, copy!.id);
                editMs.remove = await timed(async () => {
                    await openRemovePageDialog(page);
                    await confirmRemovePageDialog(page);
                });

                megabytesAfterRound.push(
                    await getMegabytesAfterGarbageCollection(
                        page,
                        bloomApp.bloomPid,
                    ),
                );
                const described =
                    Object.entries(editMs)
                        .map(([name, ms]) => `${name} ${ms} ms`)
                        .join(", ") +
                    `; private MB after each round: ${megabytesAfterRound.map((m) => m.toFixed(0)).join(", ")}`;
                notePerformance(`page edits, round ${round}: ${described}`);
                for (const [name, ms] of Object.entries(editMs))
                    expect
                        .soft(
                            ms,
                            `The ${name} took longer than a person would find reasonable (${described}).`,
                        )
                        .toBeLessThan(slowed(kPageEditMs));
            },
        );
    }
    expect
        .soft(
            megabytesAfterRound[1] - megabytesAfterRound[0],
            `Memory climbs over a second round of page edits (private MB after each round: ${megabytesAfterRound.map((m) => m.toFixed(0)).join(", ")}).`,
        )
        .toBeLessThan(kMaxEditGrowthMb);
});
