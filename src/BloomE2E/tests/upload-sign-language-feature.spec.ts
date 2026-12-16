// The Sign Language row of the Web screen's Features list decides whether Bloom Library lists a book
// with a sign language video as a sign language book. Uploaded with the box checked, the book is
// marked as a sign language book in the collection's sign language, which is what makes Bloom
// Library show its Sign Language icon. Uploaded with the box unchecked, the video still goes up and
// the book still has video, but it is not marked as a sign language book, so no icon shows.
//
// Automates the manual portion of "Sign Language With Video" (Test Case ID 855). Its automated
// portion, choosing the sign language from a Publish screen, is Test Case ID 172 in
// publish-sign-language.spec.ts.
//
// The case suggests uploading two separate books to compare them. Here one book is uploaded twice,
// first with the box checked and then with it unchecked, and the test reads what each upload sent
// to the sandbox (meta.json's features, the files in the upload's folder), which is what Bloom
// Library's icon is drawn from.
//
// The uploads go to dev.bloomlibrary.org for real, as the test account; see
// upload-sign-language-only-book.spec.ts for how a real-upload test keeps its books apart from
// other runs'. The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without
// it the upload test skips locally and fails on CI.

import { expect, test } from "../fixtures/bloomTest";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    getFeaturesOfUploadedBook,
    getLatestUploadBaseUrl,
    listUploadedBookFiles,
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
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    expectSignLanguageFeature,
    getCollectionSignLanguage,
    getSignLanguageLabel,
    getSignLanguageTooltipText,
} from "../helpers/publish";
import {
    addPageWithVideo,
    getVideoFileName,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

const kSignLanguage = "ase";

test.use({
    collectionSpec: {
        name: "upload-sign-language-feature",
        languages: ["en"],
        signLanguage: kSignLanguage,
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Sign Language Feature";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/** The features that mark a book as a sign language book, as an upload records them. */
function signLanguageFeatures(features: string[]): string[] {
    return features.filter(
        (feature) =>
            feature === "signLanguage" || feature.startsWith("signLanguage:"),
    );
}

test.describe("the Sign Language feature when uploading to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("an upload marks the book as sign language only when the box is checked, and sends the video either way [Test Case ID 855]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads, with a video re-encoding before the first.
        test.setTimeout(slowed(600000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // ---- A book with a sign language video ------------------------------------------------------
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
        await addPageWithVideo(page, SHORT_VIDEO);
        const video = await getVideoFileName(videoBoxes(page).first());
        // Leave the video page, so that Bloom saves it.
        await goToPage(page, (await getPages(page))[0].id);

        // A copyright, which an upload needs, through Publish: Web's "Click to fix".
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await openPublishToWeb(page);
        await acceptAllAgreements(page);

        // ---- Uploaded with the box checked: a sign language book -----------------------------------
        // The row's tooltip names the sign language by the name the collection gives it, in the UI
        // language.
        const signLanguage = await getCollectionSignLanguage(page);
        expect(
            signLanguage.tag,
            "sanity check: the collection's sign language is the one the test set",
        ).toBe(kSignLanguage);
        const tooltip = await getSignLanguageTooltipText(page, {
            signLanguageName: signLanguage.name,
        });
        await expectSignLanguageFeature(page, {
            enabled: true,
            checked: true,
            tooltip,
        });
        const firstSent = await uploadBookForReal(page);
        expect(
            firstSent,
            `The first upload should have sent the book's video (${video}). It sent: ${firstSent.join(", ")}`,
        ).toContain(video);
        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.map((book) => book.title),
            "The sandbox should have the one book this run uploaded.",
        ).toEqual([BOOK_TITLE]);
        const firstFeatures = await getFeaturesOfUploadedBook(
            await getLatestUploadBaseUrl(books[0]),
        );
        expect(
            signLanguageFeatures(firstFeatures),
            `Uploaded with the Sign Language box checked, the book should be marked as a sign language book in ${kSignLanguage}. Its features: ${firstFeatures.join(", ")}`,
        ).toEqual(["signLanguage", `signLanguage:${kSignLanguage}`]);

        // ---- Uploaded again with the box unchecked: video, but no sign language --------------------
        await page
            .getByRole("checkbox", { name: await getSignLanguageLabel(page) })
            .uncheck();
        await expectSignLanguageFeature(page, {
            enabled: true,
            checked: false,
            tooltip,
        });
        await uploadBookForReal(page);
        const [book] = await findBooksUploadedBy(login, BOOK_TITLE);
        const secondBaseUrl = await getLatestUploadBaseUrl(book);
        const secondFeatures = await getFeaturesOfUploadedBook(secondBaseUrl);
        expect(
            signLanguageFeatures(secondFeatures),
            `Uploaded with the Sign Language box unchecked, the book should not be marked as a sign language book. Its features: ${secondFeatures.join(", ")}`,
        ).toEqual([]);
        expect(
            secondFeatures,
            `Uploaded with the Sign Language box unchecked, the book should still be marked as having video. Its features: ${secondFeatures.join(", ")}`,
        ).toContain("video");
        const secondFiles = await listUploadedBookFiles(secondBaseUrl);
        expect(
            secondFiles,
            `Uploaded with the Sign Language box unchecked, the upload should still hold the video (video/${video}). It holds: ${secondFiles.join(", ")}`,
        ).toContain(`video/${video}`);
    });
});
