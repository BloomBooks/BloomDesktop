// Change a picture of a book with "Bloom.exe aiImages", as a person's own AI does (BL-17639).
//
// The C# unit tests (AiImageRunsTests) cover which pictures a request means, and what "apply" refuses.
// This checks what they cannot: that the real command has the AI Image Editor make a picture with no
// window, and puts it into the book. The picture comes from the editor's free test model, and Bloom
// then keeps the person's OpenRouter key to itself, so nothing can be spent.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { deleteFolderOnceLetGo } from "../fixtures/deleteTempFolder";
import { slowed } from "../fixtures/slowMode";
import { kProSubscriptionCode } from "../helpers/collectionSettings";
import {
    makeCollectionWithBook,
    runBloomCommand,
} from "../helpers/commandLine";
import { fingerprintFolder } from "../helpers/files";
import { fixtureImagePath } from "../helpers/images";

// With letters that Windows' old code pages lack, which must get through the request, the editor
// and the reply.
const BOOK_TITLE = "Moon Луна เดือน";
const PICTURE = "птица นก.png";

let workFolder: string;

test.beforeEach(() => {
    workFolder = fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-cli-"));
});

test.afterEach(async () => {
    await deleteFolderOnceLetGo(workFolder, slowed(30000));
});

/** Give the command a request, and return its exit code and its reply. */
async function askAiImages(request: Record<string, unknown>) {
    const requestFile = Path.join(workFolder, "request.json");
    fs.writeFileSync(requestFile, JSON.stringify(request), "utf8");
    const result = await runBloomCommand(
        workFolder,
        ["aiImages", requestFile],
        { environment: { BLOOM_AI_IMAGES_FREE_TEST_MODEL: "yes" } },
    );
    expect(
        result.standardOutput,
        `aiImages printed no reply:\n${result.output}`,
    ).toContain("{");
    return {
        exitCode: result.exitCode,
        reply: JSON.parse(result.standardOutput),
    };
}

test("aiImages refuses a collection without a subscription", async () => {
    test.setTimeout(slowed(120000));
    const { book } = makeCollectionWithBook(workFolder, BOOK_TITLE);
    const { exitCode, reply } = await askAiImages({
        action: "tools",
        bookFolder: book,
    });
    expect(exitCode).toBe(2);
    expect(reply.error).toContain("needs a Bloom subscription");
});

test("aiImages makes a picture without changing the book, and puts it there when asked", async () => {
    test.setTimeout(slowed(480000));
    const { collection, book } = makeCollectionWithBook(
        workFolder,
        BOOK_TITLE,
        `<div class="bloom-canvas"><div class="bloom-canvas-element bloom-backgroundImage"><div class="bloom-imageContainer"><img src="${encodeURIComponent(PICTURE)}"/></div></div></div>`,
        kProSubscriptionCode,
    );
    fs.copyFileSync(fixtureImagePath("bird.png"), Path.join(book, PICTURE));
    const readHtml = () =>
        fs.readFileSync(Path.join(book, `${BOOK_TITLE}.htm`), "utf8");
    const make = {
        action: "run",
        bookFolder: book,
        tool: "change_style",
        params: { styleId: "print-black-and-white" },
        pictures: [PICTURE],
    };

    // Until Bloom has laid out the pages, a result could name a place that the book does not have.
    const tooEarly = await askAiImages(make);
    expect(tooEarly.exitCode).toBe(1);
    expect(tooEarly.reply.reason).toBe("needs-finish");
    const finished = await runBloomCommand(workFolder, ["processBook", book]);
    expect(finished.exitCode, finished.output).toBe(0);

    // The person can have the collection open while pictures are made. Every running Bloom holds
    // this file open for as long as it has the collection open.
    const settings = fs.openSync(
        Path.join(collection, "command-line.bloomCollection"),
        "r",
    );
    const before = fingerprintFolder(book);
    const run = await askAiImages(make);
    expect(run.exitCode, JSON.stringify(run.reply)).toBe(0);
    // The front matter comes first, so the page is now number 2.
    expect(run.reply.pictures).toMatchObject([
        { file: PICTURE, where: ["Page 2"] },
    ]);
    const [[resultId, resultFile]] = Object.entries<string>(
        run.reply.resultFiles,
    );
    expect(fs.existsSync(resultFile), resultFile).toBe(true);
    const after = fingerprintFolder(book);
    for (const name of Object.keys(after))
        if (name.startsWith(".ai-image-editor/")) delete after[name];
    expect(after).toEqual(before);

    const apply = { action: "apply", bookFolder: book, results: [resultId] };
    const refused = await askAiImages(apply);
    fs.closeSync(settings);
    // The program can go on by itself, by asking the running Bloom, so this is not the 2 that says that
    // the person must do something.
    expect(refused.exitCode).toBe(1);
    expect(refused.reply.error).toContain("external/ai-images");

    const applied = await askAiImages(apply);
    expect(applied.exitCode, JSON.stringify(applied.reply)).toBe(0);
    expect(applied.reply.applied).toMatchObject([
        { result: resultId, where: "Page 2", oldFile: PICTURE },
    ]);
    const newFile: string = applied.reply.applied[0].newFile;
    expect(readHtml()).toContain(`src="${newFile}"`);
    expect(readHtml()).not.toContain(`src="${encodeURIComponent(PICTURE)}"`);
    expect(fs.existsSync(Path.join(book, newFile))).toBe(true);
});
