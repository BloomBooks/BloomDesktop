// Bloom leaves none of its temporary files behind when a person quits it (BL-2210).
//
// The Bloom under test gets a TEMP folder of its own (tempFolderName), so every file it makes with
// Path.GetTempPath lands there and the test can list what is left once Bloom has exited by itself,
// the way it does when a person clicks the close box (bloomApp.restart quits it with WM_CLOSE and
// waits for it to exit).
//
// Two kinds of file are checked:
// - The PDF previews of Publish > PDF & Print, named <book folder>-<n>.pdf (PublishModel.GetPdfPath).
//   The test makes the PDFs of two books, as a person does who prints more than one book.
// - Empty tmp*.tmp files, which Path.GetTempFileName makes (AudioRecording makes two each time a
//   collection opens, as backups for a recording it might replace).

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import { choosePdfMode } from "../helpers/pdfPrint";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "temp-files-removed-on-quit", languages: ["en"] },
    tempFolderName: "temp-files-removed-on-quit-temp",
});

function leftoverTempFiles(dir: string): string[] {
    return fs
        .readdirSync(dir)
        .filter((name) => {
            const full = Path.join(dir, name);
            if (!fs.statSync(full).isFile()) return false;
            if (name.toLowerCase().endsWith(".pdf")) return true;
            return /^tmp.*\.tmp$/i.test(name) && fs.statSync(full).size === 0;
        })
        .sort();
}

test("Quitting Bloom removes its PDF previews and empty temp files", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(6 * 60 * 1000);
    const tempDir = bloomApp.tempDir;
    expect(
        tempDir,
        "test setup: Bloom should have its own TEMP folder",
    ).toBeTruthy();

    await test.step("Make the PDFs of two books", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await choosePdfMode(page, "Simple");
        await switchTab(page, "edit");
        await waitForEditablePage(page);
        await choosePdfMode(page, "Booklet Cover");
        await switchTab(page, "collection");
        await makeBookFromTemplate(page, "Basic Book");
        await choosePdfMode(page, "Simple");
        expect(
            fs
                .readdirSync(tempDir!)
                .some((n) => n.toLowerCase().endsWith(".pdf")),
            "test setup: Bloom should have made its PDF previews in its TEMP folder",
        ).toBe(true);
    });

    let leftover: string[] = [];
    await test.step("Quit Bloom and list what it left in TEMP", async () => {
        await bloomApp.restart(async () => {
            leftover = leftoverTempFiles(tempDir!);
        });
    });
    expect(
        leftover,
        "Bloom left PDF previews or empty tmp files in its TEMP folder after it quit",
    ).toEqual([]);
});
