// Export a book to a spreadsheet and import one into a book, with the commands of the More submenu
// of the selected book's menu on the Collections tab. Both run in Bloom's progress box; the folder
// and file choosers they open are answered through Bloom's e2e hook (e2e/nextFileToChoose), since
// a test cannot reach a native chooser.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { apiPost, getUiString } from "./api";
import { readZip } from "./bulkBloomPub";
import { chooseFromSelectedBookMoreMenuByTestId } from "./collection";
import { realClick } from "./realClick";
import { slowed } from "../fixtures/slowMode";

/** What one run of a spreadsheet command said in the progress box. */
export interface ISpreadsheetProgress {
    /** Every message, in order. */
    messages: string[];
    /** The messages Bloom marked as errors (ProgressKind.Error or Fatal). */
    errors: string[];
    /** The messages Bloom marked as warnings (ProgressKind.Warning). */
    warnings: string[];
}

/** The progress box's log, where each message is a paragraph. */
function progressLog(page: Page): Locator {
    return page.getByTestId("progress-box-log");
}

/** The progress dialog, which holds the log. */
function progressDialog(page: Page): Locator {
    return page.getByRole("dialog").filter({ has: progressLog(page) });
}

/** What the progress box shows now. */
async function readProgress(page: Page): Promise<ISpreadsheetProgress> {
    const log = progressLog(page);
    const trimmed = (texts: string[]) => texts.map((text) => text.trim());
    return {
        messages: trimmed(await log.locator("p").allInnerTexts()),
        errors: trimmed(
            await log
                .locator(
                    'p[data-progress-severity="error"], p[data-progress-severity="fatal"]',
                )
                .allInnerTexts(),
        ),
        warnings: trimmed(
            await log
                .locator('p[data-progress-severity="warning"]')
                .allInnerTexts(),
        ),
    };
}

/**
 * Export the selected book to a spreadsheet in a folder of its own inside `parentFolder`, as a
 * person does with More > Export to Spreadsheet... and the dialog's Choose Folder and Export
 * buttons, and return the spreadsheet's path once Bloom has written it.
 *
 * For a person, Bloom then opens the spreadsheet in whatever program the machine opens .xlsx
 * files with. Under --e2e it does not (SpreadsheetApi.OpenExportedSpreadsheet), so the file is
 * left for the test to read and rewrite.
 *
 * When the export goes well Bloom closes its progress box by itself; when it reports an error or a
 * warning the box stays open, and this fails with what the box says.
 */
export async function exportSelectedBookToSpreadsheet(
    page: Page,
    parentFolder: string,
): Promise<string> {
    await chooseFromSelectedBookMoreMenuByTestId(
        page,
        "CollectionTab.BookMenu.ExportToSpreadsheet",
    );
    const dialog = page.getByRole("dialog").filter({
        hasText: await getUiString(
            page,
            "Spreadsheet.ExportDialog.folderLabel",
            "Target folder for the spreadsheet and images:",
        ),
    });
    await expect(
        dialog,
        "the Export to Spreadsheet dialog should open",
    ).toBeVisible({
        timeout: slowed(15000),
    });

    await apiPost(
        page,
        "e2e/nextFileToChoose",
        Path.resolve(parentFolder),
        "text/plain",
    );
    // "Choose Folder" (Common.ChooseFolder) has no entry in Bloom's localization files, so it reads
    // the same in every UI language. Asking Bloom to translate it would make Bloom report the
    // missing string as a problem.
    await realClick(
        dialog.getByRole("button", { name: "Choose Folder", exact: true }),
    );
    // The dialog shows the chosen folder once Bloom sends it back over the web socket.
    await expect(
        dialog.getByText(Path.resolve(parentFolder), { exact: true }),
        "the dialog should show the folder chosen for the spreadsheet",
    ).toBeVisible({ timeout: slowed(15000) });

    const bookFolders = new Set(fs.readdirSync(parentFolder));
    await realClick(
        dialog.getByRole("button", {
            name: await getUiString(
                page,
                "Spreadsheet.ExportDialog.ExportButton",
                "Export",
            ),
            exact: true,
        }),
    );
    await expect(
        dialog,
        "the Export to Spreadsheet dialog should close",
    ).toBeHidden();

    // Bloom makes one folder for the book, named after the book's file, and writes the
    // spreadsheet there last, after the pictures.
    let spreadsheet: string | undefined;
    let progress: ISpreadsheetProgress = {
        messages: [],
        errors: [],
        warnings: [],
    };
    await expect
        .poll(
            async () => {
                progress = await readProgress(page);
                if (progress.errors.length + progress.warnings.length > 0)
                    return "problems";
                const made = fs
                    .readdirSync(parentFolder)
                    .filter((name) => !bookFolders.has(name));
                spreadsheet = made
                    .map((name) =>
                        Path.join(parentFolder, name, `${name}.xlsx`),
                    )
                    .find((path) => fs.existsSync(path));
                return !!spreadsheet &&
                    (await progressDialog(page).count()) === 0
                    ? "done"
                    : "working";
            },
            {
                timeout: slowed(120000),
                message:
                    "Bloom never finished writing the spreadsheet and closing its progress box",
            },
        )
        .not.toBe("working");
    if (progress.errors.length + progress.warnings.length > 0)
        throw new Error(
            `The export reported problems:\n${progress.messages.join("\n")}`,
        );
    return spreadsheet!;
}

