// The reference books: real books kept in bloom-testing-inputs, each in a collection of its own
// named visit-<name>, in a settled state: the state in which a visit to every page in the Edit tab
// changes nothing more. A later Bloom that changes how such a book looks, or rewrites any page of
// it, on a visit is doing something the version that settled the book did not, which a person then
// judges a bug, intended, or insignificant (tests/reference-books-survive-a-visit.spec.ts).
//
// A book is shown as it is stored by loading its .htm straight from Bloom's server into a frame of
// our own, as if someone opened the file, rather than in the Collections tab's preview, which shows
// the selected book after bringing it up to date (BookSelection.SelectBook calls
// Book.EnsureUpToDate); what that changes is part of what we want to see. The stored book is shown
// from a copy inside the selected book's folder, for the reason renderStoredBook gives.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import type { IBloomApp } from "../fixtures/bloomTest";
import {
    getSourceCollectionsRoot,
    makeCollectionXml,
} from "../fixtures/launchBloom";
import { downloadBookFromBloomLibrary } from "./bloomLibraryDownload";
import {
    bookHtmlPath,
    readContentLanguages,
    readPagesIgnoringOrder,
    readXmatterPackOfBook,
} from "./bookHtml";
import { editBook, getPages, waitForPageToSettle } from "./bookMaking";
import { selectBook } from "./collection";
import { selectPage } from "./pageThumbnails";
import { compareScreenshotsAllowingSmallShifts } from "./paintedPixels";
import { captureElement } from "./screenshot";
import { switchTab } from "./workspace";
import { slowed } from "../fixtures/slowMode";

/** What the name of each reference collection starts with. */
export const kReferenceCollectionPrefix = "visit-";

/** The id of the frame renderStoredBook puts over Bloom's window. */
const kStoredBookFrameId = "e2e-stored-book";

/**
 * The names of the reference collections among the test inputs (output/testing-inputs, or the
 * checkout BLOOM_TESTING_INPUTS_DIR names), in name order.
 */
export function listReferenceCollections(): string[] {
    return fs
        .readdirSync(getSourceCollectionsRoot(), { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() &&
                entry.name.startsWith(kReferenceCollectionPrefix),
        )
        .map((entry) => entry.name)
        .sort();
}

/** The one book folder in `collectionDir`; throws when there is not exactly one. */
export function findOnlyBookFolder(collectionDir: string): string {
    const books = fs
        .readdirSync(collectionDir, { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() &&
                fs.existsSync(
                    bookHtmlPath(Path.join(collectionDir, entry.name)),
                ),
        )
        .map((entry) => Path.join(collectionDir, entry.name));
    if (books.length !== 1)
        throw new Error(
            `A reference collection holds exactly one book; ${collectionDir} has ${books.length}: ` +
                books.map((b) => Path.basename(b)).join(", "),
        );
    return books[0];
}

/**
 * Make the collection Bloom has open into a copy of the reference collection named `collection`:
 * its settings (languages, front/back matter) and its one book, in place of whatever books the
 * collection had. Bloom is restarted to read them, and this returns the book's folder in the
 * collection. One Bloom serves every reference collection this way, since a test cannot choose
 * the collection its worker launches with.
 */
export async function openReferenceCollection(
    bloomApp: IBloomApp,
    collection: string,
): Promise<string> {
    const source = Path.join(getSourceCollectionsRoot(), collection);
    const sourceBook = findOnlyBookFolder(source);
    const sourceSettings = Path.join(source, `${collection}.bloomCollection`);
    await bloomApp.restart(() => {
        const dir = bloomApp.collectionDir;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory())
                fs.rmSync(Path.join(dir, entry.name), {
                    recursive: true,
                    force: true,
                });
            else if (entry.name.endsWith(".bloomCollection"))
                fs.copyFileSync(sourceSettings, Path.join(dir, entry.name));
        }
        fs.cpSync(sourceBook, Path.join(dir, Path.basename(sourceBook)), {
            recursive: true,
        });
    });
    return findOnlyBookFolder(bloomApp.collectionDir);
}

/** A book as it is stored: an image of each page, and each page's HTML, by page id. */
export interface IStoredBook {
    images: Map<string, Buffer>;
    pages: Map<string, string>;
}

/** The address at which Bloom's server serves the file at `filePath`. */
function bloomServerUrlFor(filePath: string): string {
    return (
        "/bloom/" +
        filePath
            .split(/[\\/]/)
            .map((part) => encodeURIComponent(part))
            .join("/")
    );
}

