// A book whose picture has a "+" in its file name uploads to Bloom Library, and uploads again.
// Automates the manual test "Image Filename With a Plus Sign Uploads and Reuploads" (Test Case ID
// 709), which came from BL-15096 ("Cannot reupload book when image file has a plus sign (+) in it").
//
// A "+" is where URL encodings disagree: in a query string or a form it stands for a space, in a
// path it is itself. The book's files travel to S3 under their own names, and on a re-upload the
// server copies the files that did not change from the previous upload, so a name that one side
// decodes as a space breaks the copy, not the first upload.
//
// The test makes a book with a picture named "bird+plus.png", uploads it to dev.bloomlibrary.org
// for real, changes the book's text and uploads it again, and checks:
// - Bloom kept the "+" in the picture's file name in the book;
// - both uploads finish without an error, and the first sends the picture;
// - after each upload, the upload's folder on the server holds the picture under its own name, byte
//   for byte the book's copy, so the re-upload (which sends only what changed) had the server copy
//   it correctly.
//
// Like the other real-upload tests, it signs in to the sandbox as the shared test account, gives
// its book a title prefix of its own, and deletes only books with that prefix. The account's
// password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test skips locally and
// fails on CI.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    fetchUploadedBookBytes,
    findBooksUploadedBy,
    getLatestUploadBaseUrl,
    type IBloomLibraryLogin,
    listUploadedBookFiles,
} from "../helpers/bloomLibraryServer";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "upload-image-filename-plus-sign",
        languages: ["en"],
    },
});

const FIXTURES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
);
const PICTURE_SOURCE = Path.join(FIXTURES, "images", "bird.png");
const PICTURE_NAME = "bird+plus.png";

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Plus Sign Picture Upload";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/**
 * Upload the book from Publish: Web, and return which files went up. Leaving Edit for Publish is
 * also what makes Bloom save the page that was being edited.
 */
async function upload(page: Page): Promise<string[]> {
    await openPublishToWeb(page);
    await acceptAllAgreements(page);
    return uploadBookForReal(page);
}

/**
 * Check that the latest upload's folder on the sandbox holds `fileName` at its top level, with the
 * same bytes as `localCopy`, so a name that the upload or the server's copy changed (a "+" turned
 * into a space, say) fails.
 */
async function expectUploadedCopy(
    fileName: string,
    localCopy: string,
    after: string,
): Promise<void> {
    const [onServer] = await findBooksUploadedBy(login!, BOOK_TITLE);
    expect(
        onServer,
        `"${BOOK_TITLE}" is not on the sandbox ${after}.`,
    ).toBeTruthy();
    const baseUrl = await getLatestUploadBaseUrl(onServer);
    const files = await listUploadedBookFiles(baseUrl);
    expect(
        files,
        `${after}, the upload's folder on the sandbox should hold ${fileName}. It holds: ${files.join(", ")}`,
    ).toContain(fileName);
    const uploaded = await fetchUploadedBookBytes(baseUrl, fileName);
    expect(
        uploaded.equals(fs.readFileSync(localCopy)),
        `${after}, the sandbox's ${fileName} (${uploaded.length} bytes) differs from the book's copy.`,
    ).toBe(true);
}

test.describe("uploading a book with a '+' in a picture's file name", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the book uploads, and uploads again [Test Case ID 709]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads, each with a thumbnail and a PDF to make. A healthy run takes about two
        // minutes.
        test.setTimeout(900000);

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // ---- A book with a picture whose name has a "+" -------------------------------------------
        const pictureFile = test.info().outputPath(PICTURE_NAME);
        fs.copyFileSync(PICTURE_SOURCE, pictureFile);

        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);

        await addPage(page, "Just Text");
        const [textPage] = await getContentPages(page);
        await goToPage(page, textPage.id);
        await typeInGroup(page, ".bloom-translationGroup", "en", "Hello.");

        const contentPagesBefore = (await getContentPages(page)).map(
            (p) => p.id,
        );
        await addPage(page, "Just an Image");
        const picturePage = (await getContentPages(page)).find(
            (p) => !contentPagesBefore.includes(p.id),
        )!;
        await goToPage(page, picturePage.id);
        await chooseImageFile(page, pictureFile);
        const picture = (await getImagePlacement(page)).fileName;
        expect(
            picture,
            `Bloom should have kept the "+" in the picture's file name, ${PICTURE_NAME}.`,
        ).toBe(PICTURE_NAME);
        const bookFolder = await findBookFolder(page, BOOK_TITLE);
        const bookCopy = Path.join(bookFolder, picture);
        expect(
            fs.existsSync(bookCopy),
            `The book folder has no ${picture}.`,
        ).toBe(true);
        await goToPage(page, (await getPages(page))[0].id);

        // A copyright, which an upload needs, through Publish: Web's "Click to fix".
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");

        // ---- The first upload ----------------------------------------------------------------------
        const firstUpload = await upload(page);
        expect(
            firstUpload,
            `The first upload should have sent ${picture}. It sent: ${firstUpload.join(", ")}`,
        ).toContain(picture);
        await expectUploadedCopy(picture, bookCopy, "After the first upload");

        // ---- A text change, and the upload again ---------------------------------------------------
        // The picture has not changed, so the re-upload leaves it to the server to copy from the
        // first upload: the step that BL-15096 broke.
        await switchTab(page, "edit");
        await goToPage(page, textPage.id);
        await typeInGroup(
            page,
            ".bloom-translationGroup",
            "en",
            "Hello again.",
        );
        await goToPage(page, picturePage.id);
        await upload(page);
        await expectUploadedCopy(picture, bookCopy, "After the re-upload");
    });
});
