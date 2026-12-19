// When a sign language book is uploaded again, the "Is this an update of your existing book?"
// dialog lists the sign language among the languages of both books: the one already on Bloom
// Library and the one being uploaded. Automates the last step of "Reupload Under Each Permission
// Level" (Test Case ID 204); reupload-permission-levels.spec.ts automates the rest of it.
//
// The uploads go to dev.bloomlibrary.org for real, as the tester account, with a title prefix of
// this test's own; see upload-sign-language-only-book.spec.ts for how a real-upload test keeps its
// books apart from other runs'. The account's password comes from
// BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test skips locally and fails on CI.

import { expect, test } from "../fixtures/bloomTest";
import {
    deleteBooksUploadedBy,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    readUploadCollisionDialog,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import { getCollectionSignLanguage } from "../helpers/publish";
import { addPageWithVideo, SHORT_VIDEO } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

const kSignLanguage = "ase";

test.use({
    collectionSpec: {
        name: "reupload-sign-language-collision",
        languages: ["en"],
        signLanguage: kSignLanguage,
    },
});

const TITLE_PREFIX = "Reupload Sign Language Collision";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

test.describe("re-uploading a sign language book to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the same-book dialog lists the sign language for both books [Test Case ID 204]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads, with a video re-encoding before the first.
        test.setTimeout(slowed(600000));

        login = await signBloomIntoLibraryForReal(page);
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // ---- A sign language book, uploaded once -----------------------------------------------------
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
        await addPageWithVideo(page, SHORT_VIDEO);
        // Leave the video page, so that Bloom saves it.
        await goToPage(page, (await getPages(page))[0].id);
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await openPublishToWeb(page);
        await acceptAllAgreements(page);
        const signLanguage = await getCollectionSignLanguage(page);
        expect(
            signLanguage.tag,
            "sanity check: the collection's sign language is the one the test set",
        ).toBe(kSignLanguage);
        await uploadBookForReal(page);

        // ---- Uploaded again: both cards list the sign language ---------------------------------------
        let asked = false;
        await uploadBookForReal(page, undefined, {
            onAsked: async () => {
                asked = true;
                const dialog = await readUploadCollisionDialog(page);
                expect(
                    dialog.existingBookCard,
                    `The card of the book on Bloom Library should list the sign language, ${signLanguage.name}.`,
                ).toContain(signLanguage.name);
                expect(
                    dialog.uploadingBookCard,
                    `The card of the book being uploaded should list the sign language, ${signLanguage.name}.`,
                ).toContain(signLanguage.name);
            },
        });
        expect(
            asked,
            "Uploading the book again should ask whether it is an update of the book on Bloom Library.",
        ).toBe(true);
    });
});