/** The folder, inside the selected book's folder, that renderStoredBook copies a stored book into. */
const kStoredCopyFolder = "e2e-stored-copy";

/**
 * Show a book as it is on disk, and return an image of each of its pages and each page's HTML:
 * the book in `selectedBookFolder`, or, when `storedBookFolder` is given, the book stored there.
 * `page` is Bloom's shell page; the frame this puts over it is removed again before this returns.
 *
 * Either way the book is shown from inside the folder of the book selected in Bloom, which this
 * selects first. Bloom's server takes a book's stylesheets from its folder only when that is the
 * selected book's folder (BloomServer.ProcessCssFile); for any other folder it serves its own copies
 * of them. So a stored book is first copied into a folder inside the selected book's folder, and
 * removed again afterwards, so that both sides of a comparison get their stylesheets the same way.
 * The collection's stylesheet, which a book links from the folder above it, goes with the copy.
 */
export async function renderStoredBook(
    page: Page,
    selectedBookFolder: string,
    storedBookFolder?: string,
): Promise<IStoredBook> {
    await switchTab(page, "collection");
    await selectBook(page, selectedBookFolder);
    let shownFolder = selectedBookFolder;
    const copyRoot = Path.join(selectedBookFolder, kStoredCopyFolder);
    if (storedBookFolder) {
        fs.rmSync(copyRoot, { recursive: true, force: true });
        shownFolder = Path.join(copyRoot, Path.basename(storedBookFolder));
        fs.cpSync(storedBookFolder, shownFolder, { recursive: true });
        // A book links its collection's stylesheet as ../customCollectionStyles.css, which for
        // the copy is a file in copyRoot. Give it the selected book's, so both sides share it.
        const collectionStyles = Path.join(
            Path.dirname(selectedBookFolder),
            "customCollectionStyles.css",
        );
        fs.copyFileSync(
            collectionStyles,
            Path.join(copyRoot, "customCollectionStyles.css"),
        );
    }
    const htmPath = bookHtmlPath(shownFolder);
    await page.evaluate(
        ({ id, src }) => {
            document.getElementById(id)?.remove();
            const frame = document.createElement("iframe");
            frame.id = id;
            // Tall enough for the largest page Bloom makes (A3 portrait at 96 dpi), so that a page
            // scrolled to the top of the frame is all in view.
            frame.style.cssText =
                "position:fixed;left:0;top:0;width:1700px;height:1700px;border:0;" +
                "background:white;z-index:2147483647";
            frame.src = src;
            document.body.appendChild(frame);
        },
        { id: kStoredBookFrameId, src: bloomServerUrlFor(htmPath) },
    );
    try {
        const frame = page.frameLocator(`#${kStoredBookFrameId}`);
        await waitForStoredBookLaidOut(page);
        const pages = frame.locator(".bloom-page[id]");
        const images = new Map<string, Buffer>();
        const count = await pages.count();
        if (count === 0)
            throw new Error(`Bloom's server showed no pages for ${htmPath}.`);
        for (let i = 0; i < count; i++) {
            const bookPage = pages.nth(i);
            const id = (await bookPage.getAttribute("id"))!;
            await bookPage.evaluate((element) =>
                element.scrollIntoView({ block: "start" }),
            );
            images.set(id, (await captureElement(bookPage)).png);
        }
        return { images, pages: await readPagesIgnoringOrder(page, htmPath) };
    } finally {
        await page.evaluate(
            (id) => document.getElementById(id)?.remove(),
            kStoredBookFrameId,
        );
        if (storedBookFolder)
            fs.rmSync(copyRoot, { recursive: true, force: true });
    }
}

