// Publish: BloomPUB's "Make All BloomPUBs from Collection" makes the BloomPUBs and the .bloomshelf
// file even when the dialog never learned the bookshelf's name from Bloom Library (BL-17346).
//
// The dialog knows only the bookshelf's url key (the collection's bookshelf in Settings) and asks
// Bloom Library's Contentful for its name (useGetLabelForCollection). It sends the name with Make
// only once that answer has come. When it never comes (offline, or a key Contentful does not know),
// Make sends whatever Bloom last saved as the label. In the session in which a collection's bulk
// options were first created in memory, that is null (CollectionSettings' default
// BulkBloomPubPublishSettings), and BulkBloomPubCreator.PublishAllBooksAsync then failed with
// "Object reference not set to an instance of an object" while writing the .bloomshelf file. In a
// later session the saved label reads back as "", and the .bloomshelf file then names the
// bookshelf "", so Bloom Reader showed a shelf with no name.
//
// The test uses a bookshelf key that Contentful does not know, so the name never comes, and gives
// Bloom a temp folder of its own, where it makes the files.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    openMakeAllBloomPubsDialog,
    readBookshelfFile,
    setMakeAllBloomPubsOption,
} from "../helpers/bulkBloomPub";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { realClick } from "../helpers/realClick";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

/** A bookshelf url key that Bloom Library does not have, so the dialog never learns its name. */
const UNKNOWN_BOOKSHELF = "no-such-bookshelf-bl17346";
const BOOK_TITLE = "Unknown Bookshelf Book";

test.use({
    tempFolderName: "own-temp",
    collectionSpec: {
        name: "bulk-bloompub-unknown-bookshelf-name",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
        bookshelf: UNKNOWN_BOOKSHELF,
    },
});

/** The messages the progress box is showing, one to each paragraph, in order. */
async function getProgressMessages(progressLog: Locator): Promise<string[]> {
    return (await progressLog.locator("p").allInnerTexts()).map((message) =>
        message.trim(),
    );
}

/**
 * Click Make in the open dialog and wait until the progress box either says "Done." or reports
 * that something went wrong. Returns every message it showed.
 */
async function makeAndWaitForTheEnd(page: Page): Promise<string[]> {
    const dialog = page
        .getByRole("dialog")
        .filter({ hasText: "Make All BloomPUBs from Collection" });
    await realClick(dialog.getByRole("button", { name: "Make", exact: true }));
    await expect(dialog).toBeHidden();
    const progressLog = page.getByTestId("progress-box-log");
    let messages: string[] = [];
    await expect
        .poll(
            async () => {
                messages = await getProgressMessages(progressLog);
                return (
                    messages.at(-1) === "Done." ||
                    messages.some((message) => /went wrong/i.test(message))
                );
            },
            {
                timeout: slowed(180000),
                message: "Make All BloomPUBs neither finished nor failed",
            },
        )
        .toBe(true);
    return messages;
}

test("Make All BloomPUBs makes the .bloomshelf file when the bookshelf's name is unknown (BL-17346)", async ({
    page,
    bloomApp,
    step,
}) => {
    const bookFolder = await step(
        "Make a book with a page of text",
        async () => {
            await switchTab(page, "collection");
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
            await addPage(page, "Just Text");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                `${BOOK_TITLE}.`,
            );
            await goToPage(page, (await getPages(page))[0].id);
            return findBookFolder(page, BOOK_TITLE);
        },
    );
    if (!bookFolder) throw new Error("The book was not made.");

    await step(
        "Open Make All BloomPUBs and ask for a .bloomshelf file",
        async () => {
            await switchTab(page, "collection");
            await selectBook(page, bookFolder);
            await openMakeAllBloomPubsDialog(page);
            await setMakeAllBloomPubsOption(page, "bookshelfFile", true);
            await setMakeAllBloomPubsOption(page, "bloomBundle", false);
        },
    );

    const messages = await step("Make the BloomPUBs", () =>
        makeAndWaitForTheEnd(page),
    );

    await step("Check Bloom finished without an error", () => {
        expect(
            messages?.at(-1),
            `The progress box said:\n${messages?.join("\n")}`,
        ).toBe("Done.");
    });

    await step("Check the .bloomshelf file gives the bookshelf a name", () => {
        const folder = Path.join(bloomApp.tempDir!, "BloomPubs");
        const files = fs.readdirSync(folder);
        expect(files).toContain(`${Path.basename(bookFolder)}.bloompub`);
        const shelfFile = `${UNKNOWN_BOOKSHELF}.bloomshelf`;
        expect(files).toContain(shelfFile);
        const shelf = readBookshelfFile(
            fs.readFileSync(Path.join(folder, shelfFile)),
        );
        expect(shelf.id).toBe(UNKNOWN_BOOKSHELF);
        expect(
            shelf.label.flatMap((names) => Object.values(names)),
            "Bloom Reader would show the bookshelf with no name",
        ).not.toContain("");
    });
});
