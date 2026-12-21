// The "Books from BloomLibrary.org" collection, which a book downloaded for reading goes into, for
// tests that download real books. Bloom keeps it in its per-user data, so a test moves that data to
// a folder of its own: the books never land among the person's own downloads.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, type Page } from "@playwright/test";
import { apiGetJson } from "./api";
import {
    bookOrderForUpload,
    findBooksOnDevServer,
    folderNameOfUploadedBook,
    getLatestUploadBaseUrl,
} from "./bloomLibraryServer";
import {
    waitForCollectionReady,
    type IBookInfo,
    type ICollectionInfo,
} from "./collection";
import type { IBloomApp } from "../fixtures/bloomTest";
import {
    prepareDownloadsWhileBloomRuns,
    type IReadingDownload,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";

/** What Bloom names the collection that reading downloads go into (BookCollection). */
const kDownloadedBooksCollection = "Books From BloomLibrary.org";

/** A Windows user profile for Bloom to keep its per-user data in, in place of the person's own. */
export interface IDownloadProfile {
    /** The environment variables that make a Bloom use the profile. */
    environment: Record<string, string>;
    /**
     * The folder of the "Books from BloomLibrary.org" collection of a Bloom that uses the profile
     * (BookDownload.DownloadFolder). Bloom makes it when it starts.
     */
    downloadFolder: string;
    /**
     * The folder that holds the installed collections of a Bloom that uses the profile, which a
     * Bloom Pack is unpacked into (ProjectContext.GetInstalledCollectionsDirectory).
     */
    installedCollectionsFolder: string;
}

/** Make an empty user profile in `profileFolder`, which need not be there yet. */
export function makeDownloadProfile(profileFolder: string): IDownloadProfile {
    // os.tmpdir() can give an 8.3 short path (C:\Users\RUNNER~1\... on GitHub's runners), unlike
    // a real USERPROFILE. Bloom lists a collection's books by their long path, so under a short
    // USERPROFILE it cannot find the book that it just downloaded.
    fs.mkdirSync(profileFolder, { recursive: true });
    const profile = fs.realpathSync.native(profileFolder);
    // Windows names the app data folders of a profile only when they are there: .NET's
    // Environment.GetFolderPath gives "" for one that is not, and Bloom would then keep its
    // per-user data in a relative folder.
    const localAppData = Path.join(profile, "AppData", "Local");
    fs.mkdirSync(localAppData, { recursive: true });
    fs.mkdirSync(Path.join(profile, "AppData", "Roaming"), {
        recursive: true,
    });
    const installedCollectionsFolder = Path.join(
        localAppData,
        "SIL",
        "Bloom",
        "Collections",
    );
    return {
        environment: { USERPROFILE: profile },
        downloadFolder: Path.join(
            installedCollectionsFolder,
            kDownloadedBooksCollection,
        ),
        installedCollectionsFolder,
    };
}

/**
 * The ids of the books that the Bloom behind `page` lists in its "Books from BloomLibrary.org"
 * collection, or none while it does not list the collection at all.
 */
export async function listDownloadedBookIds(page: Page): Promise<string[]> {
    const collections = await apiGetJson<ICollectionInfo[]>(
        page,
        "collections/list",
    );
    const downloads = collections.find(
        (c) => Path.basename(c.id) === kDownloadedBooksCollection,
    );
    if (!downloads) return [];
    const books = await apiGetJson<IBookInfo[]>(
        page,
        `collections/books?collection-id=${encodeURIComponent(downloads.id)}`,
    );
    return books.map((book) => book.id);
}

/** What watchForDownloads returns. */
export interface IDownloadWatch {
    /**
     * Wait until Bloom has noticed a change to its downloaded books while `bookFolder` was among
     * them, or, with no `bookFolder`, until it has noticed any change.
     */
    waitForNotice: (bookFolder?: string) => Promise<void>;
    stop: () => void;
}

/**
 * Listen for the Bloom on `httpPort` noticing changes to `downloadFolder`, its collection of
 * downloaded books. Half a second after the last change there, Bloom tells its front end over its
 * websocket to reload that collection, and at once, on the same thread, the Collections tab opens
 * whatever it was that changed (BookCollection.DebounceFolderChanged). A test that says what Bloom
 * did NOT do about a download waits for this first; otherwise it could ask before Bloom has seen
 * the download.
 */
export async function watchForDownloads(
    httpPort: number,
    downloadFolder: string,
): Promise<IDownloadWatch> {
    // The names in the folder at each notice. A download moves a finished book into place as a whole
    // folder, so a name is enough; reading the book here could meet one that is being replaced.
    const notices: string[][] = [];
    const socket = new WebSocket(`ws://127.0.0.1:${httpPort + 1}`);
    socket.addEventListener("message", (event) => {
        const text = String(event.data);
        if (
            !text.includes("editableCollectionList") ||
            !text.includes("reload:") ||
            !text.includes(kDownloadedBooksCollection)
        )
            return;
        notices.push(fs.readdirSync(downloadFolder));
    });
    await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve());
        socket.addEventListener("error", () =>
            reject(new Error("Could not open Bloom's websocket.")),
        );
    });

    return {
        waitForNotice: async (bookFolder) => {
            await expect
                .poll(() => notices, {
                    timeout: slowed(30000),
                    message: `Bloom never noticed ${bookFolder ?? "any change"} in ${downloadFolder}.`,
                })
                .toContainEqual(
                    expect.arrayContaining(
                        bookFolder ? [Path.basename(bookFolder)] : [],
                    ),
                );
        },
        stop: () => socket.close(),
    };
}

