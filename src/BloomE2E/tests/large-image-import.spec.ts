// A picture far larger than any book needs goes into the book through the Image Chooser without
// running Bloom out of memory, and the book keeps it shrunk to the largest size Bloom keeps:
// 3840 pixels on its long side and 2800 on its short side, whichever limit the picture's shape
// reaches first (ImageUtils.MaxLength, MaxBreadth, GetDesiredImageSize). Bloom shrinks it with
// GraphicsMagick as it copies it into the book (ImageUtils.ProcessAndSaveImageIntoFolder,
// TryResizeImageWithGraphicsMagick). Before that, the Image Chooser previews it from a smaller
// stand-in, and its "Dimensions" line gives the size of the file that was chosen
// (ImageGalleryApi's imageGallery/pickLocalImageFile and localFilePreview).
//
// Automates the manual test "Large Image Import" (Test Case ID 286).
//
// The manual case imports two very large photos of the Starry Night from the team's drive, and
// then several more from its "Should be auto-shrunk" folder. The test makes its own photo-like
// JPEGs (makeJpegFile): two in the Starry Night's proportions, which shrink to 2800 pixels high,
// and four more of other shapes, so that each way the limits can bind is covered: a tall narrow
// one and a low wide one (the long side reaches 3840), a square one, and a portrait one shaped
// like a page (the short side reaches 2800). Each goes on a page of its own through the Image
// Chooser, the way a person adds it. For the two large ones the test checks, before clicking "Use
// this image", that the dialog previews them from a stand-in in their proportions and gives their
// size on its "Dimensions" line. For every one it checks that the page
// shows the picture and that the file in the book's folder is shrunk to fit the limits, keeping
// its proportions. That Bloom reports no problem (an out-of-memory error among them) is checked by
// the suite itself, which fails a test when Bloom shows a problem.

import * as Path from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import { readChooserPictureDetails } from "../helpers/imageChooser";
import {
    chooseImageFileInChooser,
    type IPixelSize,
    makeJpegFile,
    readImageFileSize,
} from "../helpers/images";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "large-image-import", languages: ["en"] },
});

const BOOK_TITLE = "TC286 Large Images";

/** The largest picture Bloom keeps in a book: ImageUtils.MaxLength and MaxBreadth. */
const MAX_LONG_SIDE = 3840;
const MAX_SHORT_SIDE = 2800;

/**
 * The longest side of the stand-in the Image Chooser previews a picture from when the picture has
 * more than 40 megapixels, as every picture the test checks the dialog for does
 * (ImageGalleryApi.kPreviewMaxDimension, kMaxPreviewPixels).
 */
const MAX_PREVIEW_SIDE = 1600;

interface ILargePicture {
    /** Says which picture it is, in the file's name and in messages. */
    name: string;
    width: number;
    height: number;
    /** Which of Bloom's limits the picture's shape reaches first as it is shrunk. */
    limitedBy: "long side" | "short side";
    /** Whether the test checks what the Image Chooser shows about it before using it. */
    checkChooser: boolean;
}

// The first two have the Starry Night's proportions (about 1.26 to 1), so like the photos in the
// manual case they shrink to 2800 pixels high and about 3535 wide.
const PICTURES: ILargePicture[] = [
    {
        name: "starry landscape large",
        width: 12000,
        height: 9502,
        limitedBy: "short side",
        checkChooser: true,
    },
    {
        name: "starry landscape",
        width: 9000,
        height: 7127,
        limitedBy: "short side",
        checkChooser: true,
    },
    {
        name: "tall narrow",
        width: 2400,
        height: 9000,
        limitedBy: "long side",
        checkChooser: false,
    },
    {
        name: "low wide",
        width: 10000,
        height: 2000,
        limitedBy: "long side",
        checkChooser: false,
    },
    {
        name: "square",
        width: 5000,
        height: 5000,
        limitedBy: "short side",
        checkChooser: false,
    },
    {
        name: "page-shaped portrait",
        width: 3600,
        height: 4500,
        limitedBy: "short side",
        checkChooser: false,
    },
];

/**
 * Check that `saved`, the size of the file the book holds for `picture`, is the picture shrunk to
 * Bloom's limits: within both, at the limit its shape reaches first, and in its own proportions.
 *
 * Each of the last two holds to within a pixel. Bloom asks GraphicsMagick for a box whose other
 * side it has rounded down (GetDesiredImageSize), and GraphicsMagick fits the picture inside that
 * box, so the side at the limit can come out a pixel short of it: 9000 × 7127 is asked for at
 * 3535 × 2800 and comes out 3535 × 2799.
 */
