// Importing .bloomSource files on the Collections tab, the way a person does: the collection menu's
// Import .bloomSource File(s), whose file chooser is answered through Bloom's e2e hook, then the
// one dialog that Bloom shows for the batch. When none of the chosen books is in the collection
// yet, it asks whether to import them for editing or as derivatives; when any is, it says so and
// asks whether to replace the books already there or add the imported ones as new copies
// (src/BloomBrowserUI/collectionsTab/CollectionsTabPane.tsx).
//
// Making the .bloomSource is not driven: the book menu's Save as Single File asks for the file in
// a plain SaveFileDialog that `e2e/nextFileToChoose` does not answer (AUTOMATION-DEBT.md, "Save
// commands ask for the file in a plain SaveFileDialog ..."). makeBloomSourceFile writes the file
// as Bloom's save does instead.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect } from "../fixtures/bloomTest";
import {
    chooseFromCollectionMenu,
    expectBookTileSelected,
    expectCollectionMenuClosed,
    listEditableBooks,
} from "./collection";
import { writeZip } from "./spreadsheetEditing";
import { armFileChooser } from "./talkingBook";

/** The collection menu's Import .bloomSource File(s), by its test id (its localization id). */
const kImportBloomSource = "CollectionTab.ImportBloomSource";

/** The extensions that CollectionModel.SaveAsBloomSourceFile leaves out of a .bloomSource. */
const kExtensionsLeftOut = [
    ".pdf",
    ".bloombookorder",
    ".map",
    ".bloompack",
    ".db",
];

/**
 * Write a .bloomSource of the book in `bookFolder` at `destination`, as the book menu's Save as
 * Single File does (BookCommandsApi.HandleSaveAsDotBloomSource, CollectionModel.SaveAsBloomSourceFile):
 * a zip of the book folder's files, their paths in it relative to the folder, without the kinds
 * of file that Bloom leaves out, plus the collection's .bloomCollection settings file at the top.
 * With `bookInstanceId`, the meta.json in the zip carries that id in place of the book's own, which
 * makes the file a different book from the one it was made from.
 */
