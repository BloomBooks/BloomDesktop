// A folder of installed collections that a test fills, and the time that a Bloom using it takes to
// make an ePUB (Test Case ID 166).
//
// Bloom adds each installed collection, and each template book in one, to the folders where it
// looks for the files that a book links to (ProjectContext's GetUserInstalledDirectories), and
// making an ePUB looks up many such files. In Bloom 4.8 that made a three-page book's ePUB take
// about 34 seconds instead of 6 for a person with 41 installed collections (BL-9023).
//
// The installed collections are in Bloom's per-user data, so each timed Bloom runs with USERPROFILE
// moved to a folder of the test's (makeProfile). The person's own installed collections are never
// read or changed. Each collection is copies of a book that the test makes, some of them marked as
// templates, since Bloom searches only the template books of a collection.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, type IBloomApp } from "../fixtures/bloomTest";
import { apiGetJson } from "./api";
import {
    addPageAndGetId,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditTabSettled,
} from "./bookMaking";
import { selectBook, type ICollectionInfo } from "./collection";
import { openEpubPublishScreen, showEpubPreview } from "./epubPublish";
import { copyFolder } from "./folders";
import { switchTab } from "./workspace";

/** How many collections a full installed-collections folder holds (BL-9023's reporter had 41). */
export const kCollections = 40;
/** The name of each of those collections, before its number. */
const kCollectionName = "Installed Collection";
/** How many books each of those collections holds. */
export const kBooksPerCollection = 10;
/** How many of each collection's books are templates, which Bloom searches for files. */
const kTemplatesPerCollection = 3;
/** The words on the pages of text of the book that makeEpubTestBook() makes. */
export const kPageWords = [
    "The first page.",
    "The second page.",
    "The third page.",
];

/** A folder that stands in for a person's profile, and its installed-collections folder. */
export interface IProfile {
    profile: string;
    collections: string;
}

/**
 * Make a folder to stand in for a person's profile, with the application data folders that Bloom
 * asks Windows for: .NET's Environment.GetFolderPath gives "" for one that is not there, and Bloom
 * would then keep its per-user data in a relative folder. Returns the profile and its installed-
 * collections folder (ProjectContext.InstalledCollectionsPath), which it makes too.
 */
export function makeProfile(name: string): IProfile {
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
 * Make a book from Basic Book with a page of text for each of kPageWords, and go back to the
 * Collection tab. Returns the book's folder.
 */
export async function makeEpubTestBook(page: Page): Promise<string> {
    const folder = await makeBookFromTemplate(page, "Basic Book");
    for (const words of kPageWords) {
        await addPageAndGetId(page, "Just Text");
        await typeInGroup(page, ".bloom-translationGroup", "en", words);
    }
    await waitForEditTabSettled(page);
    await switchTab(page, "collection");
    return folder;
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

/**
 * Fill `collections` with kCollections collections of kBooksPerCollection copies of the book in
 * `bookFolder`, and check that it then holds every book.
 */
export function fillInstalledCollections(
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
    const books = fs
        .readdirSync(collections)
        .flatMap((c) => fs.readdirSync(Path.join(collections, c)));
    expect(
        books.length,
        "Sanity check: the full installed-collections folder should hold every book",
    ).toBe(kCollections * kBooksPerCollection);
}

/**
 * Start Bloom again with USERPROFILE moved to the profile of `installed`, check that Bloom lists
 * `collectionCount` collections from its installed-collections folder, select the book in
 * `bookFolder`, and return how long the ePUB screen took from clicking Preview to showing the
 * book's first page.
 */
export async function timeEpubInNewBloom(
    bloomApp: IBloomApp,
    installed: IProfile,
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

/** Remove the folders of the profiles that makeProfile() made. */
export function removeProfiles(...profiles: IProfile[]): void {
    for (const p of profiles)
        fs.rmSync(p.profile, { recursive: true, force: true });
}
