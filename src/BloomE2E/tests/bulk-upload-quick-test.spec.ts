// Bulk upload a small collection to dev.bloomlibrary.org for real, and check what the manual "Bulk
// Upload Quick Test" watches: a collection with no bookshelf is refused, a first upload sends every
// book, an unchanged re-upload skips them all, changing one book updates only that one, and moving
// the collection to another bookshelf updates them all and puts them on the new shelf with the
// collection's current front/back matter. Automates Notion test case 211, whose last steps absorbed
// the retired "Bulk Upload Across Bookshelves Applies Xmatter" (test case 212).
//
// This is the first e2e test that signs in to Bloom Library for real and uploads for real. It can
// do so because a test's Bloom keeps its login in a settings folder of its own (bloomApp.userSettingsDir),
// so the sign-in, and the upload's child Bloom that reads it back, never touch the developer's own
// Bloom. Everything goes to the sandbox, dev.bloomlibrary.org; Bloom refuses under --e2e to upload
// to production at all. The test deletes what it uploads, and any of its books a crashed earlier run
// left, in an afterAll — see helpers/bloomLibraryServer.ts.
//
// After the first upload it also opens each book on the sandbox website, as test case 814 (the
// card's manual portion) has a person do on Blorg: the page shows the book's title, its own cover,
// its language and its features. What stays manual
// there: comparing each page with the screenshot on the cover of the Testing Materials book of the
// same name, which is a human visual check of books that this test does not upload.
//
// The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD (see
// helpers/bloomLibraryAccount.ts): without it the test skips locally and fails on CI.

import { expect, test } from "../fixtures/bloomTest";
import type { Page } from "@playwright/test";
import * as Path from "node:path";
import type { IBloomApp } from "../fixtures/bloomTest";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readXmatterPackOfBook } from "../helpers/bookHtml";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { selectBook } from "../helpers/collection";
import { switchTab } from "../helpers/workspace";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
} from "../helpers/libraryPublish";
import {
    kEnterpriseSubscriptionCode,
    kTestBookshelves,
    restartWithCollectionSettings,
    type ICollectionSettings,
} from "../helpers/collectionSettings";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
    TEST_ACCOUNT_EMAIL,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    folderNameOfUploadedBook,
    getBookshelvesOfUploadedBook,
    getFeaturesOfUploadedBook,
    getXmatterPackOfUploadedBook,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    expectBookPageOnSandboxWebsite,
    withSandboxWebsite,
} from "../helpers/bloomLibraryWebsite";
import {
    uploadCollection,
    uploadCollectionExpectingBookshelfWarning,
    type IBulkUploadResult,
} from "../helpers/bulkUpload";
import { slowed } from "../fixtures/slowMode";

