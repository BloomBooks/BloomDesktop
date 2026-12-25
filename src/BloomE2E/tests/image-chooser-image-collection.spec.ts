// Choosing pictures from an image collection on this computer, such as Art of Reading, in the
// Image Chooser, and keeping a person's own Pixabay key from one run of Bloom to the next.
//
// Automates the part of the manual test "Image Chooser" (Test Case ID 801) that needs neither a
// real Art of Reading install nor a live web search. image-chooser-open-and-close.spec.ts covers
// the case's steps that open and close the chooser.
//
// The test installs a small stand-in for Art of Reading where only its own Bloom looks
// (helpers/imageCollections.ts): two line-art pictures, with English and French keywords, an
// illustrator for each, and the installer's license file, which names SIL International and a
// Creative Commons license. It then searches the collection in English and puts the picture that
// it finds on the front cover, checks the picture's copyright, illustrator and license, and that
// the cover's colour shows through the picture's white. It searches again in French and puts the
// other picture there. Last, it enters a Pixabay key, starts Bloom again, and checks that the
// Image Chooser still has the key.
//
// No step reaches Pixabay or Bloom's gateway to it: the test answers each of their searches with
// no pictures, so the made-up key is never sent anywhere.

import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import {
    editablePageFrame,
    editBook,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { clickCanvasElementMenuItem } from "../helpers/canvasElements";
import {
    chooseImageChooserSearchLanguage,
    chooseImageChooserSource,
    closeImageChooser,
    pixabayApiKeyField,
    readChooserDetailLine,
    readCollectionSearchResults,
    searchImageChooser,
    selectCollectionSearchResult,
    useImageInImageChooser,
    waitForImageChooser,
} from "../helpers/imageChooser";
import {
    creativeCommonsUrl,
    installImageCollection,
    makeImageCollectionsMachine,
    type IImageCollection,
} from "../helpers/imageCollections";
import {
    FIRST_IMAGE,
    getImagePlacement,
    selectFirstPictureBox,
} from "../helpers/images";
import {
    describeRgba,
    isRgbaClose,
    kOpaqueBlack,
    makeBlackSquareOnWhitePng,
    readBackgroundColor,
    readPaintedPictureColors,
    type IPicturePoint,
} from "../helpers/paintedPixels";
import { setUiStateViaApi } from "../helpers/uiLanguage";

test.use({
    collectionSpec: { name: "image-chooser-collection", languages: ["en"] },
});

/** The "Choose image from your computer..." command on a picture's menu, by its localization id. */
const kChooseImageCommand = "EditTab.Image.ChooseImage";

const kCollectionName = "Test Art of Reading";
const kGrantor = "SIL International";
const kLicense = "by-nd/3.0";

/** A made-up key, which the test never lets leave this computer. */
const kPixabayKey = "tc801-made-up-pixabay-key-0123456789";

// Points well inside a black-square-on-white picture's white margin, and its black middle.
const WHITE_POINTS: IPicturePoint[] = [
    { name: "top left", x: 0.12, y: 0.12 },
    { name: "top right", x: 0.88, y: 0.12 },
    { name: "bottom left", x: 0.12, y: 0.88 },
    { name: "bottom right", x: 0.88, y: 0.88 },
];
const BLACK_POINT: IPicturePoint = { name: "centre", x: 0.5, y: 0.5 };

/** How far a channel of a pixel may be from the colour expected there. */
const CHANNEL_TOLERANCE = 8;

/**
 * Answer every search of Pixabay, direct or through Bloom's gateway, with no pictures, so that
 * nothing the test does reaches the web, and the made-up key goes nowhere.
 */
async function answerPixabaySearchesWithNothing(page: Page): Promise<void> {
    const nothing = {
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ total: 0, totalHits: 0, hits: [] }),
    };
    await page.route("https://pixabay.com/api/**", (route) =>
        route.fulfill(nothing),
    );
    await page.route("**/bloom/api/gateway/**", (route) =>
        route.fulfill(nothing),
    );
}

/** Open the Image Chooser on the first picture of the page being edited, by the picture's menu. */
async function openImageChooserOnFirstPicture(page: Page) {
    await selectFirstPictureBox(page);
    await clickCanvasElementMenuItem(page, kChooseImageCommand);
    return waitForImageChooser(page);
}

