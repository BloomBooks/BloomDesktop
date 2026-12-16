// Downloading a book from Bloom Library while Bloom is closed opens Bloom on the most recent
// collection, with the downloaded book selected and offered as a source to make a book from, that
// is, to translate. Automates the manual test "Download Opens For Translation" (Test Case ID 135).
//
// Bloom Library's "Download into Bloom" button hands Windows a bloom:// book order, and Windows
// starts Bloom.exe on it. That Bloom downloads the book into the "Books from BloomLibrary.org"
// collection and says "Download complete". When no other Bloom holds the single-instance token, it
// then starts as usual on the most recent collection, and selects the book that it downloaded
// (Program.Main, the IsBloomBookOrder branch, and WorkspaceView's PathToBookDownloadedAtStartup).
// The website's button and the trip through the system browser are not part of the test: it starts
// the Bloom on the order itself, as Windows does (launchBloomOnReadingOrder).
//
// "Close Bloom" is the fixture's restart: its callback runs while no Bloom is open, and the
// fixture's user settings name the test's collection as the most recent one. The book is one that
// testers keep on the sandbox, dev.bloomlibrary.org, for manual test cases. The download goes into
// Bloom's per-user data, so the Bloom runs with USERPROFILE moved to a folder of the test's: the
// book lands there, never in the person's own "Books from BloomLibrary.org".

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import type { Browser } from "@playwright/test";
import {
    connectOverCdpWithRetry,
    expect,
    findShellPage,
    test,
} from "../fixtures/bloomTest";
import {
    launchBloomOnReadingOrder,
    type ILaunchedReadingBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { applyRequestedViewport } from "../fixtures/viewport";
import { apiGetJson } from "../helpers/api";
import {
    bookOrderForUpload,
    findBooksOnDevServer,
    folderNameOfUploadedBook,
    getLatestUploadBaseUrl,
} from "../helpers/bloomLibraryServer";
import {
    getOpenCollectionName,
    getSelectedBookId,
    waitForCollectionReady,
} from "../helpers/collection";
import { switchTab } from "../helpers/workspace";

const COLLECTION_NAME = "download-opens-for-translation";

test.use({
    collectionSpec: { name: COLLECTION_NAME, languages: ["en"] },
});

/** The sandbox book to download, by bookInstanceId: "TC147 Text Languages Test Book". */
const kBookInstanceId = "f44843af-abc1-440b-91c2-043e898f00a0";

/** What Bloom names the collection that reading downloads go into (BookCollection). */
const kDownloadedBooksCollection = "Books From BloomLibrary.org";

/** The part of GET app/selectedBookInfo that this test reads. */
interface ISelectedBookInfo {
    id: string | null;
    collectionKind: string;
}

test("downloading a book while Bloom is closed opens Bloom offering the book for translation [Test Case ID 135]", async ({
    bloomApp,
}) => {
    // A real download, and Bloom starting three times.
    test.setTimeout(slowed(600000));

    const [book] = await findBooksOnDevServer([kBookInstanceId]);
    expect(
        book?.bookInstanceId,
        "The sandbox should still hold the book that the test downloads.",
    ).toBe(kBookInstanceId);
    const baseUrl = await getLatestUploadBaseUrl(book);
    const folderName = folderNameOfUploadedBook(baseUrl);

    const profile = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-download-profile-"),
    );
    // Windows names the app data folders of a profile only when they are there: .NET's
    // Environment.GetFolderPath gives "" for one that is not, and Bloom would then keep its
    // per-user data in a relative folder.
    const localAppData = Path.join(profile, "AppData", "Local");
    fs.mkdirSync(localAppData, { recursive: true });
    fs.mkdirSync(Path.join(profile, "AppData", "Roaming"), {
        recursive: true,
    });
    // Where a Bloom whose USERPROFILE is `profile` keeps its installed collections
    // (ProjectContext.InstalledCollectionsPath, in local app data).
    const bookFolder = Path.join(
        localAppData,
        "SIL",
        "Bloom",
        "Collections",
        kDownloadedBooksCollection,
        folderName,
    );

    try {
        // Close Bloom, and download the book while no Bloom is open.
        await bloomApp.restart(async () => {
            let downloading: ILaunchedReadingBloom | undefined;
            let browser: Browser | undefined;
            try {
                downloading = await launchBloomOnReadingOrder(
                    bookOrderForUpload(baseUrl, book.title),
                    bloomApp.collectionDir,
                    bloomApp.userSettingsDir,
                    { USERPROFILE: profile },
                );

                // When the download is complete, Bloom says so, and the test clicked OK.
                expect(
                    downloading.completeMessage,
                    "Bloom should say that the download is complete.",
                ).toBeDefined();
                expect(downloading.completeMessage!.join(" ")).toContain(
                    folderName,
                );
                expect(
                    JSON.parse(
                        fs.readFileSync(
                            Path.join(bookFolder, "meta.json"),
                            "utf8",
                        ),
                    ).bookInstanceId,
                    `The book should be in ${bookFolder}.`,
                ).toBe(kBookInstanceId);

                // Bloom opens, on the most recent collection.
                browser = await connectOverCdpWithRetry(downloading.cdpPort);
                const downloaded = await findShellPage(browser, downloading);
                await applyRequestedViewport(downloaded);
                await waitForCollectionReady(downloaded);
                expect(await getOpenCollectionName(downloaded)).toBe(
                    COLLECTION_NAME,
                );

                // It presents the downloaded book for translation: the book is selected, as a
                // source book outside the collection, and the book pane offers to make a book
                // from it.
                await switchTab(downloaded, "collection");
                expect(
                    await getSelectedBookId(downloaded),
                    "Bloom should open with the downloaded book selected.",
                ).toBe(kBookInstanceId);
                const selected = await apiGetJson<ISelectedBookInfo>(
                    downloaded,
                    "app/selectedBookInfo",
                );
                expect(
                    selected.collectionKind,
                    "The downloaded book should be a source book, not one of the collection's own.",
                ).not.toMatch(/^(main|error)$/);
                // Only the book pane's button: the book menu has an entry with the same test id.
                await expect(
                    downloaded.locator(
                        'button[data-testid="CollectionTab.MakeBookUsingThisTemplate"]',
                    ),
                    'The book pane should offer "Make a book using this source" for the downloaded book.',
                ).toBeEnabled({ timeout: slowed(30000) });
            } finally {
                await browser?.close().catch(() => {});
                await downloading?.stop();
            }
        });
    } finally {
        fs.rmSync(profile, { recursive: true, force: true });
    }
});
