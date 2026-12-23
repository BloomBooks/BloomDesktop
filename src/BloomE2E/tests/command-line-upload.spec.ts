// Upload a single book to dev.bloomlibrary.org from the command line, "Bloom.exe upload <book
// folder>", after signing in with "Bloom.exe login" (BL-17622).
//
// The C# unit tests (CommandLineBookUploaderTests, LoginCommandTests) cover each reason for refusing
// a book. This checks what they cannot: that the real command reads its options, tells a book from a
// collection, finds the login that the login command saved, and ends with the right exit code, and
// that the book really gets to the site.
//
// Only the last test needs an account: a dry run just asks the site whether it has the book, which
// the site answers without looking at the login. The last one uploads for real as the tester account,
// so it skips on a machine without that account's password (see helpers/bloomLibraryAccount.ts).

import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { deleteFolderOnceLetGo } from "../fixtures/deleteTempFolder";
import { writeNewCollection } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    getDevBloomLibraryLogin,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    kEnterpriseSubscriptionCode,
    kLocalCommunitySubscriptionCode,
    kTestBookshelves,
} from "../helpers/collectionSettings";
import { readBulkUploadResults } from "../helpers/bulkUpload";
import { runBloomCommand, runLoginCommand } from "../helpers/commandLine";
import { fingerprintFolder } from "../helpers/files";

// No other test's books have this prefix; the account is shared with the other real-upload tests.
const BOOK_TITLE = "Command Line Upload Test Book";

// A login that the site does not know, for whatever does not need a real one.
const FAKE_LOGIN: IBloomLibraryLogin = {
    email: "nobody@example.com",
    userId: "nobody",
    sessionToken: "not-a-real-token",
};

let workFolder: string;
// The login the real upload used, kept so afterAll can delete what was uploaded.
let realLogin: IBloomLibraryLogin | undefined;

test.beforeEach(() => {
    workFolder = fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-cli-"));
});

test.afterEach(async () => {
    await deleteFolderOnceLetGo(workFolder, slowed(30000));
});

test.afterAll(async () => {
    if (realLogin) await deleteBooksUploadedBy(realLogin, BOOK_TITLE);
});

/**
 * Make a collection holding one book that is ready to upload, and return the two folders. Written
 * straight to disk, since no Bloom is open to make them in. The collection has a subscription below
 * Enterprise and no bookshelf, so it could not be uploaded as a whole.
 */
function makeCollectionWithBook(): { collection: string; book: string } {
    const collection = writeNewCollection(workFolder, {
        name: "command-line",
        languages: ["en"],
        subscriptionCode: kLocalCommunitySubscriptionCode,
    });
    const book = Path.join(collection, BOOK_TITLE);
    const copyright = "Copyright © 2026, Bloom Automated Test";
    fs.mkdirSync(book);
    fs.writeFileSync(
        Path.join(book, `${BOOK_TITLE}.htm`),
        `<!DOCTYPE html><html><head><meta charset="UTF-8"/><meta name="Generator" content="Bloom"/><meta name="BloomFormatVersion" content="2.1"/><title>${BOOK_TITLE}</title></head><body>
<div id="bloomDataDiv"><div data-book="contentLanguage1" lang="*">en</div><div data-book="bookTitle" lang="en"><p>${BOOK_TITLE}</p></div><div data-book="copyright" lang="*">${copyright}</div><div data-book="licenseUrl" lang="*">http://creativecommons.org/licenses/by/4.0/</div></div>
<div class="bloom-page numberedPage customPage A5Portrait bloom-monolingual" id="${randomUUID()}" data-page-number="1" lang=""><div class="marginBox"><div class="split-pane-component-inner"><div class="bloom-translationGroup bloom-trailingElement"><div class="bloom-editable normal-style" lang="en" contenteditable="true"><p>Hello.</p></div></div></div></div></div>
</body></html>`,
        "utf8",
    );
    fs.writeFileSync(
        Path.join(book, "meta.json"),
        JSON.stringify({
            bookInstanceId: randomUUID(),
            title: BOOK_TITLE,
            copyright,
            suitableForVernacularLibrary: true,
            allowUploadingToBloomLibrary: true,
            bookletMakingIsAppropriate: true,
        }),
        "utf8",
    );
    return { collection, book };
}

