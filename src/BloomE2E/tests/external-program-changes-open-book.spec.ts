// Another program, such as a person's own AI, changes the book that is open in the Edit tab
// (BL-17639). It locks the book, so that Bloom saves what the person typed and then leaves the files
// alone, changes the files, and has Bloom read them again. Or the person takes the book back first.
// The tests are that program: they write in the book's folder and call external/lock-book and
// external/update-book.

import fs from "node:fs";
import Path from "node:path";
import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson } from "../helpers/api";
import { readAppearanceJson } from "../helpers/appearanceMigration";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    editablePageFrame,
    getContentPages,
    getShownPageId,
    goToPage,
    groupTextBox,
    makeBasicBookWithText,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { readBookId, selectBook } from "../helpers/collection";
import {
    lockBook,
    runExternalJob,
    sayBookIsChanged,
} from "../helpers/externalProgram";
import { readMetaJsonText } from "../helpers/files";
import { copyFolder, removeFolder } from "../helpers/folders";
import { typeWithKeys } from "../helpers/keys";
import {
    publishDestinationTab,
    selectPublishDestination,
} from "../helpers/publish";
import { getTabs, switchTab, waitForActiveTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "external-program-changes-open-book",
        languages: ["en"],
    },
});

const kTextGroup = ".bloom-translationGroup";

const lockBar = (page: Page): Locator => page.getByTestId("book-lock-bar");

const textBox = (page: Page): Locator => groupTextBox(page, kTextGroup, "en");

const readHtml = (bookFolder: string): string =>
    fs.readFileSync(bookHtmlPath(bookFolder), "utf8");

/** Make a book with this title and leave its page of text open in the Edit tab. Returns its folder. */
async function makeBookAndOpenItsText(
    page: Page,
    title: string,
): Promise<string> {
    const folder = await makeBasicBookWithText(page, title);
    await goToPage(page, (await getContentPages(page))[0].id);
    return folder;
}

const kCoverColor = "#12ab34";

/** Change the text and two settings of the book on the disk, as another program does. */
function changeFiles(bookFolder: string, from: string, to: string): void {
    const html = readHtml(bookFolder);
    expect(html, "what the person typed was not saved").toContain(from);
    fs.writeFileSync(bookHtmlPath(bookFolder), html.replaceAll(from, to));
    const metaPath = Path.join(bookFolder, "meta.json");
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    meta.summary = to;
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    const appearancePath = Path.join(bookFolder, "appearance.json");
    const appearance = readAppearanceJson(appearancePath);
    appearance["cover-background-color"] = kCoverColor;
    fs.writeFileSync(appearancePath, JSON.stringify(appearance));
}

/** Have Bloom finish a book, by its id, as another program does, and return the folder that it has then. */
async function finishBook(page: Page, bookId: string): Promise<string> {
    const status = await runExternalJob<{
        error?: string;
        bookFolderPath?: string;
    }>(page, "external/process-book", { id: bookId }, slowed(60000));
    expect(status.error ?? "").toBe("");
    return status.bookFolderPath!;
}

const readSummary = async (bookFolder: string): Promise<string> =>
    JSON.parse(await readMetaJsonText(bookFolder)).summary;

test("a program locks the open book, changes it and gives it back", async ({
    page,
}) => {
    const folder = await makeBookAndOpenItsText(page, "Given Back");
    const bookId = readBookId(folder);
    await typeInGroup(page, kTextGroup, "en", "Typed by the person");
    const pageId = await getShownPageId(page);
    expect(readHtml(folder), "test setup").not.toContain("Typed by the person");

    // A copy has the id of the book, so to lock it would keep Bloom from saving the open one.
    const copy = `${folder} copy`;
    copyFolder(folder, copy);
    await expect(lockBook(page, copy)).rejects.toThrow("is a copy of");
    removeFolder(copy);

    // Without a lock, what the person typed would be lost.
    await expect(sayBookIsChanged(page, bookId)).rejects.toThrow(
        "it is not locked",
    );

    const lockedFolder = await lockBook(page, folder);

    expect(readHtml(lockedFolder)).toContain("Typed by the person");
    await expect(lockBar(page)).toBeVisible();
    expect((await getTabs(page)).tabStates.publish).toBe("disabled");
    // The caret was in the text. What the person types now must not get there, since it would be lost.
    await typeWithKeys(page, "lost");
    await expect(textBox(page)).toHaveText("Typed by the person");
    const instance = await apiGetJson<{
        path: string;
        openPageId: string;
        selectedBookIsOpenInEditTab: boolean;
    }>(page, "common/instanceInfo");
    expect(instance.path).toBe("edit");
    expect(instance.openPageId).toBe(pageId);
    expect(instance.selectedBookIsOpenInEditTab).toBe(true);

    changeFiles(lockedFolder, "Typed by the person", "Changed by the program");
    await sayBookIsChanged(page, bookId);

    await waitForActiveTab(page, "edit");
    await waitForEditTabSettled(page);
    expect(await getShownPageId(page)).toBe(pageId);
    await expect(textBox(page)).toHaveText("Changed by the program");
    await expect(lockBar(page)).toBeHidden();
    expect((await getTabs(page)).tabStates.publish).toBe("enabled");

    // Leaving the page without a change keeps what the program did, with the new color in the file too.
    await switchTab(page, "collection");
    expect(readHtml(lockedFolder)).toContain("Changed by the program");
    expect(readHtml(lockedFolder)).toContain(kCoverColor);

    // The person can go on, and the next save keeps what the program did.
    await switchTab(page, "edit");
    await waitForEditTabSettled(page);
    await typeInGroup(page, kTextGroup, "en", "Changed by the program, and me");
    await switchTab(page, "collection");
    expect(readHtml(lockedFolder)).toContain("Changed by the program, and me");
    expect(await readSummary(lockedFolder)).toBe("Changed by the program");
});

