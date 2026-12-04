// The reference books: real books kept in bloom-testing-inputs, each in a collection of its own
// named visit-<name>, in a settled state: the state in which a visit to every page in the Edit tab
// changes nothing more. A later Bloom that changes how such a book looks, or rewrites any page of
// it, on a visit is doing something the version that settled the book did not, which a person then
// judges a bug, intended, or insignificant (tests/reference-books-survive-a-visit.spec.ts).
//
// A book is shown as it is stored by loading its .htm straight from Bloom's server into a frame of
// our own, as if someone opened the file, rather than in the Collections tab: selecting a book
// there brings it up to date (BookSelection.SelectBook calls Book.EnsureUpToDate) before it is
// shown, and what that changes is part of what we want to see.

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
import { selectPage } from "./pageThumbnails";
import { compareScreenshotsAllowingSmallShifts } from "./paintedPixels";
import { captureElement } from "./screenshot";
import { switchTab } from "./workspace";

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

/**
 * Show the book stored in `bookFolder` as it is on disk, without selecting it in Bloom (see the
 * top of this file), and return an image of each of its pages and each page's HTML. `page` is
 * Bloom's shell page; the frame this puts over it is removed again before this returns.
 */
export async function renderStoredBook(
    page: Page,
    bookFolder: string,
): Promise<IStoredBook> {
    const htmPath = bookHtmlPath(bookFolder);
    await page.evaluate(
        ({ id, src }) => {
            document.getElementById(id)?.remove();
            const frame = document.createElement("iframe");
            frame.id = id;
            // Tall enough for the largest page Bloom makes (A4/Letter portrait at 96 dpi), so that
            // a page scrolled to the top of the frame is all in view.
            frame.style.cssText =
                "position:fixed;left:0;top:0;width:1400px;height:1400px;border:0;" +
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
    }
}

// Wait until the frame renderStoredBook made has loaded its book, with every font and picture
// loaded (or failed).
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
        { timeout: 60000 },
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
            differences.push({ pageId, written, differingPixels, box });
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
        else if (difference.differingPixels > kMaxInsignificantPixels)
            look = `looks different (${difference.differingPixels} pixels in ${JSON.stringify(difference.box)})`;
        lines.push(
            `page ${pageId} ${look}${difference.written ? ", and was written" : ""}`,
        );
    }
    return lines;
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
 * Returns the new collection's folder. Throws when that collection already exists.
 */
export async function addReferenceCollection(
    page: Page,
    testingInputsDir: string,
    book: INewReferenceBook,
): Promise<string> {
    const name = kReferenceCollectionPrefix + book.name;
    const collectionDir = Path.join(testingInputsDir, "collections", name);
    if (fs.existsSync(collectionDir))
        throw new Error(`${collectionDir} is already there.`);
    fs.mkdirSync(collectionDir, { recursive: true });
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
    return collectionDir;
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
