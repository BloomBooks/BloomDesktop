// A book with no video, in a collection that has a sign language. The Web screen's Sign Language
// row is greyed out, with a tooltip saying that the book has no videos, and an upload of the book
// does not mark it as a sign language book, so Bloom Library shows no Sign Language icon for it.
//
// Test Case ID 171 ("Sign Language Without Video"). Bloom Library draws its Sign Language icon from
// the `signLanguage` features in the meta.json that Bloom uploads with a book, so the upload test
// reads those from the sandbox rather than opening the website.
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
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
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
    getSignLanguageTooltipText,
} from "../helpers/publish";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

const kSignLanguage = "ase";

test.use({
    collectionSpec: {
        name: "upload-sign-language-no-video",
        languages: ["en"],
        signLanguage: kSignLanguage,
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Sign Language No Video";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/**
 * Open Publish: Web on the current book and wait until its Sign Language row is greyed out and
 * unchecked, with the tooltip that says the book has no videos. Until Bloom answers whether the
 * book has videos, the row shows its defaults, which are what this expects: so this waits for that
 * answer and checks it before reading the row, or a row that Bloom never filled in would pass.
 */
async function openWebAndExpectNoVideoSignLanguage(page: Page): Promise<void> {
    const hasVideoAnswer = page.waitForResponse(
        (response) =>
            response.url().includes("/bloom/api/publish/hasVideo") &&
            response.request().method() === "GET",
        { timeout: slowed(60000) },
    );
    await openPublishToWeb(page);
    expect(
        await (await hasVideoAnswer).text(),
        "sanity check: Bloom says the book has no videos",
    ).toBe("false");
    expect(
        (await getCollectionSignLanguage(page)).tag,
        "sanity check: the collection has the sign language it was made with",
    ).toBe(kSignLanguage);
    await expectSignLanguageFeature(page, {
        enabled: false,
        checked: false,
        tooltip: await getSignLanguageTooltipText(page, "noVideos"),
    });
}

/** The features that mark a book as a sign language book, as an upload records them. */
function signLanguageFeatures(features: string[]): string[] {
    return features.filter(
        (feature) =>
            feature === "signLanguage" || feature.startsWith("signLanguage:"),
    );
}

test.describe("Sign Language in a book with no video [Test Case ID 171]", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the Web screen's Sign Language row is greyed out, and its tooltip says the book has no videos", async ({
        page,
    }) => {
        await makeBookFromTemplate(page, "Basic Book");
        await openWebAndExpectNoVideoSignLanguage(page);
    });

    test("an upload to dev.bloomlibrary.org does not mark the book as a sign language book", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        test.setTimeout(slowed(600000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);

        // The book goes up with the Sign Language row as the first test sees it.
        await openWebAndExpectNoVideoSignLanguage(page);
        // A copyright, which an upload needs, through Publish: Web's "Click to fix".
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await openPublishToWeb(page);
        await acceptAllAgreements(page);

        await uploadBookForReal(page);
        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.map((book) => book.title),
            "The sandbox should have the one book this run uploaded.",
        ).toEqual([BOOK_TITLE]);
        const features = await getFeaturesOfUploadedBook(
            await getLatestUploadBaseUrl(books[0]),
        );
        expect(
            features,
            `sanity check: the uploaded book should have no video. Its features: ${features.join(", ")}`,
        ).not.toContain("video");
        expect(
            signLanguageFeatures(features),
            `A book with no video should not be marked as a sign language book, so Bloom Library shows no Sign Language icon for it. Its features: ${features.join(", ")}`,
        ).toEqual([]);
    });
});
