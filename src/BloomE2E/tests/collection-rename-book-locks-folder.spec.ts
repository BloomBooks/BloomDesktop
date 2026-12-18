// Rename Book, on a book's tile in the Collections tab (from its right-click menu, or F2), gives the
// book's folder and its .htm file the name typed, and leaves the book's title alone. The name is
// then locked: later changes to the title no longer rename the folder. Renaming to nothing unlocks
// it: the folder takes the title's name again, and follows the title from then on
// (Book.SetAndLockBookName, BookInfo.FileNameLocked).
//
// The case also asks that the tile's thumbnail stay where it is while the rename box shows
// (BL-12597), that a book with an HTML5 widget can be renamed (BL-12598: an ActivePresenter widget
// in the preview took the focus from the rename box), and that a BloomPUB's file name defaults to
// the folder's name rather than the title's (FilePathMemory.GetOutputFilePath).
//
// Automates the manual test "Right-Click Rename Locks Folder" (Test Case ID 398).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { apiPost } from "../helpers/api";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import {
    makeBookFromTemplate,
    typeInGroup,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    collectionBookPreviewOf,
    findBookFolderById,
    readBookId,
} from "../helpers/collection";
import { pressKey } from "../helpers/keys";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { getPageIds, selectPage } from "../helpers/pageThumbnails";
import {
    closePublishProgressDialog,
    selectPublishDestination,
} from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "collection-rename-book-locks-folder",
        languages: ["en"],
    },
});

// All short enough that the tile shows them whole, and safe as folder names as they are.
const kFirstTitle = "Sunrise Hills";
const kRightClickName = "Renamed By Hand";
const kF2Name = "Renamed With F2";
const kSecondTitle = "Moon Over Sea";
const kThirdTitle = "River Song";

// "My Counting Game" on Bloom Library (https://bloomlibrary.org/book/zTDrD785o8), a book with an
// ActivePresenter widget, one of the books that BL-12598 could not rename.
const kWidgetBookId = "zTDrD785o8";

/** The rename box that Rename Book (or F2) opens on the selected book's tile. */
function renameBox(page: Page) {
    return page.getByTestId("book-rename-box");
}

/**
 * Where the thumbnail sits on the book's tile on the Collections tab: its box, rounded to whole
 * pixels, measured from the tile's top left corner, so that the rest of the tab moving does not
 * count.
 */
async function readThumbnailPlacementOnTile(
    page: Page,
    bookId: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
    const tile = page.locator(`.book-button[data-book-id="${bookId}"]`);
    return tile.evaluate((tileElement) => {
        const img = tileElement.querySelector(".thumbnail-wrapper img");
        if (!img) throw new Error("The book's tile shows no thumbnail.");
        const tileBox = tileElement.getBoundingClientRect();
        const box = img.getBoundingClientRect();
        return {
            x: Math.round(box.left - tileBox.left),
            y: Math.round(box.top - tileBox.top),
            width: Math.round(box.width),
            height: Math.round(box.height),
        };
    });
}

/** The book's .htm files, by name. */
function htmFilesIn(folder: string): string[] {
    return fs
        .readdirSync(folder)
        .filter((name) => name.toLowerCase().endsWith(".htm"));
}

/** Whether the book's meta.json says its name is locked. */
function isNameLocked(folder: string): boolean {
    return !!JSON.parse(fs.readFileSync(Path.join(folder, "meta.json"), "utf8"))
        .nameLocked;
}

/** The English title in the book's data div, as the book's saved .htm has it. */
async function readSavedTitle(page: Page, folder: string): Promise<string> {
    const [htm] = htmFilesIn(folder);
    const html = fs.readFileSync(Path.join(folder, htm), "utf8");
    return page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, "text/html");
        return (
            doc
                .querySelector(
                    "#bloomDataDiv [data-book='bookTitle'][lang='en']",
                )
                ?.textContent?.trim() ?? ""
        );
    }, html);
}

/**
 * Wait until the book with `bookId` lives in a folder named `name` that holds `<name>.htm` and no
 * other .htm, and return that folder.
 */