/** The credits, illustrator and license that the page records for its first picture. */
async function readPictureCredits(page: Page) {
    const img = editablePageFrame(page).locator(FIRST_IMAGE).first();
    return {
        copyright: (await img.getAttribute("data-copyright")) ?? "",
        creator: (await img.getAttribute("data-creator")) ?? "",
        license: (await img.getAttribute("data-license")) ?? "",
    };
}

test("a picture found in an image collection on this computer, in English or in French, goes on the page with its copyright, and a Pixabay key outlasts a restart [Test Case ID 801]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));

    // Beside the collection, not in the test's deep output folder: Bloom refuses paths that are
    // too long (see makeDownloadProfile's callers).
    const machine = makeImageCollectionsMachine(
        Path.join(Path.dirname(bloomApp.collectionDir), "tc801-machine"),
    );
    // Each search's word is also a keyword of the other picture in the other language: the dog
    // has "chat" in English, and the cat has "dog" in French. So a search that ignored the chosen
    // language would find both pictures.
    const collection: IImageCollection = {
        name: kCollectionName,
        languages: ["en", "fr"],
        grantor: kGrantor,
        ccLicense: kLicense,
        pictures: [
            {
                sourceFile: Path.join(
                    Path.dirname(bloomApp.collectionDir),
                    "tc801 dog.png",
                ),
                fileName: "tc801dog.png",
                subfolder: "Animals",
                artist: "Test Artist One",
                keywords: {
                    en: ["dog", "animal", "chat"],
                    fr: ["chien", "animal"],
                },
            },
            {
                sourceFile: Path.join(
                    Path.dirname(bloomApp.collectionDir),
                    "tc801 cat.png",
                ),
                fileName: "tc801cat.png",
                subfolder: "Animals",
                artist: "Test Artist Two",
                keywords: {
                    en: ["cat", "animal"],
                    fr: ["chat", "animal", "dog"],
                },
            },
        ],
    };
    const [dog, cat] = collection.pictures;
    const dogFile = `${dog.subfolder}/${dog.fileName}`;
    const catFile = `${cat.subfolder}/${cat.fileName}`;

    let page = bloomApp.page;
    let bookFolder = "";

    await step(
        "Install a small image collection where only this test's Bloom looks, and start Bloom with it",
        async () => {
            await makeBlackSquareOnWhitePng(page, dog.sourceFile, 240);
            await makeBlackSquareOnWhitePng(page, cat.sourceFile, 180);
            installImageCollection(machine.collectionsFolder, collection);
            page = await bloomApp.restart(undefined, {
                environment: machine.environment,
            });
            await setUiStateViaApi(bloomApp, "en", false);
            page = bloomApp.page;
            await answerPixabaySearchesWithNothing(page);
        },
    );

    await step("Make a book and go to its front cover", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        const cover = (await getPages(page))[0];
        await goToPage(page, cover.id);
    });

    await step(
        'Search the collection in English for "dog", and use the picture it finds',
        async () => {
            const chooser = await openImageChooserOnFirstPicture(page);
            await chooseImageChooserSource(chooser, kCollectionName);
            await chooseImageChooserSearchLanguage(page, chooser, "English");
            await searchImageChooser(chooser, "dog");
            expect(
                await readCollectionSearchResults(chooser, 1),
                'An English search for "dog" should find only the dog picture.',
            ).toEqual([dogFile]);
            await selectCollectionSearchResult(chooser, dogFile);
            expect(
                await readChooserDetailLine(chooser, "Copyright"),
                "The Image Chooser should give the collection's grantor as the picture's copyright.",
            ).toBe(kGrantor);
            expect(
                await readChooserDetailLine(
                    chooser,
                    "Illustrator/Photographer",
                ),
                "The Image Chooser should give the illustrator that index.txt names.",
            ).toBe(dog.artist);
            await useImageInImageChooser(chooser);
            await expect
                .poll(async () => (await getImagePlacement(page)).fileName, {
                    timeout: slowed(30000),
                    message: "The cover never showed the dog picture.",
                })
                .toBe(dog.fileName);
        },
    );

    await step(
        "Check the picture's copyright, illustrator and license",
        async () => {
            const credits = await readPictureCredits(page);
            expect(
                credits.copyright,
                "The picture's copyright should be the collection's grantor.",
            ).toBe(kGrantor);
            expect(
                credits.creator,
                "The picture's illustrator should be the one that index.txt names.",
            ).toBe(dog.artist);
            expect(
                credits.license,
                `The picture's license should be the collection's, ${creativeCommonsUrl(kLicense)}.`,
            ).toMatch(/cc-by-nd/i);
        },
    );

    await step(
        "Check that the cover's colour shows through the picture's white",
        async () => {
            const cover = editablePageFrame(page)
                .locator(".bloom-page.coverColor")
                .first();
            const coverColor = await readBackgroundColor(cover);
            // Sanity check: on a white cover the picture's white would look the same whether or
            // not Bloom made it transparent.
            expect(
                Math.min(coverColor.r, coverColor.g, coverColor.b),
                `the cover should be coloured, but its background is ${describeRgba(coverColor)}`,
            ).toBeLessThan(240);
            const painted = await readPaintedPictureColors(
                page,
                cover.locator(FIRST_IMAGE).first(),
                [...WHITE_POINTS, BLACK_POINT],
            );
            for (const [index, point] of WHITE_POINTS.entries()) {
                expect(
                    isRgbaClose(painted[index], coverColor, CHANNEL_TOLERANCE),
                    `at its ${point.name}, the cover picture should show the cover's colour ` +
                        `${describeRgba(coverColor)} through its white, but shows ${describeRgba(painted[index])}`,
                ).toBe(true);
            }
            const centre = painted[WHITE_POINTS.length];
            expect(
                isRgbaClose(centre, kOpaqueBlack, CHANNEL_TOLERANCE),
                `at its ${BLACK_POINT.name}, the cover picture should be black, but is ${describeRgba(centre)}`,
            ).toBe(true);
        },
    );

    await step(
        'Search the collection in French for "chat", and use the picture it finds',
        async () => {
            const chooser = await openImageChooserOnFirstPicture(page);
            await chooseImageChooserSource(chooser, kCollectionName);
            await chooseImageChooserSearchLanguage(page, chooser, "French");
            await searchImageChooser(chooser, "chat");
            expect(
                await readCollectionSearchResults(chooser, 1),
                'A French search for "chat" should find only the cat picture.',
            ).toEqual([catFile]);
            await selectCollectionSearchResult(chooser, catFile);
            await useImageInImageChooser(chooser);
            await expect
                .poll(async () => (await getImagePlacement(page)).fileName, {
                    timeout: slowed(30000),
                    message: "The cover never showed the cat picture.",
                })
                .toBe(cat.fileName);
            const credits = await readPictureCredits(page);
            expect(
                credits.creator,
                "The cat picture's illustrator should be the one that index.txt names.",
            ).toBe(cat.artist);
            expect(
                credits.copyright,
                "The cat picture's copyright should be the collection's grantor.",
            ).toBe(kGrantor);
        },
    );

    await step("Enter a Pixabay key of the person's own", async () => {
        const chooser = await openImageChooserOnFirstPicture(page);
        await chooseImageChooserSource(chooser, "Pixabay");
        const field = await pixabayApiKeyField(chooser);
        await expect(
            field,
            "test setup: this Bloom's profile should start with no Pixabay key",
        ).toHaveValue("");
        await field.fill(kPixabayKey);
        // The field saves the key when it loses focus.
        await field.press("Tab");
        await expect
            .poll(
                async () =>
                    (
                        await apiGetJson<{ pixabay?: string }>(
                            page,
                            "serviceKeys/keys?prefix=imageGallery.",
                        )
                    ).pixabay ?? "",
                {
                    timeout: slowed(15000),
                    message: "Bloom never stored the Pixabay key.",
                },
            )
            .toBe(kPixabayKey);
        await closeImageChooser(page, chooser, "Cancel");
    });

    await step(
        "Start Bloom again, and check that the Image Chooser still has the Pixabay key",
        async () => {
            page = await bloomApp.restart(undefined, {
                environment: machine.environment,
            });
            await answerPixabaySearchesWithNothing(page);
            await editBook(page, bookFolder);
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            const chooser = await openImageChooserOnFirstPicture(page);
            await chooseImageChooserSource(chooser, "Pixabay");
            const field = await pixabayApiKeyField(chooser);
            await expect(
                field,
                "After Bloom started again, the Image Chooser lost the Pixabay key.",
            ).toHaveValue(kPixabayKey, { timeout: slowed(15000) });
            await closeImageChooser(page, chooser, "Cancel");
        },
    );
});
