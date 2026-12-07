// Who may update a book that is already on Bloom Library, and who may make themselves its official
// uploader, as the "Is this an update of your existing book?" dialog offers it and as the upload
// then does it. Automates "Reupload Under Each Permission Level" (Test Case ID 204), all but its
// last step (a sign language book), which is reupload-sign-language-collision.spec.ts.
//
// The test signs in to dev.bloomlibrary.org for real as each of four test accounts
// (helpers/bloomLibraryAccount.ts): the tester, an ordinary user who uploads the book; the
// collection editor, who may change only books on the e2e-test-bookshelf; the moderator, who may
// change any book; and a second ordinary user, who uploads the book of the case's last part.
//
// Where the test departs from the manual steps, and why:
// - The case has the moderator put the book on the collection editor's bookshelf on the website.
//   Here the collection names that bookshelf from then on, so the moderator's next upload puts the
//   book on it, the way an Enterprise collection puts every book it uploads on its bookshelf. The
//   website's own bookshelf editing is Bloom Library's to test. So the collection has the
//   Enterprise test subscription throughout, which Bloom needs before it honours a bookshelf.
// - The case has the moderator use Download for Editing on the website. Here the test copies the
//   book's files from the sandbox into the collection (helpers/bloomLibraryDownload.ts), which
//   gives Bloom the same book with the same id; see AUTOMATION-DEBT.md, "Download for Editing
//   cannot be driven".
// - Where the case reads a result on Bloom Library's page, the test reads the book's record on the
//   sandbox, which is what the page shows.
//
// The sandbox's harvester rewrites a book's record when it finishes with an upload, from the record
// as it read it when it started (BL-16921). So before each upload that changes the record, the test
// waits for the harvester to finish with the upload before, or that upload's harvest could undo the
// change.
//
// The books' titles start with a prefix of this test's own, and a run deletes, as each account,
// only the books with that prefix. The four passwords come from environment variables (see
// bloomLibraryAccount.ts): without them the test skips locally and fails on CI.