async function expectFolderAndFileNamed(
    collectionDir: string,
    bookId: string,
    name: string,
    why: string,
): Promise<string> {
    await expect
        .poll(() => Path.basename(findBookFolderById(collectionDir, bookId)), {
            timeout: slowed(30000),
            message: `${why}: the book's folder should be named "${name}"`,
        })
        .toBe(name);
    const folder = findBookFolderById(collectionDir, bookId);
    expect(
        htmFilesIn(folder),
        `${why}: the book's .htm file should be named "${name}.htm"`,
    ).toEqual([`${name}.htm`]);
    return folder;
}

/** Type `title` as the book's title on its cover in the Edit tab, then go back to Collections. */
async function changeTitle(page: Page, title: string): Promise<void> {
    await switchTab(page, "edit");
    await waitForEditablePage(page);
    // The Edit tab may come back on another page; the title is typed on the cover.
    const [coverId] = await getPageIds(page);
    await selectPage(page, coverId);
    await typeInGroup(page, ".bookTitle", "en", title);
    // Leaving the Edit tab saves the book.
    await switchTab(page, "collection");
}

/**
 * Wait until the rename box shows on the selected book's tile with the focus and the whole name
 * selected, as Rename Book and F2 leave it, so that what is typed next replaces the name.
 */
async function expectRenameBoxReady(page: Page, how: string): Promise<void> {
    await expect(
        renameBox(page),
        `${how} should give the rename box the focus`,
    ).toBeFocused({ timeout: slowed(15000) });
    await expect
        .poll(
            () =>
                renameBox(page).evaluate(
                    (box) =>
                        window.getSelection()?.toString() ===
                            (box as HTMLElement).innerText &&
                        (box as HTMLElement).innerText.length > 0,
                ),
            {
                timeout: slowed(15000),
                message: `${how} should select the book's whole name in the rename box`,
            },
        )
        .toBe(true);
}

/** Type `name` into the rename box, which has the focus, and press Enter. */
async function typeNewName(page: Page, name: string): Promise<void> {
    await page.keyboard.type(name);
    await expect(
        renameBox(page),
        "the rename box should show the name typed",
    ).toHaveText(name, { useInnerText: true, timeout: slowed(15000) });
    await pressKey(page, "Enter");
    await expect(renameBox(page)).toBeHidden({ timeout: slowed(15000) });
}

/** The frame of the HTML5 widget in the Collections tab's preview of the selected book. */
function widgetFrame(page: Page): Frame {
    const frame = page
        .frames()
        .find((f) => f.url().includes("/book-preview/activities/"));
    if (!frame) throw new Error("The preview shows no HTML5 widget.");
    return frame;
}

/** Make a Basic Book titled `title`, show the Collections tab, and return the book's id. */
async function makeTitledBook(
    page: Page,
    collectionDir: string,
    title: string,
): Promise<string> {
    const placeholderFolder = await makeBookFromTemplate(page, "Basic Book");
    const bookId = readBookId(placeholderFolder);
    await typeInGroup(page, ".bookTitle", "en", title);
    await switchTab(page, "collection");
    await expectFolderAndFileNamed(
        collectionDir,
        bookId,
        title,
        "Sanity check: before any rename, the folder follows the title",
    );
    await clickBookTile(page, bookId);
    return bookId;
}

