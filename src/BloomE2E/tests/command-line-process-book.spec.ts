// Finish a book with "Bloom.exe processBook", as a person's own AI does after it has changed the
// book's files (BL-17639).
//
// The C# unit tests (ProcessBookCommandTests) cover which books the command takes and which it refuses.
// This checks what they cannot: that the real command lays out a book with no window, and prints what
// another program can read.

import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { deleteFolderOnceLetGo } from "../fixtures/deleteTempFolder";
import { writeNewCollection } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { runBloomCommand } from "../helpers/commandLine";
import { fingerprintFolder } from "../helpers/files";

// With letters that Windows' old code pages lack, which must get through the command's output.
const BOOK_TITLE = "Moon Луна เดือน";

let workFolder: string;

test.beforeEach(() => {
    workFolder = fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-cli-"));
});

test.afterEach(async () => {
    await deleteFolderOnceLetGo(workFolder, slowed(30000));
});

/**
 * Make a collection holding a book of one page, as an AI would write it: straight to disk, with no
 * front or back matter. Returns the two folders.
 */
function makeCollectionWithBook(): { collection: string; book: string } {
    const collection = writeNewCollection(workFolder, {
        name: "command-line",
        languages: ["en"],
    });
    const book = Path.join(collection, BOOK_TITLE);
    fs.mkdirSync(book);
    fs.writeFileSync(
        Path.join(book, `${BOOK_TITLE}.htm`),
        `<!DOCTYPE html><html><head><meta charset="UTF-8"/><meta name="Generator" content="Bloom"/><meta name="BloomFormatVersion" content="2.1"/><title>${BOOK_TITLE}</title></head><body>
<div id="bloomDataDiv"><div data-book="contentLanguage1" lang="*">en</div><div data-book="bookTitle" lang="en"><p>${BOOK_TITLE}</p></div></div>
<div class="bloom-page numberedPage customPage A5Portrait" id="${randomUUID()}"><div class="marginBox"></div></div>
</body></html>`,
        "utf8",
    );
    fs.writeFileSync(
        Path.join(book, "meta.json"),
        JSON.stringify({ bookInstanceId: randomUUID(), title: BOOK_TITLE }),
    );
    return { collection, book };
}

test("processBook finishes a book, but not while its collection is open", async () => {
    test.setTimeout(slowed(240000));
    const { collection, book } = makeCollectionWithBook();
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
    // Bloom prints the title right whether or not the program that starts it has a console. The Bloom
    // that a person uses has none.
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
