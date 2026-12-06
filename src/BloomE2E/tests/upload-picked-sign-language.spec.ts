// A sign language picked from the Web screen goes up with the book. In a collection with no sign
// language, a book with a video has its Sign Language row greyed out, with a link in the row's
// tooltip that opens the language chooser. Once a sign language is picked there, the row is checked,
// and an upload marks the book as a sign language book in that language, which is what makes Bloom
// Library tag it as a Sign Language book.
//
// Automates the manual portion of "Pick Sign Language From Video" (Test Case ID 854). Its automated
// portion, picking the sign language from a Publish screen, is Test Case ID 173 in
// publish-sign-language.spec.ts, which picks it on the BloomPUB screen and stops before an upload.
//
// Bloom Library draws its Sign Language tag from the `signLanguage` features in the meta.json that
// Bloom uploads with a book, so the test reads those from the sandbox rather than opening the
// website.
//
// The upload goes to dev.bloomlibrary.org for real, as the test account; see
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
import { readSavedCollectionSetting } from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    confirmLanguageChooser,
    pickLanguageInChooser,
} from "../helpers/languageChooser";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    expectSignLanguageFeature,
    getCollectionSignLanguage,
    getSignLanguageTooltipText,
    openSignLanguageChooserFromPublish,
} from "../helpers/publish";
import {
    addPageWithVideo,
    getVideoFileName,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

const kSignLanguage = "ase";
const kSignLanguageName = "American Sign Language";

test.use({
    // A collection with no sign language, said so in its settings file.
    collectionSpec: {
        name: "upload-picked-sign-language",
        languages: ["en"],
        signLanguage: "",
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Picked Sign Language";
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

test.describe("a sign language picked on the Web screen, uploaded to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("an upload after picking the sign language from the Sign Language row marks the book as a sign language book [Test Case ID 854]", async ({
        page,
        bloomApp,
    }) => {
        skipIfNoLibraryPassword();
        // One real upload, with a video re-encoding before it.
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

        // ---- No sign language yet: the row is off ---------------------------------------------------
        expect(
            await getCollectionSignLanguage(page),
            "sanity check: the collection starts with no sign language",
        ).toEqual({ tag: "", name: "" });
        await expectSignLanguageFeature(page, {
            enabled: false,
            checked: false,
            tooltip: await getSignLanguageTooltipText(page, "noSignLanguage"),
        });

        // ---- Pick the sign language from the row's tooltip ------------------------------------------
        await openSignLanguageChooserFromPublish(page);
        await pickLanguageInChooser(page, {
            search: kSignLanguageName,
            code: kSignLanguage,
        });
        await confirmLanguageChooser(page);
        await expect
            .poll(() => getCollectionSignLanguage(page))
            .toEqual({ tag: kSignLanguage, name: kSignLanguageName });
        await expectSignLanguageFeature(page, {
            enabled: true,
            checked: true,
            tooltip: await getSignLanguageTooltipText(page, {
                signLanguageName: kSignLanguageName,
            }),
        });
        expect(
            readSavedCollectionSetting(
                bloomApp.collectionDir,
                "SignLanguageIso639Code",
            ),
            "The picked sign language should be saved as the collection's.",
        ).toBe(kSignLanguage);

        // ---- Upload: a sign language book in the picked language ------------------------------------
        const sent = await uploadBookForReal(page);
        expect(
            sent,
            `The upload should have sent the book's video (${video}). It sent: ${sent.join(", ")}`,
        ).toContain(video);
        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.map((book) => book.title),
            "The sandbox should have the one book this run uploaded.",
        ).toEqual([BOOK_TITLE]);
        const baseUrl = await getLatestUploadBaseUrl(books[0]);
        const features = await getFeaturesOfUploadedBook(baseUrl);
        expect(
            signLanguageFeatures(features),
            `Uploaded after picking ${kSignLanguageName} on the Web screen, the book should be marked as a sign language book in ${kSignLanguage}. Its features: ${features.join(", ")}`,
        ).toEqual(["signLanguage", `signLanguage:${kSignLanguage}`]);
        expect(
            await listUploadedBookFiles(baseUrl),
            `The upload should hold the video (video/${video}).`,
        ).toContain(`video/${video}`);
    });
});
