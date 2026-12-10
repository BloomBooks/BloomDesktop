// The thumbnail that the harvester makes for a book on Bloom Library is of the front cover's picture
// alone, at the picture's own shape, unless the book has a custom-thumbnail-256.png, which is then
// the thumbnail. Automates the manual test "Harvested Book Thumbnail" (Test Case ID 141).
//
// The test makes a book whose cover has a title and a picture of one colour that is twice as wide as
// it is tall, uploads it to dev.bloomlibrary.org for real, waits for the sandbox's harvester to
// finish with it, and reads the thumbnail that Bloom Library shows (the harvester's
// thumbnails/thumbnail-256.png; see thumbnailUrlBloomLibraryShows). Every point of the thumbnail
// must be the picture's colour, so that nothing of the title or the cover colour is in it, and its
// width must be twice its height, the picture's shape and not the cover page's. Then the test puts a
// 256 by 256 custom-thumbnail-256.png of another colour in the book's folder (BookThumbNailer's
// GenerateCoverImageOfRequestedMaxSize uses that file when it is there), uploads the book again,
// waits for the harvester to finish with that upload, and checks that the thumbnail is now that
// picture: 256 by 256 and every point of its colour.
//
// Like the other real-upload tests, it signs in to the sandbox as the shared test account, so its
// book's title has a prefix of its own, and it deletes only books with that prefix (see
// findBooksUploadedBy). Each run's title is unique, and a run clears away only this test's books
// that are an hour old, so that two runs at once leave each other's book alone. The account's
// password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test skips locally and
// fails on CI.

import * as Path from "path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile } from "../helpers/images";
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
    fetchSandboxFile,
    findBooksUploadedBy,
    thumbnailUrlBloomLibraryShows,
    type IBloomLibraryLogin,
    type IBookOnServer,
} from "../helpers/bloomLibraryServer";
import {
    describeRgba,
    isRgbaClose,
    makeSolidColorPng,
    pixelOf,
    readEncodedImagePixels,
    type IDecodedPicture,
    type IRgba,
} from "../helpers/paintedPixels";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "upload-harvested-thumbnail",
        languages: ["en"],
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Harvested Thumbnail";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;
// How long the sandbox's harvester may take to finish with an upload.
const HARVEST_TIMEOUT_MS = slowed(900000);

// The cover picture: one colour, which neither the cover colour nor the title's text has, and twice
// as wide as it is tall, a shape that no cover page has.
const COVER_PICTURE_COLOR: IRgba = { r: 255, g: 0, b: 255, a: 255 };
const COVER_PICTURE_WIDTH = 600;
const COVER_PICTURE_HEIGHT = 300;
// The custom thumbnail: the size BookThumbNailer asks for, and a colour of its own.
const CUSTOM_THUMBNAIL_FILE = "custom-thumbnail-256.png";
const CUSTOM_THUMBNAIL_SIZE = 256;
const CUSTOM_THUMBNAIL_COLOR: IRgba = { r: 0, g: 160, b: 0, a: 255 };
// How far a thumbnail's pixel may be from a picture's colour and still count as that colour:
// shrinking the picture and compressing it moves the colour a little.
const COLOR_TOLERANCE = 40;
// How far the thumbnail's width over its height may be from the picture's: shrinking the picture
// rounds each side to whole pixels.
const ASPECT_RATIO_TOLERANCE = 0.05;
// The points of the thumbnail the test reads: a 16 by 16 grid over the whole of it, each in the
// middle of its cell, so that no point is on the thumbnail's edge.
const GRID_SIZE = 16;

let login: IBloomLibraryLogin | undefined;

/**
 * Wait until the harvester has finished with the book's latest upload, and return the book's record
 * then. `previousHarvestStartedAt` is when the harvest of the upload before it started, so that the
 * record left "Done" by that one does not count; undefined for the first upload.
 */
async function waitForHarvest(
    previousHarvestStartedAt: string | undefined,
): Promise<IBookOnServer> {
    let record: IBookOnServer | undefined;
    let state = "no record yet";
    // A lookup that throws ends the poll at once, and its own error, with the sandbox's answer, is
    // what the test reports.
    let lookupFailed = false;
    try {
        await expect
            .poll(
                async () => {
                    let books: IBookOnServer[];
                    try {
                        books = await findBooksUploadedBy(login!, BOOK_TITLE);
                    } catch (error) {
                        lookupFailed = true;
                        throw error;
                    }
                    if (books.length !== 1) {
                        state = `${books.length} records titled "${BOOK_TITLE}"`;
                        return false;
                    }
                    record = books[0];
                    state = `harvestState ${record.harvestState}, harvestStartedAt ${record.harvestStartedAt}`;
                    return (
                        record.harvestState === "Done" &&
                        record.harvestStartedAt !== undefined &&
                        record.harvestStartedAt !== previousHarvestStartedAt
                    );
                },
                { timeout: HARVEST_TIMEOUT_MS, intervals: [10000] },
            )
            .toBe(true);
    } catch (error) {
        if (lookupFailed) throw error;
        // The poll timed out. A message given to the poll itself would be fixed before the first
        // poll; this one says what the last poll saw.
        throw new Error(
            `The sandbox's harvester never finished with the upload of "${BOOK_TITLE}"; has it stopped? Last seen: ${state}`,
        );
    }
    return record!;
}