/**
 * Import the spreadsheet at `spreadsheetPath` into the selected book, as a person does with
 * More > Import Content from Spreadsheet..., choosing the file in the chooser. Bloom leaves its
 * progress box open when the import is over, whatever happened; this waits until the box says
 * the import is done, closes it with its Close button, and returns what it said.
 */
export async function importSpreadsheetIntoSelectedBook(
    page: Page,
    spreadsheetPath: string,
): Promise<ISpreadsheetProgress> {
    if (!fs.existsSync(spreadsheetPath))
        throw new Error(`There is no spreadsheet at ${spreadsheetPath}.`);
    await apiPost(
        page,
        "e2e/nextFileToChoose",
        Path.resolve(spreadsheetPath),
        "text/plain",
    );
    await chooseFromSelectedBookMoreMenuByTestId(
        page,
        "CollectionTab.BookMenu.ImportContentFromSpreadsheet",
    );

    // The importer's last message is "Done" (SpreadsheetImporter.ImportAsync), after any
    // warnings; an import that stops early ends with an error instead.
    await expect
        .poll(
            async () => {
                const progress = await readProgress(page);
                return (
                    progress.errors.length > 0 ||
                    progress.messages.at(-1) === "Done"
                );
            },
            {
                timeout: slowed(180000),
                message: "The spreadsheet import never said it was done",
            },
        )
        .toBe(true);
    const progress = await readProgress(page);

    const dialog = progressDialog(page);
    await realClick(
        dialog.getByRole("button", {
            name: await getUiString(page, "Common.Close", "Close"),
            exact: true,
        }),
    );
    await expect(dialog, "the progress box should close").toBeHidden();
    return progress;
}

/** A stretch of a cell's text that its spreadsheet program shows formatted alike. */
export interface ISpreadsheetRun {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    superscript: boolean;
    /** The run's own font color, as "#rrggbb", or "" when it gives none. */
    color: string;
}

/**
 * The cells of the first worksheet of the .xlsx file at `spreadsheetPath`, as text, one array per
 * row of the sheet and one string per column, "" where a cell is empty. An export's first
 * worksheet is the book's content, and its first row holds the column labels that the import
 * reads (InternalSpreadsheet.cs). `page` is used only as an XML parser.
 */
export async function readSpreadsheetRows(
    page: Page,
    spreadsheetPath: string,
): Promise<string[][]> {
    const rows = await readSpreadsheetFormattedRows(page, spreadsheetPath);
    return rows.map((row) =>
        row.map((runs) => runs.map((run) => run.text).join("")),
    );
}

/**
 * The cells of the first worksheet of the .xlsx file at `spreadsheetPath`, laid out as
 * readSpreadsheetRows lays them out, each cell as the runs of rich text that a spreadsheet
 * program shows it in, [] where a cell is empty. Bloom's export gives each run of a text box its
 * own font (SpreadsheetIO.cs); a font that a cell's style gives the whole cell, as the header row
 * has, is not read. `page` is used only as an XML parser.
 */