// Wait until the frame renderStoredBook made has loaded its book, with every font and picture
// loaded (or failed), and the first frame of every video that is allowed to load showing.
async function waitForStoredBookLaidOut(page: Page): Promise<void> {
    await page.waitForFunction(
        (id) => {
            const frame = document.getElementById(
                id,
            ) as HTMLIFrameElement | null;
            const doc = frame?.contentDocument;
            return (
                !!doc &&
                doc.readyState === "complete" &&
                doc.location.href !== "about:blank"
            );
        },
        kStoredBookFrameId,
        { timeout: slowed(60000) },
    );
    await page
        .frameLocator(`#${kStoredBookFrameId}`)
        .locator("body")
        .evaluate(async (body) => {
            const doc = body.ownerDocument;
            await doc.fonts.ready;
            await Promise.all(
                [...doc.images].map((img) =>
                    img.complete
                        ? undefined
                        : new Promise((done) => {
                              img.addEventListener("load", done, {
                                  once: true,
                              });
                              img.addEventListener("error", done, {
                                  once: true,
                              });
                          }),
                ),
            );
            // A video draws its first frame only once it has loaded that much
            // (HAVE_CURRENT_DATA); until then the page shows it blank.
            await Promise.all(
                [...doc.querySelectorAll("video")]
                    .filter(
                        (video) =>
                            video.preload !== "none" &&
                            video.readyState < 2 &&
                            // NETWORK_NO_SOURCE: every source has already failed.
                            video.networkState !== 3,
                    )
                    .map(
                        (video) =>
                            new Promise((done, fail) => {
                                video.addEventListener("loadeddata", done, {
                                    once: true,
                                });
                                video.addEventListener("error", done, {
                                    once: true,
                                });
                                // A video whose sources all fail fires its error on the last
                                // source, not on itself.
                                video
                                    .querySelector("source:last-of-type")
                                    ?.addEventListener("error", done, {
                                        once: true,
                                    });
                                setTimeout(
                                    () =>
                                        fail(
                                            new Error(
                                                `The video ${video.currentSrc || video.querySelector("source")?.getAttribute("src")} neither loaded nor failed within 20 seconds.`,
                                            ),
                                        ),
                                    20000,
                                );
                            }),
                    ),
            );
        });
}

/**
 * Visit every page of the book in `bookFolder` in the Edit tab, in order, letting each settle as
 * a person reading it would, then go back to the Collections tab, which is when Bloom writes what
 * the visit changed.
 */
export async function visitEveryPage(
    page: Page,
    bookFolder: string,
): Promise<void> {
    await editBook(page, bookFolder);
    for (const bookPage of await getPages(page)) {
        await selectPage(page, bookPage.id);
        await waitForPageToSettle(page);
    }
    await switchTab(page, "collection");
}

/** How one page of a book differs between two renderStoredBook results. */
export interface IPageDifference {
    pageId: string;
    /** True when the page's saved HTML differs (attribute order aside). */
    written: boolean;
    /**
     * How many pixels of the page's image differ, allowing for a move of a pixel or two
     * (compareScreenshotsAllowingSmallShifts); 0 when it looks the same, -1 when its size changed
     * or it is missing from one of the two.
     */
    differingPixels: number;
    box?: { left: number; top: number; right: number; bottom: number };
    /** True when the page looks different: more than kMaxInsignificantPixels differ, or -1. */
    looksDifferent: boolean;
}

/**
 * Below this many differing pixels a page counts as looking the same: anti-aliasing at the edges
 * of text and pictures, not anything a reader would see.
 */
export const kMaxInsignificantPixels = 30;

/**
 * Each page that differs between `before` and `after`, whether in its saved HTML or in how it
 * looks (more than kMaxInsignificantPixels pixels, allowing small moves), in the order of `after`,
 * with pages only one of them has at the end.
 */
export async function compareStoredBooks(
    page: Page,
    before: IStoredBook,
    after: IStoredBook,
): Promise<IPageDifference[]> {
    const differences: IPageDifference[] = [];
    const ids = [
        ...after.pages.keys(),
        ...[...before.pages.keys()].filter((id) => !after.pages.has(id)),
    ];
    for (const pageId of ids) {
        const written = before.pages.get(pageId) !== after.pages.get(pageId);
        const beforeImage = before.images.get(pageId);
        const afterImage = after.images.get(pageId);
        let differingPixels = -1;
        let box: IPageDifference["box"];
        if (beforeImage && afterImage) {
            if (beforeImage.equals(afterImage)) differingPixels = 0;
            else {
                const comparison = await compareScreenshotsAllowingSmallShifts(
                    page,
                    beforeImage,
                    afterImage,
                );
                differingPixels = comparison.differingPixels;
                box = comparison.box;
            }
        }
        const looksDifferent =
            differingPixels < 0 || differingPixels > kMaxInsignificantPixels;
        if (written || looksDifferent)
            differences.push({
                pageId,
                written,
                differingPixels,
                box,
                looksDifferent,
            });
    }
    return differences;
}

