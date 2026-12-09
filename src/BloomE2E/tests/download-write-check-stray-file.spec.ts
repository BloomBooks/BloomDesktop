// Downloading a book from Bloom Library while the Collections tab shows must not report "The
// downloaded book could not be opened." (BL-17419). Before each download, Bloom checks that it can
// write in the downloads collection (FolderWriteCheck.EnsureFolderExistsAndIsWritable): it writes a
// test file with a random name there and deletes it. The downloads collection's FileSystemWatcher
// sees that file; when the download takes longer than the watcher's half-second debounce, the
// Collections tab tries to open the test file's path as a downloaded book, after the file is gone.
//
// A test cannot follow the website's bloom:// link, so this does what the download does to the
// downloads collection: the write check's test file, then, once Bloom has noticed that file, the
// downloaded book's folder. Bloom selects a downloaded book when it notices its folder, so the test
// waits for that selection before it asks what problems Bloom reported.
//
// The downloads collection is the machine's own %LOCALAPPDATA%\SIL\Bloom\Collections\Books From
// BloomLibrary.org (AUTOMATION-DEBT.md, "Installed collections go in the machine's shared
// folder"), so the test removes the book it put there.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { getSelectedBookId } from "../helpers/collection";
import { copyFolder, removeFolder } from "../helpers/folders";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "download-write-check", languages: ["en"] },
});

const kDownloadsCollection = Path.join(
    process.env.LOCALAPPDATA!,
    "SIL",
    "Bloom",
    "Collections",
    "Books From BloomLibrary.org",
);

test("a download's write check does not make the Collections tab report that the downloaded book could not be opened", async ({
    page,
    bloomApp,
    step,
}) => {
    expect(
        fs.existsSync(kDownloadsCollection),
        `Sanity check: Bloom makes the downloads collection when it starts (${kDownloadsCollection})`,
    ).toBe(true);

    // A book to stand in for the one downloaded, with an id of its own.
    const staged = await step(
        "Make a book to stand in for a download",
        async () => {
            const made = await makeBookFromTemplate(page, "Basic Book");
            await switchTab(page, "collection");
            const stagingFolder = fs.mkdtempSync(
                Path.join(os.tmpdir(), "bl17419-"),
            );
            const folder = Path.join(
                stagingFolder,
                `BL-17419 download ${crypto.randomUUID().slice(0, 8)}`,
            );
            copyFolder(made, folder);
            const metaPath = Path.join(folder, "meta.json");
            const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
            meta.bookInstanceId = crypto.randomUUID();
            fs.writeFileSync(metaPath, JSON.stringify(meta));
            return { stagingFolder, folder, id: meta.bookInstanceId as string };
        },
    );
    if (!staged)
        throw new Error("No book was made to stand in for a download.");
    expect(
        bloomApp.takeNonFatalProblems(),
        "Sanity check: Bloom should have reported no problem before the download",
    ).toEqual([]);

    const downloaded = Path.join(
        kDownloadsCollection,
        Path.basename(staged.folder),
    );
    try {
        await step(
            "Write and delete a test file, as the write check does",
            async () => {
                // When the watcher's debounce ends, BookCollection.DebounceFolderChanged tells the
                // collection's list to reload, over Bloom's websocket, and then raises
                // FolderContentChanged, which the Collections tab handles on the same thread. So the
                // reload message says the Collections tab has had its chance to handle the test file.
                const socket = new WebSocket(
                    `ws://127.0.0.1:${bloomApp.httpPort + 1}`,
                );
                await new Promise<void>((resolve, reject) => {
                    socket.addEventListener("open", () => resolve());
                    socket.addEventListener("error", () =>
                        reject(new Error("Could not open Bloom's websocket")),
                    );
                });
                try {
                    const reloaded = new Promise<void>((resolve) => {
                        socket.addEventListener("message", (event) => {
                            const text = String(event.data);
                            if (
                                text.includes("editableCollectionList") &&
                                text.includes("reload:") &&
                                text.includes(
                                    Path.basename(kDownloadsCollection),
                                )
                            )
                                resolve();
                        });
                    });
                    const testFile = Path.join(
                        kDownloadsCollection,
                        `${crypto.randomBytes(4).toString("hex")}.tmp`,
                    );
                    fs.writeFileSync(testFile, "test contents");
                    fs.rmSync(testFile);
                    await Promise.race([
                        reloaded,
                        new Promise((_, reject) =>
                            setTimeout(
                                () =>
                                    reject(
                                        new Error(
                                            "Bloom never told the downloads collection's list to reload after the test file",
                                        ),
                                    ),
                                slowed(30000),
                            ),
                        ),
                    ]);
                } finally {
                    socket.close();
                }
            },
        );

        await step(
            "The downloaded book's folder arrives, and Bloom selects it",
            async () => {
                // The download moves the finished book folder in, all at once (the staging folder is
                // in %TEMP%, on the same drive as the downloads collection).
                fs.renameSync(staged.folder, downloaded);
                await expect
                    .poll(() => getSelectedBookId(page), {
                        message: "Bloom should select the downloaded book",
                        timeout: slowed(30000),
                    })
                    .toBe(staged.id);
            },
        );

        expect(
            bloomApp.takeNonFatalProblems(),
            "Bloom should report no problem about the write check's test file",
        ).toEqual([]);
    } finally {
        removeFolder(downloaded);
        removeFolder(staged.stagingFolder);
    }
});