test("Rename Book and F2 rename the folder and lock it against title changes, and renaming to nothing unlocks it [Test Case ID 398]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const collectionDir = bloomApp.collectionDir;
    let bookId = "";

    await step("Make a book with a title", async () => {
        bookId = await makeTitledBook(page, collectionDir, kFirstTitle);
    });

    await step(
        "Right-click the book and choose Rename: the thumbnail stays put (BL-12597)",
        async () => {
            const before = await readThumbnailPlacementOnTile(page, bookId);
            await chooseFromSelectedBookMenuByTestId(
                page,
                "CollectionTab.BookMenu.RenameBook",
            );
            await expectRenameBoxReady(page, "Rename Book");
            expect(
                await readThumbnailPlacementOnTile(page, bookId),
                "the thumbnail should not move on its tile or change size when the rename box opens (BL-12597)",
            ).toEqual(before);
        },
    );

    await step(
        "Type a new name: the folder and the .htm take it, the title does not",
        async () => {
            await typeNewName(page, kRightClickName);
            const folder = await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                kRightClickName,
                "After Rename Book",
            );
            expect(
                await readSavedTitle(page, folder),
                "Rename Book should not change the book's title",
            ).toBe(kFirstTitle);
            // Bloom saves meta.json after it renames the folder.
            await expect
                .poll(() => isNameLocked(folder), {
                    timeout: slowed(15000),
                    message:
                        "Rename Book should lock the book's name (meta.json nameLocked)",
                })
                .toBe(true);
        },
    );

    await step(
        "Press F2 on the selected book and rename it again",
        async () => {
            await clickBookTile(page, bookId);
            await pressKey(page, "F2");
            await expectRenameBoxReady(page, "F2");
            await typeNewName(page, kF2Name);
            const folder = await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                kF2Name,
                "After a rename started with F2",
            );
            expect(
                await readSavedTitle(page, folder),
                "a rename started with F2 should not change the book's title",
            ).toBe(kFirstTitle);
        },
    );

    await step(
        "Change the title: the locked folder keeps the name it was given",
        async () => {
            await changeTitle(page, kSecondTitle);
            // The saved title shows that the book was saved after the title change, so the folder
            // has had its chance to follow it.
            await expect
                .poll(
                    () =>
                        readSavedTitle(
                            page,
                            findBookFolderById(collectionDir, bookId),
                        ),
                    {
                        timeout: slowed(30000),
                        message:
                            "Sanity check: the book should be saved with its new title",
                    },
                )
                .toBe(kSecondTitle);
            await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                kF2Name,
                "After the title changed on a renamed book",
            );
        },
    );

    await step(
        "Rename to nothing: the folder takes the title's name again, unlocked",
        async () => {
            await clickBookTile(page, bookId);
            await chooseFromSelectedBookMenuByTestId(
                page,
                "CollectionTab.BookMenu.RenameBook",
            );
            await expectRenameBoxReady(page, "Rename Book");
            await pressKey(page, "Delete");
            await expect(
                renameBox(page),
                "Delete should leave the rename box empty",
            ).toHaveText("", { useInnerText: true, timeout: slowed(15000) });
            await pressKey(page, "Enter");
            await expect(renameBox(page)).toBeHidden({
                timeout: slowed(15000),
            });
            const folder = await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                kSecondTitle,
                "After renaming to nothing",
            );
            await expect
                .poll(() => isNameLocked(folder), {
                    timeout: slowed(15000),
                    message:
                        "renaming to nothing should unlock the book's name (meta.json nameLocked)",
                })
                .toBe(false);
        },
    );

    await step(
        "Change the title again: the unlocked folder follows it",
        async () => {
            await changeTitle(page, kThirdTitle);
            await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                kThirdTitle,
                "After the title changed on an unlocked book",
            );
        },
    );
});