/**
 * Keep the evidence of `differences` in `folder`: for each page, its before and after images and,
 * when it was written, its before and after HTML, named after the page id. Returns one line per
 * page, for a failure message.
 */
export function saveDifferences(
    folder: string,
    before: IStoredBook,
    after: IStoredBook,
    differences: IPageDifference[],
): string[] {
    fs.mkdirSync(folder, { recursive: true });
    const lines: string[] = [];
    for (const difference of differences) {
        const { pageId } = difference;
        const save = (name: string, content: Buffer | string | undefined) => {
            if (content !== undefined)
                fs.writeFileSync(
                    Path.join(folder, `${pageId}-${name}`),
                    content,
                );
        };
        save("before.png", before.images.get(pageId));
        save("after.png", after.images.get(pageId));
        if (difference.written) {
            save("before.html", before.pages.get(pageId));
            save("after.html", after.pages.get(pageId));
        }
        let look = "looks the same";
        if (difference.differingPixels < 0)
            look = "is missing from one side or changed size";
        else if (difference.looksDifferent)
            look = `looks different (${difference.differingPixels} pixels in ${JSON.stringify(difference.box)})`;
        lines.push(
            `page ${pageId} ${look}${difference.written ? ", and was written" : ""}`,
        );
    }
    return lines;
}

/** How many visits a reference book may take to settle. */
const kMaxSettlingRounds = 8;

/**
 * Settle the reference book that `bloomApp` has open (openReferenceCollection) and write it back
 * over the one in `storedCollectionDir`, a reference collection in a bloom-testing-inputs checkout.
 * `stored` is the book as it was stored and `afterFirstVisit` the book after one visit, as
 * renderStoredBook shows them. The book is visited again, each time in a Bloom started afresh,
 * until a visit changes nothing; `outputDir` then gets a "review" folder with each page that
 * differs from the book as it was stored, and a review.txt listing them, for the PR that updates
 * the checkout. Throws, keeping the last visit's changes in a "not-settling" folder, when the book
 * still changes on its kMaxSettlingRounds'th visit: some page of it changes on every visit, which
 * is a bug in itself.
 */
export async function settleReferenceBook(
    bloomApp: IBloomApp,
    storedCollectionDir: string,
    stored: IStoredBook,
    afterFirstVisit: IStoredBook,
    outputDir: string,
): Promise<void> {
    const bookFolder = () => findOnlyBookFolder(bloomApp.collectionDir);
    let previous = stored;
    let settled = afterFirstVisit;
    let round = 1;
    let lastChanges = await compareStoredBooks(
        bloomApp.page,
        previous,
        settled,
    );
    while (lastChanges.length > 0) {
        if (round >= kMaxSettlingRounds) {
            const lines = saveDifferences(
                Path.join(outputDir, "not-settling"),
                previous,
                settled,
                lastChanges,
            );
            throw new Error(
                `The book in ${storedCollectionDir} still changed on visit ${round}, so it has no ` +
                    `settled state to keep:\n${lines.join("\n")}`,
            );
        }
        previous = settled;
        // Each visit in a Bloom started afresh, as the test's own visit is: Bloom does more when it
        // first opens a book in a session than when it opens it again, so a book settled within one
        // session can still change when the test opens it.
        await bloomApp.restart();
        await visitEveryPage(bloomApp.page, bookFolder());
        settled = await renderStoredBook(bloomApp.page, bookFolder());
        lastChanges = await compareStoredBooks(
            bloomApp.page,
            previous,
            settled,
        );
        round++;
    }
    const review = saveDifferences(
        Path.join(outputDir, "review"),
        stored,
        settled,
        await compareStoredBooks(bloomApp.page, stored, settled),
    );
    fs.writeFileSync(
        Path.join(outputDir, "review", "review.txt"),
        `${Path.basename(storedCollectionDir)}: settled after ${round} visit(s). ` +
            `Pages that differ from the book as it was stored:\n` +
            (review.join("\n") || "(none)") +
            "\n",
    );
    replaceReferenceBook(bookFolder(), storedCollectionDir);
}

/** A Bloom Library book to add to the reference books, and how to name and describe it. */
export interface INewReferenceBook {
    /** The id in the book's link, https://bloomlibrary.org/book/<id>. */
    bloomLibraryId: string;
    /** The collection is named visit-<name>. */
    name: string;
    /** What the book is in the set for, for the manifest: the features it exercises. */
    purpose: string;
    /** Content languages written right to left, which the collection must say so of. */
    rightToLeftLanguages?: string[];
}

