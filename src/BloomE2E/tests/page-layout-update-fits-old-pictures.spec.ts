// The page layout update (BookProcessor.ProcessBook, which the Publish tools run on a book that an
// older Bloom saved) must fit each picture to the frame that it is in when the update saves the
// page, so that a second update finds nothing to change (BL-17640).
//
// A book that Bloom 6.1 or older saved has its pictures as plain img elements in their
// bloom-canvases. The update converts each into a background canvas element, fitted to its
// bloom-canvas once the picture has loaded, and then takes the old img out. Two things moved a
// frame after its picture was fitted:
//  - On a landscape "Choose Image from Word" game page the three picture buttons share a row, and
//    each is as wide as its content needs, so taking one old img out made the other frames change
//    size. The pictures fitted before that were saved off centre and cut off.
//  - The Edit tab gives the cover's title the padding its descenders need about a second after the
//    cover opens, which leaves the cover's picture less room (BL-17504). The update saved the cover
//    before that padding, so the cover's picture was saved fitted to more room than it has.
// The second update fitted both again, so a book updated once and a book updated twice differed.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPageAndGetId,
    editablePageFrame,
    editBook,
    getPages,
    goToPage,
    makeBookFromTemplate,
    retitleBook,
} from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import { chooseChoicePictures } from "../helpers/choiceActivities";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { pictureCanvas } from "../helpers/imagePasting";
import { chooseImageFile } from "../helpers/images";
import {
    makeBookLookOlder,
    waitForPageLayoutUpdateRecorded,
} from "../helpers/pageLayoutUpdate";
import { setPageSize } from "../helpers/pageSize";
import { openPublishDestinationScreen } from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";

