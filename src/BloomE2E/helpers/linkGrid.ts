// A book grid: a canvas element that holds a grid of buttons, each of which opens another book of
// the collection. Bloom's Special template offers it as the "Page with Simple Book Grid" page, and
// the Canvas tool offers it in its palette. The buttons are set up in the Book Grid Setup dialog,
// which the grid's "Choose books..." command opens; each button the dialog makes is a
// div.bloom-bookButton whose data-href is "/book/<bookInstanceId>", with a picture of the book's
// cover and its title.
//
// The code is src/BloomBrowserUI/bookEdit/js/linkGrid.ts (the buttons) and
// src/BloomBrowserUI/react_components/BookGridSetup/ (the dialog). How Bloom Player follows a button
// is in helpers/bloomPlayer.ts.

import { expect, type Locator, type Page } from "@playwright/test";
import { getUiString } from "./api";
import { editablePageFrame } from "./bookMaking";
import {
    clickCanvasElementMenuItem,
    selectCanvasElementAt,
} from "./canvasElements";
import { slowed } from "../fixtures/slowMode";
import { realClick } from "./realClick";

/** The grid on the page being edited. */
function linkGrid(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-link-grid");
}

/** One button of a grid, as a page shows it. */
export interface IBookLinkButton {
    /** The bookInstanceId of the book the button opens (data-bloom-book-id). */
    bookId: string;
    /** Where the button sends the reader (data-href), e.g. "/book/<bookId>". */
    href: string;
    /** The title the button shows under its picture. */
    label: string;
}

/**
 * The buttons of the grid on the page being edited, in the order the grid shows them. A grid with
 * no books chosen yet shows placeholder skeletons, which are not buttons, so it gives none.
 */
export async function getLinkGridButtons(
    page: Page,
): Promise<IBookLinkButton[]> {
    return linkGrid(page)
        .locator(".bloom-bookButton")
        .evaluateAll((buttons) =>
            buttons.map((b) => ({
                bookId: b.getAttribute("data-bloom-book-id") ?? "",
                href: b.getAttribute("data-href") ?? "",
                label: b.querySelector("p")?.textContent?.trim() ?? "",
            })),
        );
}

/**
 * The file names of the cover pictures of the grid's buttons on the page being edited, in the
 * order of the buttons; "" for a button whose picture Bloom has not put in place yet, or whose
 * file the browser cannot draw.
 */
async function getLinkGridPictures(page: Page): Promise<string[]> {
    return linkGrid(page)
        .locator(".bloom-bookButton img")
        .evaluateAll(async (images) =>
            Promise.all(
                (images as HTMLImageElement[]).map(async (img) => {
                    if (!img.getAttribute("src")) return "";
                    const drawable = await img.decode().then(
                        () => true,
                        () => false,
                    );
                    return drawable ? img.getAttribute("src")! : "";
                }),
            ),
        );
}

/**
 * Choose the books the grid on the page being edited links to, as a person does: select the grid,
 * pick "Choose books..." from its menu, and in the Book Grid Setup dialog click each book in the
 * collection's list and then Add Book, in the order given, then OK. `bookIds` are bookInstanceIds,
 * which is how the dialog's lists know their books. The grid must have no books yet.
 *
 * Returns once the grid shows a button for each book, in that order, each with its cover picture:
 * Bloom copies each book's cover into this book after OK, and fills in the button's picture when
 * the copy is made.
 */
export async function chooseBooksForLinkGrid(
    page: Page,
    bookIds: string[],
): Promise<void> {
    await selectCanvasElementAt(
        editablePageFrame(page).locator(
            ".bloom-canvas-element:has(.bloom-link-grid)",
        ),
        "the book grid",
    );
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.CanvasTool.LinkGrid.ChooseBooks",
    );
    // The dialog is shown from the workspace root, the shell page, so that it covers the page list.
    const dialog = page.getByRole("dialog").filter({
        has: page.locator('[data-testid^="source-book-"]'),
    });
    await expect(
        dialog,
        "The Book Grid Setup dialog did not open.",
    ).toBeVisible({ timeout: slowed(30000) });
    const addBook = dialog.getByRole("button", {
        name: await getUiString(page, "BookGridSetup.AddBook", "Add Book →"),
    });
    for (const bookId of bookIds) {
        const source = dialog.getByTestId(`source-book-${bookId}`);
        if ((await source.count()) === 0) {
            const offered = await dialog
                .locator('[data-testid^="source-book-"]')
                .evaluateAll((books) =>
                    books.map((b) => b.getAttribute("data-book-id")),
                );
            throw new Error(
                `The Book Grid Setup dialog does not offer the book "${bookId}". It offers: ` +
                    `${offered.join(", ") || "(nothing)"}.`,
            );
        }
        await realClick(source);
        await expect(
            addBook,
            `Selecting the book "${bookId}" did not enable Add Book.`,
        ).toBeEnabled({ timeout: slowed(15000) });
        await realClick(addBook);
        await expect(
            dialog.getByTestId(`target-book-${bookId}`),
            `Add Book did not put the book "${bookId}" in the grid.`,
        ).toBeVisible({ timeout: slowed(15000) });
    }
    await realClick(dialog.getByTestId("dialog-ok"));
    await expect(
        dialog,
        "The Book Grid Setup dialog did not close.",
    ).toBeHidden({ timeout: slowed(30000) });
    await expect
        .poll(
            async () => (await getLinkGridButtons(page)).map((b) => b.bookId),
            {
                timeout: slowed(30000),
                message:
                    "The grid does not show a button for each book chosen.",
            },
        )
        .toEqual(bookIds);
    await expect
        .poll(
            async () =>
                (await getLinkGridPictures(page)).filter((src) => src).length,
            {
                timeout: slowed(60000),
                message:
                    "Bloom did not put a cover picture on every button of the grid.",
            },
        )
        .toBe(bookIds.length);
}