/**
 * Download `book` from Bloom Library into a new reference collection in the bloom-testing-inputs
 * checkout at `testingInputsDir`: a collection of its own whose languages and front/back matter
 * pack are the book's, so that Bloom does not adapt the book to the collection, and an entry in
 * the checkout's manifest.json naming the book's source, license and copyright. The book is as
 * Bloom Library has it; updating the reference books (see
 * tests/reference-books-survive-a-visit.spec.ts) settles it. `page` is used only as a DOM parser.
 * Returns the new collection's folder. Throws when that collection already exists. When adding
 * the book fails part way, the half-made collection is removed again, since a reference collection
 * that exists is taken to be complete.
 */
export async function addReferenceCollection(
    page: Page,
    testingInputsDir: string,
    book: INewReferenceBook,
): Promise<string> {
    const collectionDir = Path.join(
        testingInputsDir,
        "collections",
        kReferenceCollectionPrefix + book.name,
    );
    if (fs.existsSync(collectionDir))
        throw new Error(`${collectionDir} is already there.`);
    fs.mkdirSync(collectionDir, { recursive: true });
    try {
        await fillReferenceCollection(
            page,
            testingInputsDir,
            collectionDir,
            book,
        );
    } catch (error) {
        fs.rmSync(collectionDir, { recursive: true, force: true });
        throw error;
    }
    return collectionDir;
}

// The work of addReferenceCollection, in the new, empty `collectionDir`.
async function fillReferenceCollection(
    page: Page,
    testingInputsDir: string,
    collectionDir: string,
    book: INewReferenceBook,
): Promise<void> {
    const name = Path.basename(collectionDir);
    const downloaded = await downloadBookFromBloomLibrary(
        book.bloomLibraryId,
        collectionDir,
    );
    // Bloom Library keeps the uploader's folder name, which need not match the book's .htm (Bloom
    // renames such a folder when it opens the book). Name it after the .htm, as Bloom would.
    const htmFiles = fs
        .readdirSync(downloaded)
        .filter((file) => file.toLowerCase().endsWith(".htm"));
    if (htmFiles.length !== 1)
        throw new Error(
            `Expected one .htm in ${downloaded}, found: ${htmFiles.join(", ") || "(none)"}.`,
        );
    const bookFolder = Path.join(collectionDir, Path.parse(htmFiles[0]).name);
    if (bookFolder !== downloaded) fs.renameSync(downloaded, bookFolder);
    const languages = await readContentLanguages(page, bookFolder);
    if (languages.length === 0)
        throw new Error(
            `${bookFolder} names no content language in its data div.`,
        );
    fs.writeFileSync(
        Path.join(collectionDir, `${name}.bloomCollection`),
        makeCollectionXml(languages, readXmatterPackOfBook(bookFolder), {
            rightToLeftLanguages: book.rightToLeftLanguages,
        }),
        "utf8",
    );
    const meta = JSON.parse(
        fs.readFileSync(Path.join(bookFolder, "meta.json"), "utf8"),
    ) as { title?: string; license?: string; copyright?: string };
    const manifestPath = Path.join(testingInputsDir, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.collections[name] = {
        purpose:
            `Reference book for the visit test: "${meta.title ?? Path.basename(bookFolder)}", ${book.purpose}. ` +
            `From https://bloomlibrary.org/book/${book.bloomLibraryId}; license ${meta.license ?? "unknown"}, ${meta.copyright ?? "no copyright notice"}.`,
        usedBy: [
            "BloomDesktop src/BloomE2E tests/reference-books-survive-a-visit.spec.ts",
        ],
        automation: "automated",
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 4) + "\n");
}

/**
 * Put the book in `bookFolder` in place of the one in `referenceCollectionDir`, a reference
 * collection in a bloom-testing-inputs checkout. The book's folder name can differ from the old
 * one's (Bloom names a folder after the book's title), so the old folder is removed first.
 */
export function replaceReferenceBook(
    bookFolder: string,
    referenceCollectionDir: string,
): void {
    fs.rmSync(findOnlyBookFolder(referenceCollectionDir), {
        recursive: true,
        force: true,
    });
    fs.cpSync(
        bookFolder,
        Path.join(referenceCollectionDir, Path.basename(bookFolder)),
        { recursive: true },
    );
}