test("the person takes a locked book back, and the program cannot replace what they type then", async ({
    page,
}) => {
    let folder = await makeBookAndOpenItsText(page, "Taken Back");
    const bookId = readBookId(folder);
    await typeInGroup(page, kTextGroup, "en", "Before the lock");
    folder = await lockBook(page, folder);
    changeFiles(folder, "Before the lock", "Half of a change");

    await lockBar(page).getByRole("button").click();

    await expect(lockBar(page)).toBeHidden();
    // Bloom goes to the Collection tab and back to read the book, so there is no page for a moment.
    await expect
        .poll(() =>
            page
                .frame({ name: "page" })
                ?.locator(".bloom-page")
                .innerText()
                .catch(() => undefined),
        )
        .toContain("Half of a change");
    await waitForEditTabSettled(page);
    await typeInGroup(page, kTextGroup, "en", "Typed after taking it back");
    changeFiles(folder, "Half of a change", "The whole change");
    await expect(sayBookIsChanged(page, bookId)).rejects.toThrow(
        "took this book back",
    );

    await expect(textBox(page)).toHaveText("Typed after taking it back");
    await switchTab(page, "collection");
    expect(readHtml(folder)).toContain("Typed after taking it back");
});

test("while a program changes a book, the person can go on with another one", async ({
    page,
}) => {
    let locked = await makeBookAndOpenItsText(page, "Locked Meanwhile");
    const lockedId = readBookId(locked);
    await typeInGroup(page, kTextGroup, "en", "Before the program");
    locked = await lockBook(page, locked);
    changeFiles(locked, "Before the program", "After the program");

    changeFiles(locked, "Locked Meanwhile", "Renamed Meanwhile");

    // Leaving the Edit tab, and selecting another book, would each save the open book.
    await switchTab(page, "collection");
    const other = await makeBookFromTemplate(page, "Basic Book");
    await expect(lockBar(page)).toBeHidden();
    await typeInGroup(page, ".bookTitle", "en", "The Other Book");
    const otherPageId = await getShownPageId(page);

    // Bloom may finish the locked book for the program, and gives its folder the name of its new title.
    locked = await finishBook(page, lockedId);
    expect(Path.basename(locked)).toBe("Renamed Meanwhile");
    expect(readHtml(locked)).toContain("After the program");
    expect(readHtml(locked)).not.toContain("Before the program");

    await sayBookIsChanged(page, lockedId);

    // The person stays where they were, with what they typed.
    await waitForEditTabSettled(page);
    expect(await getShownPageId(page)).toBe(otherPageId);
    await expect(groupTextBox(page, ".bookTitle", "en")).toHaveText(
        "The Other Book",
    );
    expect(readBookId(other)).not.toBe(lockedId);
    await switchTab(page, "collection");
    await selectBook(page, locked);
    await switchTab(page, "edit");
    await switchTab(page, "collection");
    expect(readHtml(locked)).toContain("After the program");
    expect(await readSummary(locked)).toBe("Renamed Meanwhile");
});

test("a program changes a book in the Publish tab, which then no longer offers what it made before", async ({
    page,
}) => {
    const folder = await makeBasicBookWithText(page, "Published Before");
    const bookId = readBookId(folder);
    await selectPublishDestination(page, "PDF & Print");
    const pdfTool = publishDestinationTab(page, "PDF & Print");
    await expect(pdfTool).toHaveAttribute("aria-selected", "true");
    const pathInBloom = async () =>
        (await apiGetJson<{ path: string }>(page, "common/instanceInfo")).path;
    expect(await pathInBloom()).toBe("publish/pdf");

    const locked = await lockBook(page, folder);
    await expect(lockBar(page)).toBeVisible();
    changeFiles(locked, "Published Before.", "Corrected.");
    await sayBookIsChanged(page, bookId);

    await waitForActiveTab(page, "publish");
    await expect(lockBar(page)).toBeHidden();
    await expect(pdfTool).toHaveAttribute("aria-selected", "false");
    expect(await pathInBloom()).toBe("publish");
});

test("a book keeps its own style sheet when a program has changed only its text", async ({
    page,
}) => {
    let folder = await makeBookAndOpenItsText(page, "Styled Book");
    const bookId = readBookId(folder);
    folder = await lockBook(page, folder);
    const linkToStyles = () =>
        editablePageFrame(page).locator('link[href*="customBookStyles2.css"]');
    fs.writeFileSync(
        Path.join(folder, "customBookStyles2.css"),
        ".numberedPage { --own-style: 1; }",
    );
    await sayBookIsChanged(page, bookId);
    await waitForEditTabSettled(page);
    await expect(linkToStyles()).toHaveCount(1);

    await lockBook(page, folder);
    const html = readHtml(folder);
    fs.writeFileSync(
        bookHtmlPath(folder),
        html.replaceAll("Styled Book.", "Only the text."),
    );
    await sayBookIsChanged(page, bookId);

    await waitForEditTabSettled(page);
    await expect(textBox(page)).toHaveText("Only the text.");
    await expect(linkToStyles()).toHaveCount(1);
});