import type { Page } from "@playwright/test";
import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    deleteBooksUploadedBy,
    findBooksOnDevServer,
    findBooksUploadedBy,
    type IBloomLibraryLogin,
    type IBookOnServer,
    waitForHarvestToFinish,
} from "../helpers/bloomLibraryServer";
import {
    getDevBloomLibraryLogin,
    kCollectionEditorBookshelf,
    libraryAccountEmail,
    type LibraryTestAccount,
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import {
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    retitleBook,
    typeInGroup,
} from "../helpers/bookMaking";
import { readBookId, selectBook, setBookId } from "../helpers/collection";
import {
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    acceptAllAgreements,
    cancelUploadCollisionDialog,
    chooseUploadCollisionAnswer,
    clickToFixMissingItem,
    isCollisionUploadEnabled,
    openPublishToWeb,
    openUploadCollisionDialog,
    readUploadCollisionDialog,
    uploadBookForReal,
    uploadFromCollisionDialog,
} from "../helpers/libraryPublish";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const LANGUAGES = ["en"];

test.use({
    collectionSpec: {
        name: "reupload-permission-levels",
        languages: LANGUAGES,
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const TITLE_PREFIX = "Reupload Permission Levels";
const RUN = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 180;

const ACCOUNTS: LibraryTestAccount[] = [
    "tester",
    "moderator",
    "collectionEditor",
    "otherUser",
];

/** Each account's login, once the test has signed it in, for reading and deleting its books. */
const logins = new Map<LibraryTestAccount, IBloomLibraryLogin>();

/** Sign Bloom in as `account`, remembering the login, and come back to Publish: Web. */
async function signInAs(
    page: Page,
    account: LibraryTestAccount,
): Promise<IBloomLibraryLogin> {
    const login = await signBloomIntoLibraryForReal(page, account);
    logins.set(account, login);
    await openPublishToWeb(page);
    await acceptAllAgreements(page);
    return login;
}

/** The sandbox's one record of the book with this id. */
async function bookOnServer(bookInstanceId: string): Promise<IBookOnServer> {
    const books = await findBooksOnDevServer([bookInstanceId]);
    expect(
        books.length,
        `The sandbox should have one book with the id ${bookInstanceId}.`,
    ).toBe(1);
    return books[0];
}

/**
 * Retitle the selected book and come back to Publish: Web, ready to upload it. Returns the book's
 * folder, which Bloom renames after the new title.
 */
async function retitle(page: Page, title: string): Promise<string> {
    const folder = await retitleBook(page, "en", title);
    await openPublishToWeb(page);
    await acceptAllAgreements(page);
    return folder;
}

test.describe("re-uploading a book under each permission level on dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        for (const login of logins.values())
            await deleteBooksUploadedBy(login, RUN);
    });

    test("owner, collection editor and moderator each get what they may do with a book on Bloom Library [Test Case ID 204]", async ({
        bloomApp,
    }) => {
        skipIfNoLibraryPassword(...ACCOUNTS);
        // About ten real uploads, most of them after waiting for the harvester.
        test.setTimeout(slowed(3600000));

        // Clear away what crashed earlier runs left, as whichever account last uploaded them.
        for (const account of ACCOUNTS)
            await deleteBooksUploadedBy(
                await getDevBloomLibraryLogin(account),
                TITLE_PREFIX,
                STALE_BOOK_MINUTES,
            );

        let page = bloomApp.page;
        const testerEmail = libraryAccountEmail("tester");
        const moderatorEmail = libraryAccountEmail("moderator");
        const editorEmail = libraryAccountEmail("collectionEditor");

        // ==== Part A: one book, updated by its owner, the collection editor and the moderator ======

        // ---- The tester's book, on Bloom Library ----------------------------------------------------
        await makeBookFromTemplate(page, "Basic Book");
        let title = `${RUN} A1`;
        await typeInGroup(page, ".bookTitle", "en", title);
        await goToPage(page, (await getPages(page))[1].id);
        let bookFolder = await findBookFolder(page, title);
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        const tester = await signInAs(page, "tester");
        await uploadBookForReal(page);
        const bookId = readBookId(bookFolder);
        const firstUpload = await bookOnServer(bookId);
        expect(
            firstUpload.uploaderId,
            "sanity check: the tester uploaded the book",
        ).toBe(tester.userId);

        // ---- The owner retitles it and updates it --------------------------------------------------
        await waitForHarvestToFinish(bookId);
        title = `${RUN} A2`;
        bookFolder = await retitle(page, title);
        await openUploadCollisionDialog(page);
        let dialog = await readUploadCollisionDialog(page);
        expect(
            dialog.saysUserMayUpdate,
            "The dialog should tell the book's owner that they may update it.",
        ).toBe(true);
        await uploadFromCollisionDialog(page);
        let record = await bookOnServer(bookId);
        expect(
            record.title,
            "After the owner's update, Bloom Library should have the new title.",
        ).toBe(title);
        expect(
            record.draft,
            "The owner's update should leave the book's Draft status as it was.",
        ).toBe(firstUpload.draft);

        // ---- The collection editor may not update it yet, so uploads it as a different book --------
        const editor = await signInAs(page, "collectionEditor");
        await openUploadCollisionDialog(page);
        dialog = await readUploadCollisionDialog(page);
        expect(
            dialog.saysUserMayUpdate,
            "The dialog should tell the collection editor that they may not update a book that is not on their bookshelf.",
        ).toBe(false);
        await chooseUploadCollisionAnswer(page, "same");
        expect(
            await isCollisionUploadEnabled(page),
            'Upload should stay disabled for "Yes" when the user may not update the book.',
        ).toBe(false);
        const beforeCopy = await bookOnServer(bookId);
        await uploadFromCollisionDialog(page, { choice: "different" });
        const copyId = readBookId(bookFolder);
        expect(
            copyId,
            'Uploading as "different books" should give the local book a new id.',
        ).not.toBe(bookId);
        const copy = await bookOnServer(copyId);
        expect(
            copy.uploaderId,
            "The second copy should be the collection editor's.",
        ).toBe(editor.userId);
        // Not updatedAt: the harvester, busy with the owner's update, changes that on its own.
        const original = await bookOnServer(bookId);
        expect(
            {
                title: original.title,
                uploaderId: original.uploaderId,
                draft: original.draft,
                baseUrl: original.baseUrl,
            },
            "Uploading the second copy should leave the original unchanged.",
        ).toEqual({
            title: beforeCopy.title,
            uploaderId: tester.userId,
            draft: beforeCopy.draft,
            baseUrl: beforeCopy.baseUrl,
        });

        // The case goes on with the original book, so the local book gets its id back.
        await bloomApp.restart(() => setBookId(bookFolder, bookId));
        page = bloomApp.page;
        await selectBook(page, bookFolder);

        // ---- The moderator may update it, keeping the tester as its uploader -----------------------
        await waitForHarvestToFinish(bookId);
        title = `${RUN} A3`;
        bookFolder = await retitle(page, title);
        const moderator = await signInAs(page, "moderator");
        await openUploadCollisionDialog(page);
        dialog = await readUploadCollisionDialog(page);
        expect(
            {
                saysUserMayUpdate: dialog.saysUserMayUpdate,
                changeUploader: dialog.changeUploader,
                uploadedBy: dialog.uploadedBy,
            },
            "The moderator should be told they may update the book, be offered to become its " +
                "uploader, and see the tester named as the uploader.",
        ).toEqual({
            saysUserMayUpdate: true,
            changeUploader: "clear",
            uploadedBy: testerEmail,
        });
        await uploadFromCollisionDialog(page);
        record = await bookOnServer(bookId);
        expect(
            {
                title: record.title,
                uploaderId: record.uploaderId,
                draft: record.draft,
            },
            "After the moderator's update, the book should have the new title, the tester as its " +
                "uploader, and its Draft status as it was.",
        ).toEqual({
            title,
            uploaderId: tester.userId,
            draft: firstUpload.draft,
        });

        // ---- The moderator makes themselves the uploader ---------------------------------------------
        await waitForHarvestToFinish(bookId);
        title = `${RUN} A4`;
        bookFolder = await retitle(page, title);
        await uploadBookForReal(page, undefined, { changeUploader: true });
        record = await bookOnServer(bookId);
        expect(
            record.uploaderId,
            'After an update with "Change the official uploader" ticked, the moderator should be the uploader.',
        ).toBe(moderator.userId);

        // ---- The book goes on the collection editor's bookshelf ---------------------------------------
        await waitForHarvestToFinish(bookId);
        await switchTab(page, "collection");
        page = await restartWithCollectionSettings(bloomApp, {
            languages: LANGUAGES,
            subscriptionCode: kEnterpriseSubscriptionCode,
            bookshelf: kCollectionEditorBookshelf,
        });
        await selectBook(page, bookFolder);
        title = `${RUN} A5`;
        bookFolder = await retitle(page, title);
        await signInAs(page, "moderator");
        await uploadBookForReal(page);
        record = await bookOnServer(bookId);
        expect(
            {
                bookshelves: record.bookshelves,
                uploaderId: record.uploaderId,
            },
            "The moderator's update should put the book on the collection editor's bookshelf and keep the moderator as its uploader.",
        ).toEqual({
            bookshelves: [kCollectionEditorBookshelf],
            uploaderId: moderator.userId,
        });

        // ---- Now the collection editor may update it, keeping the moderator as its uploader ---------
        await waitForHarvestToFinish(bookId);
        title = `${RUN} A6`;
        bookFolder = await retitle(page, title);
        await signInAs(page, "collectionEditor");
        await openUploadCollisionDialog(page);
        dialog = await readUploadCollisionDialog(page);
        expect(
            {
                saysUserMayUpdate: dialog.saysUserMayUpdate,
                changeUploader: dialog.changeUploader,
                uploadedBy: dialog.uploadedBy,
            },
            "With the book on their bookshelf, the collection editor should be told they may update " +
                "it and be offered to become its uploader.",
        ).toEqual({
            saysUserMayUpdate: true,
            changeUploader: "clear",
            uploadedBy: moderatorEmail,
        });
        await uploadFromCollisionDialog(page);
        record = await bookOnServer(bookId);
        expect(
            { title: record.title, uploaderId: record.uploaderId },
            "After the collection editor's update, the book should have the new title and still the moderator as its uploader.",
        ).toEqual({ title, uploaderId: moderator.userId });

        // ---- The collection editor makes themselves the uploader -------------------------------------
        await waitForHarvestToFinish(bookId);
        title = `${RUN} A7`;
        bookFolder = await retitle(page, title);
        await uploadBookForReal(page, undefined, { changeUploader: true });
        record = await bookOnServer(bookId);
        expect(
            record.uploaderId,
            'After an update with "Change the official uploader" ticked, the collection editor should be the uploader.',
        ).toBe(editor.userId);

        // ==== Part B: a book on the bookshelf that none of the three accounts uploaded =============

        // ---- Another user's book, on the bookshelf --------------------------------------------------
        await switchTab(page, "collection");
        await makeBookFromTemplate(page, "Basic Book");
        const otherTitle = `${RUN} B`;
        await typeInGroup(page, ".bookTitle", "en", otherTitle);
        await goToPage(page, (await getPages(page))[1].id);
        const otherFolder = await findBookFolder(page, otherTitle);
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        const otherUser = await signInAs(page, "otherUser");
        await uploadBookForReal(page);
        const otherId = readBookId(otherFolder);
        const otherBook = await bookOnServer(otherId);
        expect(
            {
                uploaderId: otherBook.uploaderId,
                bookshelves: otherBook.bookshelves,
            },
            "sanity check: the other user uploaded the book, onto the collection editor's bookshelf",
        ).toEqual({
            uploaderId: otherUser.userId,
            bookshelves: [kCollectionEditorBookshelf],
        });

        // ---- The book, as Bloom Library has it, in the collection ------------------------------------
        await switchTab(page, "collection");
        let downloadedFolder = "";
        await bloomApp.restart(async () => {
            fs.rmSync(otherFolder, { recursive: true });
            downloadedFolder = await downloadBookFromBloomLibrary(
                otherBook.objectId,
                bloomApp.collectionDir,
                "sandbox",
            );
        });
        page = bloomApp.page;
        expect(
            readBookId(downloadedFolder),
            "sanity check: the copy from the sandbox has the book's id",
        ).toBe(otherId);
        await selectBook(page, downloadedFolder);

        // ---- The moderator and the collection editor are offered to become its uploader -------------
        for (const account of [
            "moderator",
            "collectionEditor",
        ] as LibraryTestAccount[]) {
            await signInAs(page, account);
            await openUploadCollisionDialog(page);
            dialog = await readUploadCollisionDialog(page);
            expect(
                {
                    saysUserMayUpdate: dialog.saysUserMayUpdate,
                    changeUploader: dialog.changeUploader,
                },
                `The ${account} should be told they may update another user's book on the bookshelf, and be offered to become its uploader.`,
            ).toEqual({ saysUserMayUpdate: true, changeUploader: "clear" });
            await cancelUploadCollisionDialog(page);
        }

        // ---- The tester may not update it ----------------------------------------------------------------
        await signInAs(page, "tester");
        await openUploadCollisionDialog(page);
        await chooseUploadCollisionAnswer(page, "same");
        dialog = await readUploadCollisionDialog(page);
        expect(
            {
                saysUserMayUpdate: dialog.saysUserMayUpdate,
                changeUploader: dialog.changeUploader,
                uploadEnabled: await isCollisionUploadEnabled(page),
            },
            'The tester should not be offered to become the uploader of another user\'s book, and Upload should stay disabled for "Yes".',
        ).toEqual({
            saysUserMayUpdate: false,
            changeUploader: "absent",
            uploadEnabled: false,
        });
        await cancelUploadCollisionDialog(page);

        // ---- The collection editor makes themselves its uploader ---------------------------------------
        await waitForHarvestToFinish(otherId);
        await signInAs(page, "collectionEditor");
        await uploadBookForReal(page, undefined, { changeUploader: true });
        await openUploadCollisionDialog(page);
        dialog = await readUploadCollisionDialog(page);
        expect(
            {
                changeUploader: dialog.changeUploader,
                uploadedBy: dialog.uploadedBy,
            },
            "Once the collection editor is the uploader, the dialog should name them and no longer offer the change.",
        ).toEqual({ changeUploader: "absent", uploadedBy: editorEmail });
        await cancelUploadCollisionDialog(page);
        record = await bookOnServer(otherId);
        expect(
            record.uploaderId,
            "On Bloom Library, the collection editor should now be the book's uploader.",
        ).toBe(editor.userId);

        // Every book the test uploaded is on the sandbox under one of its accounts, for cleanup.
        const uploaded = (
            await Promise.all(
                [...logins.values()].map((login) =>
                    findBooksUploadedBy(login, RUN),
                ),
            )
        ).flat();
        expect(
            uploaded.map((book) => book.bookInstanceId).sort(),
            "sanity check: the sandbox has the test's three books: the original, the collection editor's copy and the other user's",
        ).toEqual([bookId, copyId, otherId].sort());
    });
});
