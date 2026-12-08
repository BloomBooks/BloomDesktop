// A collection can live on a network drive that is mapped to a drive letter, on the same physical
// computer (Test Case ID 686): Bloom opens it, saves the books made in it to that drive, and
// opens it and its books again later.
//
// The test maps a free drive letter to a folder of this computer through the computer's own
// administrative share (\\localhost\C$\...), as the manual case's `net use N: "\\<computer>\C$\..."`
// does, so that every file Bloom reads or writes there goes through the network file system.
// Then it opens the collection by the drive letter, makes a book with some text, leaves the
// collection and opens it again.

import * as fs from "fs";
import * as os from "os";
import * as Path from "path";
import { expect, test } from "../fixtures/bloomTest";
import { writeNewCollection } from "../fixtures/launchBloom";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    clickBookTile,
    listEditableBooks,
    openOtherCollection,
} from "../helpers/collection";
import { getDriveType, mapFolderAsNetworkDrive } from "../helpers/networkDrive";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "network-drive-home", languages: ["en"] },
});

const kGroup = ".bloom-translationGroup";
const kText = "TC686 typed into a book on a network drive.";

/** True when `path` is on the drive whose root is `root` (such as "N:\\"), ignoring case. */
function isOnDrive(path: string, root: string): boolean {
    return path.toLowerCase().startsWith(root.toLowerCase());
}

test("a collection on a network drive mapped to a drive letter opens, saves its books there, and opens again [Test Case ID 686]", async ({
    bloomApp,
    step,
}) => {
    // Bloom closes its whole workspace and builds it again four times.
    test.setTimeout(slowed(300000));
    const homeCollection = bloomApp.collectionDir;
    // The long form of the temp folder: os.tmpdir() can be an 8.3 short path.
    const localRoot = fs.realpathSync.native(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-network-drive-")),
    );
    const localCollection = writeNewCollection(localRoot, {
        name: "On A Network Drive",
        languages: ["en"],
    });
    const removeLocalRoot = () =>
        fs.rmSync(localRoot, {
            recursive: true,
            force: true,
            maxRetries: 20,
            retryDelay: 500,
        });
    let drive: ReturnType<typeof mapFolderAsNetworkDrive>;
    try {
        drive = mapFolderAsNetworkDrive(localRoot);
    } catch (error) {
        removeLocalRoot();
        throw error;
    }
    try {
        const networkCollection = Path.join(
            drive.root,
            Path.basename(localCollection),
        );

        await step(
            `Map drive ${drive.letter}: to ${drive.sharePath}`,
            async () => {
                expect(
                    await getDriveType(drive.letter),
                    `Windows should treat ${drive.letter}: as a network drive`,
                ).toBe("Network");
                expect(
                    fs.existsSync(networkCollection),
                    "test setup: the collection should be reachable through the drive letter",
                ).toBe(true);
            },
        );

        const made = await step(
            "Open the collection by its drive letter, make a book in it and type in a page",
            async () => {
                const page = await openOtherCollection(
                    bloomApp,
                    networkCollection,
                );
                const bookFolder = await makeBookFromTemplate(
                    page,
                    "Basic Book",
                );
                expect(
                    isOnDrive(bookFolder, drive.root),
                    `Bloom should make the book on the network drive, but made it in ${bookFolder}`,
                ).toBe(true);
                await addPage(page, "Just Text", 1);
                const [textPage] = await getContentPages(page);
                await goToPage(page, textPage.id);
                await typeInGroup(page, kGroup, "en", kText);
                // The page goes to the file when the book leaves it.
                await goToPage(page, (await getPages(page))[0].id);
                return { bookFolder, pageId: textPage.id };
            },
        );
        if (!made)
            throw new Error("The book on the network drive was never made.");

        await step(
            "The book's file on the network drive has the text, and so does the folder that the drive maps",
            async () => {
                const page = bloomApp.page;
                expect(
                    (
                        await readSavedTextBoxTexts(
                            page,
                            made.bookFolder,
                            made.pageId,
                            kGroup,
                        )
                    ).en,
                    "the text saved in the book, read through the drive letter",
                ).toBe(kText);
                const localBookFolder = Path.join(
                    localRoot,
                    Path.relative(drive.root, made.bookFolder),
                );
                expect(
                    (
                        await readSavedTextBoxTexts(
                            page,
                            localBookFolder,
                            made.pageId,
                            kGroup,
                        )
                    ).en,
                    "the text saved in the book, read from the shared folder itself",
                ).toBe(kText);
            },
        );

        await step(
            "Leave the collection, open it again by its drive letter, and open the book in the Edit tab",
            async () => {
                await openOtherCollection(bloomApp, homeCollection);
                const page = await openOtherCollection(
                    bloomApp,
                    networkCollection,
                );
                const books = await listEditableBooks(page);
                expect(
                    books.map((book) => isOnDrive(book.folderPath, drive.root)),
                    "The collection should list the one book made in it, on the network drive",
                ).toEqual([true]);
                await clickBookTile(page, books[0].id);
                await switchTab(page, "edit");
                await goToPage(page, made.pageId);
                await expect(
                    editablePageFrame(page)
                        .locator(`${kGroup} .bloom-editable[lang="en"]`)
                        .first(),
                    "The reopened book should show the text typed before",
                ).toHaveText(kText, {
                    timeout: slowed(30000),
                    useInnerText: true,
                });
            },
        );
    } catch (error) {
        // The fixture keeps only the collection Bloom has open when the test fails, and the
        // cleanup below moves Bloom off this one and deletes it, so keep a copy for the report.
        try {
            fs.cpSync(
                localCollection,
                test.info().outputPath("network-collection"),
                {
                    recursive: true,
                },
            );
        } catch {
            // Best effort: the failure already being reported matters more than this copy.
        }
        throw error;
    } finally {
        try {
            // Bloom must let go of the drive before it goes, or it reports the collection missing.
            if (isOnDrive(bloomApp.collectionDir, drive.root))
                await openOtherCollection(bloomApp, homeCollection);
        } catch {
            // Bloom would not switch back (it may have crashed or stopped answering). A restart
            // starts it again on the test's first collection, off the drive.
            await bloomApp.restart();
        } finally {
            drive.unmap();
            removeLocalRoot();
        }
    }
});