/** The open Bloom of withBloomOpenForDownloads, and how to download books while it is open. */
export interface IBloomOpenForDownloads {
    page: Page;
    watch: IDownloadWatch;
    /**
     * Download the sandbox book with this book instance id, check that the download succeeded, and
     * return the book's folder in the "Books from BloomLibrary.org" collection.
     */
    downloadBook: (bookId: string) => Promise<string>;
    /** Start a download of whatever `bookOrder` names, and say what it did. */
    download: (bookOrder: string) => Promise<IReadingDownload>;
}

/**
 * Restart the fixture's Bloom with its per-user data in a folder of the test's, so that it has an
 * empty collection of downloaded books of its own, and run `body` while it is open. The downloads
 * that `body` starts run in Blooms of their own, as Bloom Library's "Download into Bloom" button
 * starts them, and put their books in that collection.
 */
export async function withBloomOpenForDownloads(
    bloomApp: IBloomApp,
    body: (bloom: IBloomOpenForDownloads) => Promise<void>,
): Promise<void> {
    // Beside the collection, in the temp folder that the fixture deletes once Bloom has exited.
    const { environment, downloadFolder } = makeDownloadProfile(
        fs.mkdtempSync(
            Path.join(Path.dirname(bloomApp.collectionDir), "profile-"),
        ),
    );
    const page = await bloomApp.restart(undefined, { environment });
    // As it starts, Bloom restores the book that was selected when it last closed, which may be
    // one that an earlier test in the collection made. Until then the selection is empty, so a
    // body that reads the selection first would see it change under it.
    await waitForCollectionReady(page);
    expect(
        fs.existsSync(downloadFolder),
        `Sanity check: Bloom should have made ${downloadFolder} as it started.`,
    ).toBe(true);
    const downloads = prepareDownloadsWhileBloomRuns(bloomApp, environment);
    const watch = await watchForDownloads(bloomApp.httpPort, downloadFolder);
    try {
        await body({
            page,
            watch,
            download: downloads.download,
            downloadBook: async (bookId) => {
                const [book] = await findBooksOnDevServer([bookId]);
                expect(
                    book?.bookInstanceId,
                    "The sandbox should still hold the book that the test downloads.",
                ).toBe(bookId);
                const baseUrl = await getLatestUploadBaseUrl(book);
                const download = await downloads.download(
                    bookOrderForUpload(baseUrl, book.title),
                );
                expect(
                    download.completeMessage,
                    `The download should have succeeded. Its problems: ${download.problems.join("; ")}`,
                ).toBeDefined();
                return Path.join(
                    downloadFolder,
                    folderNameOfUploadedBook(baseUrl),
                );
            },
        });
    } finally {
        watch.stop();
        await downloads.dispose();
    }
}