test("the login command saves a login that the upload command uses, and a dry run uploads nothing", async () => {
    test.setTimeout(slowed(240000));
    const { collection, book } = makeCollectionWithBook();
    const upload = (path: string, ...options: string[]) =>
        runBloomCommand(workFolder, [
            "upload",
            path,
            "-u",
            FAKE_LOGIN.email,
            "-d",
            "dev",
            "--dry-run",
            ...options,
        ]);

    const beforeLogin = await upload(book, "--accept-agreements");
    expect(beforeLogin.output).toContain("Bloom.exe login -d dev");
    expect(beforeLogin.exitCode).toBe(1);

    const signIn = await runLoginCommand(workFolder, FAKE_LOGIN);
    expect(signIn.output).toContain(
        `Signed in to dev.bloomlibrary.org as ${FAKE_LOGIN.email}`,
    );
    expect(signIn.exitCode).toBe(0);

    const withoutAgreements = await upload(book);
    expect(withoutAgreements.output).toContain("--accept-agreements");
    expect(withoutAgreements.exitCode).toBe(1);

    // Something that opening the book would clean up, to show that a dry run changes nothing.
    fs.writeFileSync(Path.join(book, "unused.png"), "not a real picture");
    const before = fingerprintFolder(book);
    const dryRun = await upload(book, "--accept-agreements");
    expect(dryRun.output).toContain(
        `Would upload "${BOOK_TITLE}" as a new book`,
    );
    expect(dryRun.exitCode).toBe(0);
    expect(fingerprintFolder(book)).toEqual(before);

    // The collection that the book is in still has to meet the stricter rules for a collection.
    const wholeCollection = await upload(collection, "--accept-agreements");
    expect(wholeCollection.output).toContain("no default bookshelf");
    expect(wholeCollection.exitCode).toBe(1);

    // With an Enterprise subscription and a bookshelf, both the book and the collection may be
    // uploaded, provided that Contentful says the bookshelf is the subscription's own.
    const setBookshelf = (bookshelf: string) =>
        writeNewCollection(workFolder, {
            name: "command-line",
            languages: ["en"],
            subscriptionCode: kEnterpriseSubscriptionCode,
            bookshelf,
        });
    for (const path of [book, collection]) {
        setBookshelf("not-a-test-bookshelf");
        const wrongBookshelf = await upload(path, "--accept-agreements");
        expect(wrongBookshelf.output).toContain("not one of the bookshelves");
        expect(wrongBookshelf.exitCode).toBe(1);

        setBookshelf(kTestBookshelves[0]);
        const rightBookshelf = await upload(path, "--accept-agreements");
        expect(rightBookshelf.output).toContain("Would upload");
        expect(rightBookshelf.output).not.toContain("could not check");
        expect(rightBookshelf.output).not.toContain("FAILED");
        expect(rightBookshelf.exitCode).toBe(0);
    }

    expect(readBulkUploadResults(collection)).toMatchObject({
        dryRun: true,
        newBooks: 1,
        failed: 0,
    });

    // A dry run of a collection still fails when one of its books could not be uploaded.
    const damagedBook = Path.join(collection, "Damaged");
    fs.mkdirSync(damagedBook);
    fs.writeFileSync(Path.join(damagedBook, "Damaged.htm"), "");
    fs.writeFileSync(
        Path.join(damagedBook, "meta.json"),
        JSON.stringify({ bookInstanceId: randomUUID() }),
    );
    const withDamagedBook = await upload(collection);
    expect(withDamagedBook.output).toContain("could not read the book");
    expect(withDamagedBook.exitCode).toBe(1);
    expect(readBulkUploadResults(collection)).toMatchObject({
        dryRun: true,
        newBooks: 1,
        failed: 1,
    });
});