test("A book with an ActivePresenter widget can be renamed from its menu (BL-12598) [Test Case ID 398]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const downloaded = await step(
        "Put a book with an ActivePresenter widget in the collection",
        async () => {
            let folder = "";
            await bloomApp.restart(async () => {
                folder = await downloadBookFromBloomLibrary(
                    kWidgetBookId,
                    bloomApp.collectionDir,
                );
            });
            return folder;
        },
    );
    if (!downloaded) throw new Error("The widget book was not downloaded.");
    const page = bloomApp.page;
    const collectionDir = bloomApp.collectionDir;
    const bookId = readBookId(downloaded);
    const newName = "Widget Book Renamed";

    await step(
        "Select the book, and wait until its preview runs the widget",
        async () => {
            await clickBookTile(page, bookId);
            // The widget is what took the focus from the rename box, so it must be running.
            // ActivePresenter's player focuses one of its controls once it shows its first
            // slide, in a task that it queues then; once that slide shows and the widget's
            // event loop has turned over, the focus has gone wherever the widget can take it.
            await expect(
                collectionBookPreviewOf(page, bookId)
                    .frameLocator('iframe[src^="activities/"]')
                    .first()
                    .locator(".ap-slide:visible")
                    .first(),
                "Sanity check: the preview should run the ActivePresenter widget and show its first slide",
            ).toBeVisible({ timeout: slowed(60000) });
            // Two turns, so that a task the player queues from its own queued task has run too.
            // (Not requestAnimationFrame: Chrome never runs it in a sandboxed frame scrolled out
            // of view, as the widget's page is in the preview.)
            await widgetFrame(page).evaluate(
                () =>
                    new Promise<void>((resolve) =>
                        setTimeout(() => setTimeout(resolve, 0), 0),
                    ),
            );
            expect(
                await widgetFrame(page).evaluate(() => document.hasFocus()),
                "the widget in the preview should not take the focus from Bloom (BL-12598)",
            ).toBe(false);
        },
    );

    await step(
        "Right-click the book, choose Rename, and type a new name",
        async () => {
            await chooseFromSelectedBookMenuByTestId(
                page,
                "CollectionTab.BookMenu.RenameBook",
            );
            await expectRenameBoxReady(page, "Rename Book");
            await typeNewName(page, newName);
            await expectFolderAndFileNamed(
                collectionDir,
                bookId,
                newName,
                "After Rename Book on the widget book",
            );
        },
    );
});

test("After a rename, a BloomPUB's file name defaults to the folder's name, not the title [Test Case ID 398]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.skip(
        launchWithDontDisturb(),
        "Save As takes the foreground, so this runs only where Bloom may take the foreground: on " +
            "CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );
    test.setTimeout(slowed(400000));
    // selectPublishDestination finds the BloomPUB tab by its English label.
    await setUiStateViaApi(bloomApp, "en", false);
    // Changing the UI language can replace the shell page.
    const page = bloomApp.page;
    const collectionDir = bloomApp.collectionDir;
    let bookId = "";

    await step("Make a book with a title, and rename it", async () => {
        bookId = await makeTitledBook(page, collectionDir, kFirstTitle);
        await chooseFromSelectedBookMenuByTestId(
            page,
            "CollectionTab.BookMenu.RenameBook",
        );
        await expectRenameBoxReady(page, "Rename Book");
        await typeNewName(page, kRightClickName);
        await expectFolderAndFileNamed(
            collectionDir,
            bookId,
            kRightClickName,
            "After Rename Book",
        );
    });

    await step(
        "Open Publish > BloomPUB, choose to save a file, and wait until it allows saving",
        async () => {
            await selectPublishDestination(page, "BloomPUB");
            // The screen's Save... button saves a file only when the method chosen is "file".
            await apiPost(page, "publish/bloompub/method", "file");
            await expect(
                page.getByTestId("PublishTab.Save"),
                "The BloomPUB screen's Save button should be enabled.",
            ).toBeEnabled({ timeout: slowed(180000) });
        },
    );

    await step(
        "Save the BloomPUB: Save As suggests the folder's name",
        async () => {
            const saveFolder = testInfo.outputPath("saved-bloompub");
            fs.mkdirSync(saveFolder, { recursive: true });
            const savedPath = Path.join(saveFolder, "saved.bloompub");
            const foregroundBefore = await getForegroundWindow();
            const answered = page.waitForResponse(
                (response) =>
                    response.request().method() === "POST" &&
                    new URL(response.url()).pathname.endsWith(
                        "/publish/bloompub/file/save",
                    ),
                { timeout: slowed(300000) },
            );
            await page.getByTestId("PublishTab.Save").click();
            const suggested = await answerSaveAsDialog(
                bloomApp.bloomPid,
                savedPath,
                slowed(60000),
                foregroundBefore,
            );
            // Windows leaves ".bloompub" out of the box where Explorer hides known extensions.
            expect(
                [kRightClickName, `${kRightClickName}.bloompub`],
                `Save As should suggest the book's folder name, not its title; it suggested "${suggested}".`,
            ).toContain(suggested);
            expect(
                (await answered).ok(),
                "Bloom should have finished saving the BloomPUB.",
            ).toBe(true);
            await closePublishProgressDialog(page, "BloomPUB");
        },
    );
});
