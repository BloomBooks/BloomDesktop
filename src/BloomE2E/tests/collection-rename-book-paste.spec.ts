// Pasting into the box that Rename Book opens on a book's tile in the Collections tab. In 6.2 a
// Ctrl+V there pasted nothing (BL-15034): a page-wide Ctrl+V handler took the keys for Bloom's own
// paste command, which cannot paste into such a box.
//
// The rename box is a plain contentEditable that only the browser pastes into, so the test presses
// a real Ctrl+V with the text on the Windows clipboard, as copying it in another program puts it.
//
// Automates the manual test "BL-15034 - Paste into book rename" (Test Case ID 692).

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { copyTextInAnotherProgram } from "../helpers/clipboard";
import {
    chooseFromSelectedBookMenuByTestId,
    expectBookTileSelected,
    getSelectedBookId,
    listEditableBooks,
} from "../helpers/collection";
import { pressKey } from "../helpers/keys";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const PASTED_NAME = "Pasted Name 692";

test.use({
    collectionSpec: { name: "collection-rename-book-paste", languages: ["en"] },
});

test("Ctrl+V pastes text copied in another program into the Rename Book box [Test Case ID 692]", async ({
    page,
    step,
}) => {
    let bookId = "";
    await step("Make a book and show the Collections tab", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await switchTab(page, "collection");
        bookId = (await getSelectedBookId(page))!;
        expect(bookId, "Sanity check: Bloom selects the new book").toBeTruthy();
        await expectBookTileSelected(page, bookId);
    });

    await step("Copy some text from another program", () =>
        copyTextInAnotherProgram(PASTED_NAME),
    );

    const renameBox = page.getByTestId("book-rename-box");
    await step("Right-click the book and choose Rename", async () => {
        await chooseFromSelectedBookMenuByTestId(
            page,
            "CollectionTab.BookMenu.RenameBook",
        );
        await expect(
            renameBox,
            "Rename should give the rename box the focus, so that Ctrl+V goes there",
        ).toBeFocused({ timeout: slowed(15000) });
        // Rename selects the whole name, so the paste replaces it.
        await expect
            .poll(
                () =>
                    renameBox.evaluate(
                        (box) =>
                            window.getSelection()?.toString() ===
                                (box as HTMLElement).innerText &&
                            (box as HTMLElement).innerText.length > 0,
                    ),
                {
                    timeout: slowed(15000),
                    message:
                        "Sanity check: Rename should select the book's whole name",
                },
            )
            .toBe(true);
        await expect(
            renameBox,
            "Sanity check: the box does not show the copied text before the paste",
        ).not.toHaveText(PASTED_NAME, { useInnerText: true });
    });

    await step("Press Ctrl+V: the text pastes (BL-15034)", async () => {
        await pressKey(page, "Control+v");
        await expect(
            renameBox,
            "Ctrl+V in the rename box should paste the copied text in place of the selected name",
        ).toHaveText(PASTED_NAME, {
            useInnerText: true,
            timeout: slowed(15000),
        });
    });

    await step("Press Enter: the book takes the pasted name", async () => {
        await pressKey(page, "Enter");
        await expect(renameBox).toBeHidden({ timeout: slowed(15000) });
        await expect
            .poll(
                async () => {
                    const book = (await listEditableBooks(page)).find(
                        (b) => b.id === bookId,
                    );
                    return book && Path.basename(book.folderPath);
                },
                {
                    timeout: slowed(30000),
                    message:
                        "the book's folder should be renamed to the pasted text",
                },
            )
            .toBe(PASTED_NAME);
    });
});