test("a book with two versions, or that Bloom cannot read, is refused and keeps its pictures", async () => {
    test.setTimeout(slowed(240000));
    const { collection, book } = makeCollectionWithBook();
    expect((await runLoginCommand(workFolder, FAKE_LOGIN)).exitCode).toBe(0);
    fs.writeFileSync(Path.join(book, "picture.png"), "not a real picture");

    // Not a dry run, which would work on a copy. The site would refuse this login in any case.
    const uploadBook = () =>
        runBloomCommand(workFolder, [
            "upload",
            book,
            "-u",
            FAKE_LOGIN.email,
            "-d",
            "dev",
            "--accept-agreements",
        ]);

    // First, a folder with the copy that a sync conflict leaves, which may use the picture.
    const conflict = Path.join(book, `${BOOK_TITLE}_conflict.htm`);
    fs.writeFileSync(conflict, "<html><img src='picture.png'/></html>");
    const before = fingerprintFolder(book);
    const uploadWithConflict = await uploadBook();
    expect(uploadWithConflict.output).toContain("more than one HTML file");
    expect(uploadWithConflict.exitCode).toBe(1);
    expect(fingerprintFolder(book)).toEqual(before);
    fs.rmSync(conflict);

    // Then a damaged book.
    fs.writeFileSync(Path.join(book, `${BOOK_TITLE}.htm`), "");

    const upload = await uploadBook();

    expect(upload.output).toContain("Bloom could not read the book");
    expect(upload.exitCode).toBe(1);
    expect(fs.existsSync(Path.join(book, "picture.png"))).toBe(true);

    // The same holds for a collection that has such a book in it.
    writeNewCollection(workFolder, {
        name: "command-line",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
        bookshelf: kTestBookshelves[0],
    });
    const uploadCollection = await runBloomCommand(workFolder, [
        "upload",
        collection,
        "-u",
        FAKE_LOGIN.email,
        "-d",
        "dev",
    ]);
    expect(uploadCollection.output).toContain(
        `${BOOK_TITLE} was not uploaded because Bloom could not read the book`,
    );
    expect(uploadCollection.exitCode).toBe(1);
    expect(fs.existsSync(Path.join(book, "picture.png"))).toBe(true);
});

test("the upload command refuses a folder that does not exist, and an automated upload to production", async () => {
    test.setTimeout(slowed(240000));
    const { book } = makeCollectionWithBook();
    const upload = (path: string, destination: string) =>
        runBloomCommand(workFolder, [
            "upload",
            path,
            "-u",
            FAKE_LOGIN.email,
            "-d",
            destination,
            "--accept-agreements",
        ]);

    const missing = await upload(`${book} missing`, "dev");
    expect(missing.output).toContain("There is no folder");
    expect(missing.exitCode).toBe(1);

    // No one is signed in, so this could upload nothing even if it were not refused.
    const production = await upload(book, "production");
    expect(production.output).toContain("disabled while Bloom is running e2e");
    expect(production.exitCode).toBe(1);
});

test("a single book is uploaded, and replaced only when asked", async () => {
    skipIfNoLibraryPassword();
    // Two real uploads, each with a thumbnail and a PDF to make.
    test.setTimeout(slowed(600000));
    const { book } = makeCollectionWithBook();
    const login = await getDevBloomLibraryLogin();
    realLogin = login;
    await deleteBooksUploadedBy(login, BOOK_TITLE); // left by a crashed run
    expect((await runLoginCommand(workFolder, login)).exitCode).toBe(0);
    const upload = (...options: string[]) =>
        runBloomCommand(
            workFolder,
            [
                "upload",
                book,
                "-u",
                login.email,
                "-d",
                "dev",
                "--accept-agreements",
                ...options,
            ],
            slowed(240000),
        );

    const first = await upload();
    expect(first.exitCode, first.output).toBe(0);
    const onServer = await findBooksUploadedBy(login, BOOK_TITLE);
    expect(onServer).toHaveLength(1);
    expect(first.output).toContain(`/book/${onServer[0].objectId}`);

    const again = await upload();
    expect(again.output).toContain("add --update");
    expect(again.exitCode).toBe(1);

    const update = await upload("--update");
    expect(update.exitCode, update.output).toBe(0);
    // It replaced that book, rather than adding another.
    expect(update.output).toContain(`/book/${onServer[0].objectId}`);
    expect(await findBooksUploadedBy(login, BOOK_TITLE)).toHaveLength(1);
});