export function makeBloomSourceFile(
    bookFolder: string,
    collectionDir: string,
    destination: string,
    bookInstanceId?: string,
): void {
    const entries = fs
        .readdirSync(bookFolder, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .filter(
            (e) =>
                !kExtensionsLeftOut.includes(
                    Path.extname(e.name).toLowerCase(),
                ),
        )
        .map((e) => {
            const full = Path.join(e.parentPath, e.name);
            const name = Path.relative(bookFolder, full)
                .split(Path.sep)
                .join("/");
            let data = fs.readFileSync(full);
            if (name === "meta.json" && bookInstanceId) {
                const meta = JSON.parse(data.toString("utf8"));
                meta.bookInstanceId = bookInstanceId;
                data = Buffer.from(JSON.stringify(meta), "utf8");
            }
            return { name, data };
        });
    expect(
        entries.map((e) => e.name),
        `Sanity check: the book in ${bookFolder} should have its meta.json`,
    ).toContain("meta.json");
    const settingsFiles = fs
        .readdirSync(collectionDir)
        .filter((name) => name.endsWith(".bloomCollection"));
    expect(
        settingsFiles,
        `Sanity check: ${collectionDir} should have one .bloomCollection file`,
    ).toHaveLength(1);
    entries.push({
        name: settingsFiles[0],
        data: fs.readFileSync(Path.join(collectionDir, settingsFiles[0])),
    });
    fs.mkdirSync(Path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, writeZip(entries));
}

/** What the import dialog shows: the choices it offers, and whether it says some books are already here. */
export interface IImportDialog {
    /** The value of each choice, in order: "edit" and "derivative", or "replace" and "addCopy". */
    choices: string[];
    /** The choices that cannot be chosen. */
    disabledChoices: string[];
    /** Whether the dialog says that some of the chosen books are already in the collection. */
    saysSomeAreAlreadyHere: boolean;
    /** Whether the dialog says that every book must be checked out (in place of Replace's own description). */
    saysAllMustBeCheckedOut: boolean;
}

/** The import dialog: the dialog with the import's radio choices. */
export function importDialog(page: Page): Locator {
    return page.getByRole("dialog").filter({
        has: page.locator(
            'input[type="radio"][value="edit"], input[type="radio"][value="replace"]',
        ),
    });
}

/**
 * Choose Import .bloomSource File(s) from the collection menu, answer its file chooser with
 * `bloomSourcePath`, and wait for the dialog that Bloom shows for it. Returns what the dialog
 * shows; the dialog stays open, for chooseImport or cancelImport to answer.
 */
export async function startImport(
    page: Page,
    bloomSourcePath: string,
): Promise<IImportDialog> {
    await armFileChooser(page, Path.resolve(bloomSourcePath));
    await chooseFromCollectionMenu(page, [kImportBloomSource]);
    await expectCollectionMenuClosed(page);
    const dialog = importDialog(page);
    await expect(
        dialog,
        "Bloom should ask what to do with the chosen .bloomSource",
    ).toBeVisible({ timeout: 30000 });
    const radios = dialog.locator('input[type="radio"]');
    const choices: string[] = [];
    const disabledChoices: string[] = [];
    for (const radio of await radios.all()) {
        const value = (await radio.getAttribute("value")) ?? "";
        choices.push(value);
        if (await radio.isDisabled()) disabledChoices.push(value);
    }
    const text = await dialog.innerText();
    return {
        choices,
        disabledChoices,
        saysSomeAreAlreadyHere: text.includes(
            "Some of these books are already in this collection.",
        ),
        saysAllMustBeCheckedOut: text.includes("All books must be checked out"),
    };
}

/**
 * In the open import dialog, choose `choice` ("edit", "derivative", "replace" or "addCopy") and
 * press OK, then wait until Bloom has finished the import, which is when it answers the dialog's
 * request to import.
 */
export async function chooseImport(page: Page, choice: string): Promise<void> {
    const dialog = importDialog(page);
    const imported = page.waitForResponse(
        (response) =>
            response.request().method() === "POST" &&
            new URL(response.url()).pathname.endsWith(
                "/collections/importBloomSource",
            ),
        { timeout: 180000 },
    );
    await dialog.locator(`input[type="radio"][value="${choice}"]`).check();
    await dialog.getByTestId("dialog-ok").click();
    const response = await imported;
    expect(response.ok(), "Bloom should have imported the .bloomSource").toBe(
        true,
    );
    await expect(dialog, "OK should close the import dialog").toHaveCount(0);
    // Bloom shows the import's progress in a dialog of its own, and a closing dialog still covers
    // the Collections tab for a moment, so a click on a book's tile then would be lost.
    await expect(
        page.getByRole("dialog"),
        "the import's progress dialog should close",
    ).toHaveCount(0, { timeout: 60000 });
}

/**
 * Wait until the Collections tab shows the end of an import: Bloom selects the book it imported
 * last, and the tab redraws its list of books from the reloaded collection, with a tile for each.
 * A click on a tile before then can land on a tile that is about to be replaced, and be lost.
 */
export async function expectImportShown(
    page: Page,
    importedId: string,
): Promise<void> {
    await expectBookTileSelected(page, importedId);
    for (const book of await listEditableBooks(page))
        await expect(
            page.locator(`.book-button[data-book-id="${book.id}"]`),
            `the Collections tab should show a tile for the book ${book.title}`,
        ).toBeVisible({ timeout: 30000 });
}

/** Close the open import dialog with Cancel, which imports nothing. */
export async function cancelImport(page: Page): Promise<void> {
    const dialog = importDialog(page);
    await dialog.getByTestId("dialog-cancel").click();
    await expect(dialog, "Cancel should close the import dialog").toHaveCount(
        0,
    );
}