export async function readSpreadsheetFormattedRows(
    page: Page,
    spreadsheetPath: string,
): Promise<ISpreadsheetRun[][][]> {
    const entries = readZip(fs.readFileSync(spreadsheetPath));
    const read = (name: string) =>
        entries.find((entry) => entry.name === name)?.content.toString("utf8");
    const sheet = read("xl/worksheets/sheet1.xml");
    if (sheet === undefined)
        throw new Error(
            `${spreadsheetPath} has no first worksheet (xl/worksheets/sheet1.xml).`,
        );
    const sharedStrings = read("xl/sharedStrings.xml") ?? "";
    return page.evaluate(
        ({ sheet, sharedStrings }) => {
            type Run = {
                text: string;
                bold: boolean;
                italic: boolean;
                underline: boolean;
                superscript: boolean;
                color: string;
            };
            const parse = (xml: string) =>
                new DOMParser().parseFromString(xml, "application/xml");
            const children = (parent: Element | Document, name: string) =>
                Array.from(parent.getElementsByTagNameNS("*", name));
            const directChildren = (parent: Element, name: string) =>
                Array.from(parent.children).filter(
                    (child) => child.localName === name,
                );
            // <b/> is on, and so is <b val="1"/>; <b val="0"/> is off.
            const isOn = (properties: Element, name: string) => {
                const element = directChildren(properties, name)[0];
                if (!element) return false;
                const value = element.getAttribute("val");
                return (
                    value === null || !["0", "false", "none"].includes(value)
                );
            };
            // <color rgb="FFFF1616"/> is #ff1616, with its alpha first. A color with no rgb (a
            // theme's color) or a fully transparent one gives the run no color of its own.
            const colorOf = (properties: Element) => {
                const rgb =
                    directChildren(properties, "color")[0]?.getAttribute(
                        "rgb",
                    ) ?? "";
                if (!/^[0-9A-Fa-f]{8}$/.test(rgb) || rgb.startsWith("00"))
                    return "";
                return "#" + rgb.slice(2).toLowerCase();
            };
            const plain = (text: string): Run => ({
                text,
                bold: false,
                italic: false,
                underline: false,
                superscript: false,
                color: "",
            });
            // A string's runs are its <r> elements, each with its font in <rPr>; a string with no
            // runs has all its text in one <t>. A phonetic reading (rPh) is not shown text.
            const runsOf = (container: Element): Run[] => {
                const richRuns = directChildren(container, "r");
                if (richRuns.length === 0)
                    return directChildren(container, "t").map((t) =>
                        plain(t.textContent ?? ""),
                    );
                return richRuns.map((r) => {
                    const text = directChildren(r, "t")
                        .map((t) => t.textContent ?? "")
                        .join("");
                    const properties = directChildren(r, "rPr")[0];
                    if (!properties) return plain(text);
                    return {
                        text,
                        bold: isOn(properties, "b"),
                        italic: isOn(properties, "i"),
                        underline: isOn(properties, "u"),
                        superscript:
                            directChildren(
                                properties,
                                "vertAlign",
                            )[0]?.getAttribute("val") === "superscript",
                        color: colorOf(properties),
                    };
                });
            };
            const shared = sharedStrings
                ? children(parse(sharedStrings), "si").map(runsOf)
                : [];
            // "AB12" is the 28th column (index 27).
            const columnIndex = (reference: string) =>
                (reference.match(/^[A-Z]+/)?.[0] ?? "")
                    .split("")
                    .reduce(
                        (index, letter) =>
                            index * 26 + letter.charCodeAt(0) - 64,
                        0,
                    ) - 1;
            const rows: Run[][][] = [];
            for (const row of children(parse(sheet), "row")) {
                const rowIndex = Number(row.getAttribute("r")) - 1;
                const cells: Run[][] = [];
                for (const cell of children(row, "c")) {
                    const value =
                        children(cell, "v")[0]?.textContent ?? undefined;
                    let runs: Run[];
                    switch (cell.getAttribute("t")) {
                        case "s":
                            runs = shared[Number(value)] ?? [];
                            break;
                        case "inlineStr": {
                            const inline = children(cell, "is")[0];
                            runs = inline ? runsOf(inline) : [];
                            break;
                        }
                        default:
                            runs = value === undefined ? [] : [plain(value)];
                    }
                    cells[columnIndex(cell.getAttribute("r") ?? "")] = runs;
                }
                rows[rowIndex] = Array.from(cells, (runs) => runs ?? []);
            }
            return Array.from(rows, (row) => row ?? []);
        },
        { sheet, sharedStrings },
    );
}
