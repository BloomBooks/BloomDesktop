// Finish a book with "Bloom.exe processBook", as a person's own AI does after it has changed the
// book's files (BL-17639).
//
// The C# unit tests (ProcessBookCommandTests) cover which books the command takes and which it refuses.
// This checks what they cannot: that the real command lays out a book with no window, and prints what
// another program can read.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { deleteFolderOnceLetGo } from "../fixtures/deleteTempFolder";
import { slowed } from "../fixtures/slowMode";
import {
    makeCollectionWithBook,
    runBloomCommand,
} from "../helpers/commandLine";
import { fingerprintFolder } from "../helpers/files";

// With letters that Windows' old code pages lack, which must get through the command's output.
const BOOK_TITLE = "Moon Луна เดือน";

let workFolder: string;

test.beforeEach(() => {
    // os.tmpdir() can give an 8.3 short path (C:\Users\RUNNER~1\... on GitHub's runners), while Bloom
    // reports every folder in its long form, so the test works in the long form too.
    workFolder = fs.realpathSync.native(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-cli-")),
    );
});

test.afterEach(async () => {
    await deleteFolderOnceLetGo(workFolder, slowed(30000));
});

test("processBook finishes a book, but not while its collection is open", async () => {
    test.setTimeout(slowed(240000));
    const { collection, book } = makeCollectionWithBook(workFolder, BOOK_TITLE);
    const htm = Path.join(book, `${BOOK_TITLE}.htm`);
    const processCollection = (withoutConsole: boolean) =>
        runBloomCommand(workFolder, ["processBook", collection], {
            withoutConsole,
        });

    // Every running Bloom holds this file open for as long as it has the collection open.
    const settings = fs.openSync(
        Path.join(collection, "command-line.bloomCollection"),
        "r",
    );
    const before = fingerprintFolder(book);
    // Bloom prints the title right whether or not the program that starts it has a console.
    const refused = await processCollection(true);
    fs.closeSync(settings);
    expect(refused.exitCode, refused.output).toBe(1);
    const [refusal] = JSON.parse(refused.standardOutput).books;
    expect(refusal.error).toContain("Bloom has this collection open");
    expect(refusal.bookFolder).toBe(book);
    expect(fingerprintFolder(book)).toEqual(before);

    const result = await processCollection(false);
    expect(result.exitCode, result.output).toBe(0);
    const [report] = JSON.parse(result.standardOutput).books;
    expect(report).toMatchObject({ ok: true, htmPath: htm });

    const html = fs.readFileSync(htm, "utf8");
    // Bloom added the front matter, and recorded that it has laid out the pages.
    expect(html).toContain('data-xmatter-page="frontCover"');
    expect(html).toContain('name="pageLayoutUpdateLevel"');
});