// A collection under the Test enterprise subscription (bulk upload needs an enterprise tier), with
// no bookshelf yet: the first thing the card checks is that a bookshelf-less collection is refused.
test.use({
    collectionSpec: {
        name: "bulk-upload-quick-test",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.describe.configure({ mode: "serial" });

// Four books, as the manual test uses. Each title is distinctive so the server records are easy to
// tell apart in a failure message. They share a prefix that no other test's books have, because
// the account is shared with the other real-upload tests, which may be running on another shard at
// the same time: this test counts and deletes only the account's books with this prefix.
const BOOK_TITLE_PREFIX = "Bulk Upload Quick Test Book";
const BOOK_TITLES = [1, 2, 3, 4].map((n) => `${BOOK_TITLE_PREFIX} ${n}`);
const COPYRIGHT_HOLDER = "Bloom Automated Test";
// The collection goes on the first shelf, then moves to the second.
const [FIRST_BOOKSHELF, SECOND_BOOKSHELF] = kTestBookshelves;
// The front/back matter pack the collection starts with (the fixture's default) and the one it
// moves to along with the bookshelf, so the last upload has to bring every book up to date.
const FIRST_XMATTER_PACK = "Factory";
const SECOND_XMATTER_PACK = "Traditional";

// The login the test signs in with, kept so afterAll can delete what was uploaded.
let login: IBloomLibraryLogin | undefined;
// The folder of each book the test made, in BOOK_TITLES order. Bloom names a book's folder after
// its title, but only after a save, so the folders are looked up rather than assumed.
const bookFolders: string[] = [];

/**
 * Make one book that is ready to upload: a Basic Book with a title, a content page with a word of
 * text (so it has a language to publish), and a copyright. Leaves it saved and returns its folder.
 * Setup, not the behavior under test, so it takes the fast route to each piece.
 */
async function makeUploadableBook(page: Page, title: string): Promise<string> {
    await switchTab(page, "collection");
    await makeBookFromTemplate(page, "Basic Book"); // lands on the cover in the Edit tab
    await typeInGroup(page, ".bookTitle", "en", title);
    await addPage(page, "Just Text");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, ".bloom-translationGroup", "en", "Hello.");
    // Leave the content page (back to the cover) so Bloom saves what was typed.
    await goToPage(page, (await getPages(page))[0].id);
    // Give it a copyright through the real dialog, reached from Publish: Web's "Click to fix" on the
    // Missing Copyright warning (the direct copyright API deadlocks; see helpers/copyrightAndLicense.ts).
    await openPublishToWeb(page);
    await clickToFixMissingItem(page, "Copyright");
    await setCopyrightHolder(page, COPYRIGHT_HOLDER);
    return findBookFolder(page, title);
}

/**
 * Give the collection these settings (on top of its language and subscription), the way a person
 * does in the Settings dialog, and come back signed in with the first book selected, ready to
 * upload. The restart signs Bloom out of the login it kept only in memory, so this signs in again
 * for the upload's child process to read from the settings folder. Returns the new shell page.
 */
async function restartReadyToUpload(
    bloomApp: IBloomApp,
    settings: Pick<ICollectionSettings, "bookshelf" | "xmatterPack">,
): Promise<Page> {
    await restartWithCollectionSettings(bloomApp, {
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
        ...settings,
    });
    const page = bloomApp.page;
    login = await signBloomIntoLibraryForReal(page);
    await selectBook(page, bookFolders[0]);
    return page;
}

/**
 * Check the four books on the sandbox, which is the card's "on Blorg, the books are on the bookshelf
 * you set and carry the collection's xmatter": all four are there under the test account, each
 * uploaded for this bookshelf alone, and each with this front/back matter pack.
 *
 * The bookshelf and the pack are both read from what this upload put on S3 (each book's meta.json and
 * HTML, at the locations the upload's results file gives), not from the books' records on the server. The
 * records are not Bloom's alone: the sandbox's harvester rewrites each one after an upload from the
 * copy it read when it started, so a re-upload that lands while the previous version is being
 * harvested loses its new bookshelf there, and the record's baseUrl can revert to the previous
 * upload's folder too (BL-16921). Which book that happens to depends on the harvester's timing,
 * which is what made the old record-based check fail about two runs in three. The record's branding
 * is not checked either, for the same reason: the server fills it in some time after the upload.
 */
async function expectBooksOnServer(
    account: IBloomLibraryLogin,
    upload: IBulkUploadResult,
    bookshelf: string,
    xmatterPack: string,
): Promise<void> {
    const onServer = await findBooksUploadedBy(account, BOOK_TITLE_PREFIX);
    expect(
        onServer.map((b) => b.title).sort(),
        `dev.bloomlibrary.org should list the four uploaded books for ${TEST_ACCOUNT_EMAIL}.`,
    ).toEqual([...BOOK_TITLES].sort());
    // One uploaded book per book the test made, each with a location. Sanity check that each
    // location really is that book's: Bloom names an upload's folder after the book's folder.
    const uploaded = upload.books.filter((book) => book.baseUrl);
    expect(
        uploaded.map((book) => Path.basename(book.folder)).sort(),
        `The upload's results should give a location for each of the four books. Log:\n${upload.log}`,
    ).toEqual(bookFolders.map((folder) => Path.basename(folder)).sort());
    for (const book of uploaded)
        expect(
            folderNameOfUploadedBook(book.baseUrl!),
            `${book.folder} should have been uploaded to a folder of its own name.`,
        ).toBe(Path.basename(book.folder));
    for (const baseUrl of uploaded.map((book) => book.baseUrl!)) {
        // Exactly this shelf: Bloom sends only the collection's current bookshelf tag, dropping
        // any earlier one (BookUpload.UploadBookAsync).
        expect(
            await getBookshelvesOfUploadedBook(baseUrl),
            `The book uploaded to ${baseUrl} should be for the ${bookshelf} bookshelf, and no other.`,
        ).toEqual([bookshelf]);
        expect(
            await getXmatterPackOfUploadedBook(baseUrl),
            `The book uploaded to ${baseUrl} should carry the collection's ${xmatterPack} front/back matter.`,
        ).toBe(xmatterPack);
    }
}

/**
 * Check the four books on the sandbox website, dev.bloomlibrary.org, as test case 814 has a person
 * check them on Blorg after the first upload: each book's page shows its title, its own cover, its
 * language and its features.
 *
 * The bookshelf is not checked on the website. The website shows a bookshelf only as a collection
 * that Bloom Library's content defines, which the test bookshelves are not, and its search box
 * finds books by their text: "bookshelf:test-bookshelf-1" listed only books with the word
 * "bookshelf" in their titles, and not others that carry that bookshelf. expectBooksOnServer checks
 * each book's bookshelf from what the upload sent.
 *
 * Only the first upload is checked here. The website reads the books' records, and after a
 * re-upload the sandbox's harvester can write a record back with the previous upload's folder
 * (BL-16921; see expectBooksOnServer), so the later uploads are checked from S3 alone.
 */
async function expectBooksOnWebsite(
    account: IBloomLibraryLogin,
): Promise<void> {
    const records = await findBooksUploadedBy(account, BOOK_TITLE_PREFIX);
    expect(
        records.map((record) => record.title).sort(),
        "dev.bloomlibrary.org should have a record for each of the four uploaded books.",
    ).toEqual([...BOOK_TITLES].sort());
    // Sanity check: these plain books have none of the features that the website marks, so
    // the page must show every feature as absent.
    for (const record of records)
        expect(
            await getFeaturesOfUploadedBook(record.baseUrl),
            `"${record.title}" was made with no talking book, image description, motion, sign language or activity.`,
        ).toEqual([]);
    await withSandboxWebsite(async (site) => {
        for (const record of records)
            await expectBookPageOnSandboxWebsite(site, record, {
                title: record.title,
                languages: ["en"],
                featureLinks: [],
            });
    });
}

test.describe("bulk uploading a collection to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        // Delete this test's books from the sandbox, whether this run uploaded them or a crashed
        // earlier run did, so dev.bloomlibrary.org is left clean.
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE_PREFIX);
    });

    test("bulk upload: refused without a bookshelf, then new / skipped / updated / moved to another bookshelf, and shown on the website [Test Case ID 211] [Test Case ID 814]", async ({
        page,
        bloomApp,
    }) => {
        skipIfNoLibraryPassword();
        // Four upload rounds, two of which really send four books, and every book uploaded costs
        // the child Bloom a thumbnail, a PDF preview, a PDF render and a Ghostscript pass. The
        // budget has to clear the sum of those, or it, rather than the per-upload timeout in
        // helpers/bulkUpload.ts, becomes what fails a merely-slow run. A healthy run takes about
        // six minutes; this is three times that, which also bounds what a wedged test costs the
        // nightly.
        test.setTimeout(slowed(1200000));

        // Clear this test's books off the account first, so a crashed earlier run's books do not
        // turn this run's "4 new" into "some updated", and get the login this test signs in and
        // cleans up with.
        login = await signBloomIntoLibraryForReal(page);
        await deleteBooksUploadedBy(login, BOOK_TITLE_PREFIX);

        // ---- Four uploadable books --------------------------------------------------------------
        for (const title of BOOK_TITLES)
            bookFolders.push(await makeUploadableBook(page, title));

        // ---- A collection with no bookshelf is refused ------------------------------------------
        await selectBook(page, bookFolders[0]);
        await openPublishToWeb(page);
        await acceptAllAgreements(page);
        const warning = await uploadCollectionExpectingBookshelfWarning(page);
        expect(
            warning,
            "The no-bookshelf refusal should name the bookshelf setting.",
        ).toContain("bookshelf");

        // ---- Set the bookshelf, then upload: four new books -------------------------------------
        const pageAfterRestart = await restartReadyToUpload(bloomApp, {
            bookshelf: FIRST_BOOKSHELF,
        });
        const firstUpload = await uploadCollection(
            pageAfterRestart,
            bloomApp.collectionDir,
        );
        expect(
            firstUpload,
            `The first bulk upload should have sent all four books as new. Log:\n${firstUpload.log}`,
        ).toMatchObject({ newBooks: 4, updated: 0, skipped: 0, failed: 0 });
        // The four books really are on the sandbox now, on the shelf and with the pack the
        // collection had.
        await expectBooksOnServer(
            login!,
            firstUpload,
            FIRST_BOOKSHELF,
            FIRST_XMATTER_PACK,
        );
        // And the website shows each one as a person checking the upload would look for it.
        await expectBooksOnWebsite(login!);

        // ---- Upload again with nothing changed: four skipped ------------------------------------
        const secondUpload = await uploadCollection(
            pageAfterRestart,
            bloomApp.collectionDir,
        );
        expect(
            secondUpload,
            `An unchanged re-upload should skip all four books. Log:\n${secondUpload.log}`,
        ).toMatchObject({ newBooks: 0, updated: 0, skipped: 4, failed: 0 });

        // ---- Change one book, upload again: one updated, three skipped --------------------------
        await selectBook(pageAfterRestart, bookFolders[0]);
        await switchTab(pageAfterRestart, "edit");
        const [firstContentPage] = await getContentPages(pageAfterRestart);
        await goToPage(pageAfterRestart, firstContentPage.id);
        await typeInGroup(
            pageAfterRestart,
            ".bloom-translationGroup",
            "en",
            "Hello again.",
        );
        // Leave the page so Bloom saves the change before the upload reads the folder.
        await switchTab(pageAfterRestart, "collection");
        const thirdUpload = await uploadCollection(
            pageAfterRestart,
            bloomApp.collectionDir,
        );
        expect(
            thirdUpload,
            `After changing one book, only that book should be updated. Log:\n${thirdUpload.log}`,
        ).toMatchObject({ newBooks: 0, updated: 1, skipped: 3, failed: 0 });

        // ---- Move the collection to another bookshelf, with another front/back matter pack:
        //      all four updated, and each lands on the new shelf with the new pack --------------
        // The pack changes along with the shelf because that is what the card's xmatter check needs:
        // books nobody has opened since the pack changed must still go up with the collection's
        // current pack, which bulk upload gets by bringing each book up to date before it hashes it
        // (BulkUploader.UploadBookInternal). The shelf alone would already make every book count as
        // changed, since the hash a skip is decided on covers the collection file too.
        const pageAfterMove = await restartReadyToUpload(bloomApp, {
            bookshelf: SECOND_BOOKSHELF,
            xmatterPack: SECOND_XMATTER_PACK,
        });
        // Sanity check: the books nobody selected still carry the old pack on disk, so the new pack
        // on the server can only come from the upload bringing them up to date. (Selecting the first
        // book, above, may already have brought that one up to date, so it is left out.)
        for (const folder of bookFolders.slice(1))
            expect(
                readXmatterPackOfBook(folder),
                `${folder} should still have the old front/back matter until the upload brings it up to date.`,
            ).toBe(FIRST_XMATTER_PACK);
        const fourthUpload = await uploadCollection(
            pageAfterMove,
            bloomApp.collectionDir,
        );
        expect(
            fourthUpload,
            `Moving the collection to another bookshelf should update all four books. Log:\n${fourthUpload.log}`,
        ).toMatchObject({ newBooks: 0, updated: 4, skipped: 0, failed: 0 });
        await expectBooksOnServer(
            login!,
            fourthUpload,
            SECOND_BOOKSHELF,
            SECOND_XMATTER_PACK,
        );
    });
});
