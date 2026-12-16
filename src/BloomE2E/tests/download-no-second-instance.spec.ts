// Downloading books from Bloom Library while Bloom is open starts no second Bloom, for the first
// book or for any later one. Automates the manual test "No Second Bloom Instance" (Test Case ID 129).
//
// Bloom Library's "Download into Bloom" button hands Windows a bloom:// book order, and Windows
// starts a new Bloom.exe on it. That Bloom downloads the book into the "Books from BloomLibrary.org"
// collection, says "Download complete", and, finding the single-instance token taken by the Bloom
// that is already open, exits instead of opening a window of its own (Program.Main, the
// IsBloomBookOrder branch). The website's button and the trip through the system browser are not
// part of the test: it starts the Bloom on the order itself, as Windows does, while the fixture's
// Bloom stays open and holds the token (prepareDownloadsWhileBloomRuns).
//
// The books are two that testers keep on the sandbox, dev.bloomlibrary.org, for manual test cases.
// The download goes into Bloom's per-user data, so each download runs with USERPROFILE moved to a
// folder of the test's: the books land there, never in the person's own "Books from
// BloomLibrary.org".

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { prepareDownloadsWhileBloomRuns } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    bookOrderForUpload,
    findBooksOnDevServer,
    folderNameOfUploadedBook,
    getLatestUploadBaseUrl,
} from "../helpers/bloomLibraryServer";
import { waitForCollectionReady } from "../helpers/collection";

test.use({
    collectionSpec: { name: "download-no-second-instance", languages: ["en"] },
});

/**
 * The sandbox books to download, by bookInstanceId: "Source Bubble Test Book 1 (from 6.2.1233
 * Alpha)" and "TC147 Text Languages Test Book". Two, so that the test sees the second download as
 * well as the first.
 */
const kBookInstanceIds = [
    "f2760750-e70f-45c8-9d61-ac0c22ee236a",
    "f44843af-abc1-440b-91c2-043e898f00a0",
];

/** What Bloom names the collection that reading downloads go into (BookCollection). */
const kDownloadedBooksCollection = "Books From BloomLibrary.org";

test("downloading books while Bloom is open starts no second Bloom [Test Case ID 129]", async ({
    page,
    bloomApp,
}) => {
    // Two real downloads, each in a Bloom that starts and stops.
    test.setTimeout(slowed(600000));

    const books = await findBooksOnDevServer(kBookInstanceIds);
    expect(
        books.map((book) => book.bookInstanceId).sort(),
        "The sandbox should still hold both books that the test downloads.",
    ).toEqual([...kBookInstanceIds].sort());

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
    const downloadFolder = Path.join(
        localAppData,
        "SIL",
        "Bloom",
        "Collections",
        kDownloadedBooksCollection,
    );
    // One temp folder, and so one single-instance token, for both downloads, as on a person's
    // machine: the second download finds the token as the first one left it.
    const downloads = prepareDownloadsWhileBloomRuns(bloomApp, {
        USERPROFILE: profile,
    });
    try {
        for (const [index, book] of books.entries()) {
            await test.step(`download book ${index + 1}: ${book.title}`, async () => {
                const baseUrl = await getLatestUploadBaseUrl(book);
                const folderName = folderNameOfUploadedBook(baseUrl);
                const download = await downloads.download(
                    bookOrderForUpload(baseUrl, book.title),
                );

                expect(
                    download.completeMessage,
                    "The Bloom started on the book order should say that the download is complete.",
                ).toBeDefined();
                expect(download.completeMessage!.join(" ")).toContain(
                    folderName,
                );
                // A second Bloom would have opened its main window or the Choose Collection
                // dialog, and answered on Bloom's HTTP ports while it did.
                expect(
                    download.served,
                    "The Bloom started on the book order should open no window of its own.",
                ).toBe(false);
                expect(
                    download.exitCode,
                    "The Bloom started on the book order should exit once the download is complete.",
                ).toBe(0);

                const bookFolder = Path.join(downloadFolder, folderName);
                expect(
                    fs.existsSync(Path.join(bookFolder, "meta.json")),
                    `The book should be in ${bookFolder}.`,
                ).toBe(true);
                expect(
                    JSON.parse(
                        fs.readFileSync(
                            Path.join(bookFolder, "meta.json"),
                            "utf8",
                        ),
                    ).bookInstanceId,
                ).toBe(book.bookInstanceId);

                // The Bloom that was open is still open and answering.
                await waitForCollectionReady(page);
            });
        }
    } finally {
        await downloads.dispose();
        fs.rmSync(profile, { recursive: true, force: true });
    }
});