function expectShrunkToLimits(picture: ILargePicture, saved: IPixelSize): void {
    const what = `${picture.name} (${picture.width} × ${picture.height})`;
    const savedLong = Math.max(saved.width, saved.height);
    const savedShort = Math.min(saved.width, saved.height);
    expect(
        savedLong,
        `${what} should be kept at most ${MAX_LONG_SIDE} pixels on its long side, but the book has it at ${saved.width} × ${saved.height}`,
    ).toBeLessThanOrEqual(MAX_LONG_SIDE);
    expect(
        savedShort,
        `${what} should be kept at most ${MAX_SHORT_SIDE} pixels on its short side, but the book has it at ${saved.width} × ${saved.height}`,
    ).toBeLessThanOrEqual(MAX_SHORT_SIDE);
    if (picture.limitedBy === "long side")
        expect(
            savedLong,
            `${what} should be shrunk until its long side is ${MAX_LONG_SIDE} pixels, but the book has it at ${saved.width} × ${saved.height}`,
        ).toBeGreaterThanOrEqual(MAX_LONG_SIDE - 1);
    else
        expect(
            savedShort,
            `${what} should be shrunk until its short side is ${MAX_SHORT_SIDE} pixels, but the book has it at ${saved.width} × ${saved.height}`,
        ).toBeGreaterThanOrEqual(MAX_SHORT_SIDE - 1);
    const scale = saved.width / picture.width;
    expect(
        Math.abs(saved.height - picture.height * scale),
        `${what} should keep its proportions, but the book has it at ${saved.width} × ${saved.height}`,
    ).toBeLessThanOrEqual(1);
}

test("very large pictures chosen in the Image Chooser go into the book shrunk to Bloom's largest size [Test Case ID 286]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(900000));
    // The Image Chooser's helpers find its buttons and lines by their English labels, and a fresh
    // Bloom takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const pictureFiles = new Map<ILargePicture, string>();
    await step("Make the large pictures", async () => {
        for (const picture of PICTURES) {
            const filePath = testInfo.outputPath(`tc286 ${picture.name}.jpg`);
            await makeJpegFile(page, filePath, picture.width, picture.height);
            pictureFiles.set(picture, filePath);
        }
    });

    await step("Make a book", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        const cover = (await getPages(page))[0];
        await goToPage(page, cover.id);
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
    });

    const savedNames = new Map<ILargePicture, string>();
    for (const picture of PICTURES) {
        await step(
            `Add the ${picture.name} picture on a new page with the Image Chooser`,
            async () => {
                const pageId = await addPageAndGetId(
                    page,
                    "Basic Text & Image",
                );
                await goToPage(page, pageId);
                const checkChooser = async (chooser: Locator) => {
                    const details = await readChooserPictureDetails(chooser);
                    expect(
                        details.dimensions,
                        `the Image Chooser should give the size of the ${picture.name} picture`,
                    ).toBe(`${picture.width} × ${picture.height}`);
                    expect(
                        details.previewWidth,
                        `the Image Chooser should show a preview of the ${picture.name} picture`,
                    ).toBeGreaterThan(0);
                    expect(
                        Math.abs(
                            details.previewHeight -
                                (details.previewWidth * picture.height) /
                                    picture.width,
                        ),
                        `the Image Chooser's preview of the ${picture.name} picture should have its proportions, but is ${details.previewWidth} × ${details.previewHeight}`,
                    ).toBeLessThanOrEqual(1);
                    expect(
                        Math.max(details.previewWidth, details.previewHeight),
                        `the Image Chooser should preview the ${picture.name} picture from a stand-in at most ${MAX_PREVIEW_SIDE} pixels long, not from the file itself, but its preview is ${details.previewWidth} × ${details.previewHeight}`,
                    ).toBeLessThanOrEqual(MAX_PREVIEW_SIDE);
                };
                // chooseImageFileInChooser waits until the page shows the picture it put there.
                savedNames.set(
                    picture,
                    await chooseImageFileInChooser(
                        page,
                        pictureFiles.get(picture)!,
                        picture.checkChooser ? checkChooser : undefined,
                    ),
                );
            },
        );
    }

    await step(
        "Check that the book keeps each picture shrunk to Bloom's largest size",
        async () => {
            // Leaving the page saves the book; Bloom renamed its folder to match its title then.
            await reloadPageBeingEdited(page);
            const bookFolder = await findBookFolder(page, BOOK_TITLE);
            for (const picture of PICTURES) {
                const saved = readImageFileSize(
                    Path.join(bookFolder, savedNames.get(picture)!),
                );
                expectShrunkToLimits(picture, saved);
            }
        },
    );
});