test.use({
    collectionSpec: {
        name: "page-layout-update-fits-old-pictures",
        languages: ["en"],
        // The game pages need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);
const BIRD = Path.join(IMAGES, "bird.png");
const SQUARE = Path.join(IMAGES, "blue-square.png");
const HOUSE = Path.join(IMAGES, "house-landscape.png");

// The four pictures of the book: the cover's and the game's three.
const kPictureCount = 4;

/**
 * Give the saved book's pictures the markup of Bloom 6.1 and older, an img straight in the
 * bloom-canvas, and take out what the Edit tab worked out for them and for the title's descenders,
 * so that the next page layout update has to work all of it out again. Also make the book need
 * that update. Only while Bloom is stopped (see bloomApp.restart).
 */
function makePicturesLookOlder(bookFolder: string): void {
    makeBookLookOlder(bookFolder);
    const path = bookHtmlPath(bookFolder);
    let converted = 0;
    const html = fs
        .readFileSync(path, "utf8")
        .replace(
            /<div\b[^>]*\bclass="[^"]*\bbloom-backgroundImage\b[^"]*"[^>]*>\s*<div\b[^>]*\bclass="[^"]*\bbloom-imageContainer\b[^"]*"[^>]*>\s*(<img\b[^>]*>)\s*<\/div>\s*<\/div>/g,
            (_whole, img: string) => {
                converted++;
                return img;
            },
        )
        .replace(/ bloom-has-canvas-element\b/g, "")
        .replace(/\s*\bdata-imgsizebasedon="[^"]*"/g, "")
        .replace(/padding-bottom:\s*[\d.]+px;?\s*/g, "");
    if (converted !== kPictureCount)
        throw new Error(
            `test setup: expected to give ${kPictureCount} pictures the old markup, but found ${converted}.`,
        );
    fs.writeFileSync(path, html, "utf8");
}

interface IPictureFit {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** Where the saved book puts each background picture, in the order of the book. */
function readPictureFits(bookFolder: string): IPictureFit[] {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const tags =
        html.match(
            /<div\b[^>]*\bclass="[^"]*\bbloom-backgroundImage\b[^"]*"[^>]*>/g,
        ) ?? [];
    return tags.map((tag) => {
        const style = /\bstyle="([^"]*)"/.exec(tag)?.[1] ?? "";
        const px = (name: string) =>
            Number(
                new RegExp(`(?:^|;)\\s*${name}:\\s*(-?[\\d.]+)px`).exec(
                    style,
                )?.[1],
            );
        return {
            left: px("left"),
            top: px("top"),
            width: px("width"),
            height: px("height"),
        };
    });
}

/**
 * Have PDF & Print bring the book's pages up to date, as it does for a book that an older Bloom
 * saved, and return where the saved book then puts each picture.
 */
async function updateBookAndReadPictureFits(
    page: Page,
    bookFolder: string,
): Promise<IPictureFit[]> {
    await selectBook(page, bookFolder);
    await openPublishDestinationScreen(page, "PDF & Print");
    await waitForPageLayoutUpdateRecorded(bookFolder);
    return readPictureFits(bookFolder);
}

test("a second page layout update moves no picture that the first converted from old markup (BL-17640)", async ({
    page: firstPage,
    bloomApp,
}) => {
    test.setTimeout(slowed(900000));
    let page = firstPage;
    await makeBookFromTemplate(page, "Basic Book");
    const gamePageId = await addPageAndGetId(page, "Choose Image from Word");
    await goToPage(page, gamePageId);
    await chooseChoicePictures(page, { correct: HOUSE, wrong: [BIRD, SQUARE] });
    // On a landscape page the game's picture buttons share a row.
    await setPageSize(page, "A5Landscape");
    // A title with descenders gets padding below it, which takes room from the cover's picture.
    const bookFolder = await retitleBook(page, "en", "Gypsy pygmy jumping");
    await goToPage(page, (await getPages(page))[0].id);
    await chooseImageFile(page, HOUSE, pictureCanvas(page));
    // Leaving the cover saves the book.
    await goToPage(page, gamePageId);
    // Bloom reopens the book that was being edited when it quit, and the Edit tab would convert
    // its pictures itself, so leave the Edit tab first.
    await switchTab(page, "collection");

    page = await bloomApp.restart(() => makePicturesLookOlder(bookFolder));
    const afterFirstUpdate = await updateBookAndReadPictureFits(
        page,
        bookFolder,
    );
    expect(
        afterFirstUpdate.length,
        "The first page layout update should have converted every picture.",
    ).toBe(kPictureCount);

    await switchTab(page, "collection");
    page = await bloomApp.restart(() => makeBookLookOlder(bookFolder));
    const afterSecondUpdate = await updateBookAndReadPictureFits(
        page,
        bookFolder,
    );

    // Within the half pixel that the browser's rounding of what Bloom wrote can explain.
    const moved = afterSecondUpdate.filter((second, i) => {
        const first = afterFirstUpdate[i];
        return (["left", "top", "width", "height"] as const).some(
            (key) => !(Math.abs(second[key] - first[key]) <= 0.5),
        );
    });
    expect(
        moved,
        `The second page layout update moved pictures that the first had fitted. After the first: ${JSON.stringify(afterFirstUpdate)}; after the second: ${JSON.stringify(afterSecondUpdate)}`,
    ).toEqual([]);

    // The Edit tab pads the title a moment after the cover opens, and fits the cover's picture
    // again if that changes its room. The update should have saved the cover as the Edit tab
    // makes it, so that showing it there changes nothing.
    await editBook(page, bookFolder);
    await goToPage(page, (await getPages(page))[0].id);
    const cover = editablePageFrame(page).locator(
        ".bloom-page.outsideFrontCover",
    );
    const title = cover.locator('[data-book="bookTitle"][lang="en"]');
    await expect
        .poll(
            () =>
                title.evaluate(
                    (box) => (box as HTMLElement).style.paddingBottom,
                ),
            {
                message:
                    "test setup: the Edit tab should give this title, which has descenders, padding below it",
                timeout: slowed(15000),
            },
        )
        .not.toBe("");
    const coverPicture = cover.locator(".bloom-backgroundImage").first();
    const coverPictureInEditTab = () =>
        coverPicture.evaluate((element) => {
            const style = (element as HTMLElement).style;
            return {
                left: parseFloat(style.left),
                top: parseFloat(style.top),
                width: parseFloat(style.width),
                height: parseFloat(style.height),
            };
        });
    const savedCoverPicture = afterSecondUpdate[0];
    await expect
        .poll(
            async () => {
                const shown = await coverPictureInEditTab();
                return (["left", "top", "width", "height"] as const).every(
                    (key) =>
                        Math.abs(shown[key] - savedCoverPicture[key]) <= 0.5,
                )
                    ? "where the update put it"
                    : JSON.stringify(shown);
            },
            {
                message: `The Edit tab fitted the cover's picture again once it padded the title, so the update saved it somewhere else: ${JSON.stringify(savedCoverPicture)}`,
                timeout: slowed(5000),
            },
        )
        .toBe("where the update put it");
});
