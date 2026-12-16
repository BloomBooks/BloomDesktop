// Making an ePUB takes about as long when the installed-collections folder holds many collections
// of books as when it holds none. Bloom adds each installed collection, and each template book in
// one, to the folders where it looks for the files that a book links to (ProjectContext's
// GetUserInstalledDirectories), and making an ePUB looks up many such files. In Bloom 4.8 that
// made a three-page book's ePUB take about 34 seconds instead of 6 for a person with 41 installed
// collections (BL-9023).
//
// Automates part of "ePUB Generation Performance" (Test Case ID 166). The case fills
// AppData\Local\SIL\Bloom\Collections with many collections and books and compares the time to
// make an ePUB with older versions of Bloom. The test compares this Bloom with many installed
// collections against the same Bloom with none, which shows the slowdown that BL-9023 was; it
// cannot run an older Bloom, so comparing with one stays manual.
//
// The installed collections are in Bloom's per-user data, so each timed Bloom runs with USERPROFILE
// moved to a folder of the test's: one whose installed-collections folder is empty, and one where
// it holds the test's collections. The person's own installed collections are never read or
// changed. Each collection is copies of the book that the test makes, some of them marked as
// templates, since Bloom searches only the template books of a collection.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPageAndGetId,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { apiGetJson } from "../helpers/api";
import { selectBook, type ICollectionInfo } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { openEpubPublishScreen, showEpubPreview } from "../helpers/epubPublish";
import { copyFolder } from "../helpers/folders";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "epub-many-installed-collections",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** How many collections the full installed-collections folder holds (BL-9023's reporter had 41). */
const kCollections = 40;
/** The name of each of those collections, before its number. */
const kCollectionName = "Installed Collection";
/** How many books each of those collections holds. */
const kBooksPerCollection = 10;
/** How many of each collection's books are templates, which Bloom searches for files. */
const kTemplatesPerCollection = 3;
/** The words on the book's pages of text. */
const kPageWords = ["The first page.", "The second page.", "The third page."];
/**
 * How many times the test starts Bloom with each installed-collections folder and makes the ePUB,
 * comparing the quickest. One ePUB can be slow for reasons that have nothing to do with the
 * folder, such as the machine being busy; a Bloom slowed by the folder is slow every time.
 */
const kRuns = 2;
/**
 * How much longer the ePUB may take with the full folder than with the empty one. On a developer's
 * machine the difference is well under a second; BL-9023's was half a minute.
 */
const kMoreTimeMs = 4000;

/**
 * Make a folder to stand in for a person's profile, with the application data folders that Bloom
 * asks Windows for: .NET's Environment.GetFolderPath gives "" for one that is not there, and Bloom
 * would then keep its per-user data in a relative folder. Returns the profile and its installed-
 * collections folder (ProjectContext.InstalledCollectionsPath), which it makes too.
 */
function makeProfile(name: string): { profile: string; collections: string } {
    const profile = fs.mkdtempSync(
        Path.join(os.tmpdir(), `bloom-e2e-${name}-profile-`),
    );
    const localAppData = Path.join(profile, "AppData", "Local");
    fs.mkdirSync(Path.join(profile, "AppData", "Roaming"), { recursive: true });
    const collections = Path.join(localAppData, "SIL", "Bloom", "Collections");
    fs.mkdirSync(collections, { recursive: true });
    return { profile, collections };
}

/**
 * Copy the book in `bookFolder` into `collectionFolder` as a book titled `title`, with an id of its
 * own, and marked as a template when `isTemplate` is set.
 */
function copyBookInto(
    bookFolder: string,
    collectionFolder: string,
    title: string,
    isTemplate: boolean,
): void {
    const oldName = Path.basename(bookFolder);
    const copy = Path.join(collectionFolder, title);
    copyFolder(bookFolder, copy);
    const html = Path.join(copy, `${oldName}.htm`);
    fs.renameSync(html, Path.join(copy, `${title}.htm`));
    const metaPath = Path.join(copy, "meta.json");
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as Record<
        string,
        unknown
    >;
    meta.bookInstanceId = randomUUID();
    meta.title = title;
    // The name that BookMetaData.IsSuitableForMakingShells has in meta.json.
    meta.suitableForMakingShells = isTemplate;
    fs.writeFileSync(metaPath, JSON.stringify(meta));
}

/** Fill `collections` with kCollections collections of copies of the book in `bookFolder`. */
function fillInstalledCollections(
    bookFolder: string,
    collections: string,
): void {
    for (let c = 1; c <= kCollections; c++) {
        const collection = Path.join(collections, `${kCollectionName} ${c}`);
        fs.mkdirSync(collection);
        for (let b = 1; b <= kBooksPerCollection; b++)
            copyBookInto(
                bookFolder,
                collection,
                `Book ${c}-${b}`,
                b <= kTemplatesPerCollection,
            );
    }
}

/**
 * Start Bloom again with USERPROFILE moved to the profile of `installed`, check that Bloom lists
 * `collectionCount` collections from its installed-collections folder, select the book in
 * `bookFolder`, and return how long the ePUB screen took from clicking Preview to showing the
 * book's first page.
 */
async function timeEpubInNewBloom(
    bloomApp: IBloomApp,
    installed: { profile: string; collections: string },
    collectionCount: number,
    bookFolder: string,
): Promise<number> {
    const page: Page = await bloomApp.restart(undefined, {
        environment: { USERPROFILE: installed.profile },
    });
    await selectBook(page, bookFolder);
    // Bloom adds a collection of its own to the folder, for the books that it downloads, so only
    // the test's collections are counted.
    const folder = Path.resolve(installed.collections).toLowerCase();
    const listed = (
        await apiGetJson<ICollectionInfo[]>(page, "collections/list")
    ).filter(
        (c) =>
            Path.resolve(c.id).toLowerCase().startsWith(folder) &&
            Path.basename(c.id).startsWith(kCollectionName),
    );
    expect(
        listed.length,
        `Sanity check: Bloom should list the test's collections in ${installed.collections}`,
    ).toBe(collectionCount);
    await openEpubPublishScreen(page);
    const started = Date.now();
    await showEpubPreview(page);
    return Date.now() - started;
}

test("an ePUB takes about as long to make with many installed collections as with none [Test Case ID 166]", async ({
    page,
    bloomApp,
    step,
}) => {
    // Bloom starts 2 * kRuns times, and makes the ePUB each time.
    test.setTimeout(slowed(900000));

    const empty = makeProfile("no-collections");
    const full = makeProfile("many-collections");
    try {
        const bookFolder = await step(
            `Make a book with ${kPageWords.length} pages of text`,
            async () => {
                const folder = await makeBookFromTemplate(page, "Basic Book");
                for (const words of kPageWords) {
                    await addPageAndGetId(page, "Just Text");
                    await typeInGroup(
                        page,
                        ".bloom-translationGroup",
                        "en",
                        words,
                    );
                }
                await waitForEditTabSettled(page);
                await switchTab(page, "collection");
                return folder;
            },
        );
        if (!bookFolder)
            throw new Error("The step that makes the book returned nothing.");

        await step(
            `Fill a second installed-collections folder with ${kCollections} collections of ${kBooksPerCollection} books`,
            () => {
                fillInstalledCollections(bookFolder, full.collections);
                const books = fs
                    .readdirSync(full.collections)
                    .flatMap((c) =>
                        fs.readdirSync(Path.join(full.collections, c)),
                    );
                expect(
                    books.length,
                    "Sanity check: the full folder should hold every book",
                ).toBe(kCollections * kBooksPerCollection);
                expect(
                    fs.readdirSync(empty.collections),
                    "Sanity check: the empty folder should hold nothing",
                ).toEqual([]);
            },
        );

        const emptyMs: number[] = [];
        const fullMs: number[] = [];
        for (let run = 1; run <= kRuns; run++) {
            await step(
                `Run ${run}: with no installed collections, time the ePUB`,
                async () => {
                    emptyMs.push(
                        await timeEpubInNewBloom(
                            bloomApp,
                            empty,
                            0,
                            bookFolder,
                        ),
                    );
                },
            );
            await step(
                `Run ${run}: with ${kCollections} installed collections, time the ePUB`,
                async () => {
                    fullMs.push(
                        await timeEpubInNewBloom(
                            bloomApp,
                            full,
                            kCollections,
                            bookFolder,
                        ),
                    );
                },
            );
        }

        const quickestEmpty = Math.min(...emptyMs);
        const quickestFull = Math.min(...fullMs);
        const times = `with ${kCollections} installed collections ${quickestFull} ms (quickest of ${fullMs.join(", ")} ms), with none ${quickestEmpty} ms (quickest of ${emptyMs.join(", ")} ms)`;
        test.info().annotations.push({
            type: "time to make the ePUB",
            description: times,
        });
        expect(
            quickestFull - quickestEmpty,
            `The ePUB took too much longer with many installed collections: ${times}`,
        ).toBeLessThan(slowed(kMoreTimeMs));
    } finally {
        fs.rmSync(empty.profile, { recursive: true, force: true });
        fs.rmSync(full.profile, { recursive: true, force: true });
    }
});