/** A thumbnail that Bloom Library shows: its address and every pixel. */
interface IThumbnail {
    url: string;
    picture: IDecodedPicture;
}

/** The thumbnail that Bloom Library shows for the book. */
async function readThumbnailBloomLibraryShows(
    page: Page,
    record: IBookOnServer,
): Promise<IThumbnail> {
    const url = thumbnailUrlBloomLibraryShows(record);
    const picture = await readEncodedImagePixels(
        page,
        await fetchSandboxFile(url),
    );
    return { url, picture };
}

/**
 * Check that every point of a 16 by 16 grid over the thumbnail is `color`. `what` names the picture
 * of that colour, for the message.
 */
function expectEveryPointIs(
    thumbnail: IThumbnail,
    color: IRgba,
    what: string,
    when: string,
): void {
    const { url, picture } = thumbnail;
    const offColorPoints: string[] = [];
    for (let row = 0; row < GRID_SIZE; row++) {
        for (let column = 0; column < GRID_SIZE; column++) {
            const x = Math.floor(((column + 0.5) / GRID_SIZE) * picture.width);
            const y = Math.floor(((row + 0.5) / GRID_SIZE) * picture.height);
            const seen = pixelOf(picture, x, y);
            if (!isRgbaClose(seen, color, COLOR_TOLERANCE))
                offColorPoints.push(`(${x}, ${y}) ${describeRgba(seen)}`);
        }
    }
    expect(
        offColorPoints,
        `${when}, every point of Bloom Library's thumbnail (${url}, ${picture.width} by ` +
            `${picture.height}) should be ${what}, ${describeRgba(color)}; these points are not.`,
    ).toEqual([]);
}

test.describe("the thumbnail of a harvested book on dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("is the cover picture alone, at its shape, or the book's custom thumbnail [Test Case ID 141]", async ({
        page,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads, each with a harvest to wait for.
        test.setTimeout(2 * HARVEST_TIMEOUT_MS + slowed(600000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // ---- A book with a title and a wide one-colour cover picture, uploaded ---------------------
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
        const coverPicture = test.info().outputPath("cover.png");
        await makeSolidColorPng(
            page,
            coverPicture,
            COVER_PICTURE_WIDTH,
            COVER_PICTURE_HEIGHT,
            COVER_PICTURE_COLOR,
        );
        await goToPage(page, (await getPages(page))[0].id);
        await chooseImageFile(page, coverPicture);
        // Leaving Edit for Publish saves the book.
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await acceptAllAgreements(page);
        await uploadBookForReal(page);
        const firstHarvest = await waitForHarvest(undefined);

        const coverThumbnail = await readThumbnailBloomLibraryShows(
            page,
            firstHarvest,
        );
        const after = "After the first upload";
        // Verify: just the front cover picture, with no title or other cover text.
        expectEveryPointIs(
            coverThumbnail,
            COVER_PICTURE_COLOR,
            "the cover picture",
            after,
        );
        // Verify: the thumbnail's shape is the picture's, not the whole cover's.
        const { width, height } = coverThumbnail.picture;
        expect(
            Math.abs(
                width / height - COVER_PICTURE_WIDTH / COVER_PICTURE_HEIGHT,
            ),
            `${after}, Bloom Library's thumbnail (${coverThumbnail.url}) is ${width} by ${height}; ` +
                `its width over its height should be the cover picture's, ` +
                `${COVER_PICTURE_WIDTH} over ${COVER_PICTURE_HEIGHT}.`,
        ).toBeLessThanOrEqual(ASPECT_RATIO_TOLERANCE);

        // ---- A custom thumbnail added to the book, uploaded again ----------------------------------
        const bookFolder = await findBookFolder(page, BOOK_TITLE);
        await makeSolidColorPng(
            page,
            Path.join(bookFolder, CUSTOM_THUMBNAIL_FILE),
            CUSTOM_THUMBNAIL_SIZE,
            CUSTOM_THUMBNAIL_SIZE,
            CUSTOM_THUMBNAIL_COLOR,
        );
        await switchTab(page, "edit");
        await openPublishToWeb(page);
        await acceptAllAgreements(page);
        await uploadBookForReal(page);
        const secondHarvest = await waitForHarvest(
            firstHarvest.harvestStartedAt,
        );
        expect(
            secondHarvest.objectId,
            "Uploading the book again should update its record on Bloom Library, not replace it with a new one.",
        ).toBe(firstHarvest.objectId);

        const customThumbnail = await readThumbnailBloomLibraryShows(
            page,
            secondHarvest,
        );
        const afterCustom = `After ${CUSTOM_THUMBNAIL_FILE} was added and the book was uploaded again`;
        // Verify: the custom thumbnail is shown instead of a portion of the cover picture.
        expect(
            `${customThumbnail.picture.width} by ${customThumbnail.picture.height}`,
            `${afterCustom}, Bloom Library's thumbnail (${customThumbnail.url}) should be the ` +
                `custom thumbnail's size.`,
        ).toBe(`${CUSTOM_THUMBNAIL_SIZE} by ${CUSTOM_THUMBNAIL_SIZE}`);
        expectEveryPointIs(
            customThumbnail,
            CUSTOM_THUMBNAIL_COLOR,
            "the custom thumbnail",
            afterCustom,
        );
    });
});
