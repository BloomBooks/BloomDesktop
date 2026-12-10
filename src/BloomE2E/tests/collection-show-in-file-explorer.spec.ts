// The book menu's "Show in File Explorer" on the Collections tab opens the collection's folder in
// File Explorer with the book's folder selected, so that a person does not have to look for it.
//
// It goes through the same ProcessExtra.ShowFileInExplorerInFront as the Sign Language tool's Show
// in Folder (BL-17208): on current Windows 11, Explorer opens a new window on the folder and
// selects nothing unless Bloom selects the item itself.

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    chooseFromSelectedBookMenuByTestId,
    expectBookTileSelected,
    listEditableBooks,
} from "../helpers/collection";
import { closeExplorerShowing } from "../helpers/fileExplorer";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "collection-show-in-file-explorer",
        languages: ["en"],
    },
});

test("the book menu's Show in File Explorer opens the collection's folder with the book's folder selected", async ({
    page,
    step,
}) => {
    let bookFolder = "";
    await step("Make a book and show the Collections tab", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await switchTab(page, "collection");
        const books = await listEditableBooks(page);
        expect(
            books,
            "sanity check: the collection should hold only the book just made",
        ).toHaveLength(1);
        await expectBookTileSelected(page, books[0].id);
        bookFolder = Path.resolve(books[0].folderPath);
    });

    await step(
        "Choose Show in File Explorer from the book's menu",
        async () => {
            await chooseFromSelectedBookMenuByTestId(
                page,
                "CollectionTab.BookMenu.ShowInFileExplorer",
            );
            const explorer = await closeExplorerShowing(
                bookFolder,
                slowed(60000),
            );
            expect(
                explorer.selected.map((path) => path.toLowerCase()),
                `Show in File Explorer opened ${explorer.folder} in File Explorer but did not select the book's folder there`,
            ).toEqual([bookFolder.toLowerCase()]);
        },
    );
});
