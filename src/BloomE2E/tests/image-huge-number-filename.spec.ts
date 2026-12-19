// A picture whose file name is a number too big for a 32-bit integer goes into a book like any
// other. Bloom gives each picture it adds a name that no file in the book's folder has yet
// (ImageUtils.GetUnusedFilename): it reads the digits at the end of the name as a counter and
// counts up from them. Camera and phone pictures are often named with a long number, which does
// not fit the int that counter is (BL-10307), so such a name keeps all its digits and gets "-1",
// "-2" and so on added instead.
//
// Automates the manual test "Huge Number Image Filename" (Test Case ID 399).
//
// The test adds a PNG named with only a number with the Image Chooser to one page, and the same
// file to a second page, for two numbers: one just past the largest 32-bit integer, and one past
// the largest 64-bit integer. Each time it checks that the page shows the picture, and that the
// book's folder keeps a PNG of it under a name that starts with the whole number. The second
// picture must get a name of its own, so that the first page keeps its picture. Bloom showing a
// problem fails the test on its own: the suite fails any test during which Bloom reports one.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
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
import { chooseImageFileInChooser, getImagePlacement } from "../helpers/images";
import { makeSolidColorPng } from "../helpers/paintedPixels";
import { readPngSize } from "../helpers/screenshot";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "image-huge-number-filename", languages: ["en"] },
});

const PICTURE_SIZE = { width: 300, height: 200 };
const PNG_SIGNATURE = "89504e470d0a1a0a";
/** What an empty picture box shows. */
const PLACEHOLDER = "placeHolder.png";

const HUGE_NUMBERS = [
    // One more than the largest 32-bit integer.
    { label: "past 32 bits", digits: "2147483648" },
    // One more than the largest unsigned 64-bit integer.
    { label: "past 64 bits", digits: "18446744073709551616" },
];

/**
 * Check that the book's folder holds `fileName` as a PNG of the picture's size, and return the
 * names of the folder's files.
 */
function expectBookKeepsPicture(
    bookFolder: string,
    fileName: string,
): string[] {
    const files = fs.readdirSync(bookFolder);
    expect(
        files,
        `the book's folder should hold ${fileName}. Its files: ${files.join(", ")}`,
    ).toContain(fileName);
    const saved = fs.readFileSync(Path.join(bookFolder, fileName));
    expect(
        saved.subarray(0, 8).toString("hex"),
        `${fileName} in the book's folder should be a PNG`,
    ).toBe(PNG_SIGNATURE);
    expect(
        readPngSize(saved),
        `${fileName} in the book's folder should be the picture added, at its size`,
    ).toEqual(PICTURE_SIZE);
    return files;
}

/** The file name the page being edited shows in its first picture box, once it shows a picture. */
async function shownPictureName(page: Page): Promise<string> {
    let fileName = "";
    await expect
        .poll(
            async () => {
                const placement = await getImagePlacement(page);
                fileName = placement.fileName;
                return placement.fileName !== PLACEHOLDER && placement.loaded;
            },
            {
                timeout: slowed(30000),
                message: "the page never showed its picture, loaded",
            },
        )
        .toBe(true);
    return fileName;
}

for (const huge of HUGE_NUMBERS) {
    test(`a picture whose file name is a huge number (${huge.label}) goes into the book, twice under two names [Test Case ID 399]`, async ({
        bloomApp,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(300000));
        // The picture menu's and the Image Chooser's helpers find them by English labels, and a
        // fresh Bloom takes the operating system's UI language.
        await setUiStateViaApi(bloomApp, "en", false);
        const page = bloomApp.page;
        const bookTitle = `TC399 ${huge.label}`;

        const picturePath = testInfo.outputPath(`${huge.digits}.png`);
        await makeSolidColorPng(
            page,
            picturePath,
            PICTURE_SIZE.width,
            PICTURE_SIZE.height,
            { r: 0x3a, g: 0x7b, b: 0xd5, a: 255 },
        );
        expect(
            BigInt(huge.digits) > BigInt(2 ** 31 - 1),
            "test setup: the file name should be a number too big for a 32-bit integer",
        ).toBe(true);

        let firstPageId = "";
        let secondPageId = "";
        await step(
            "Make a book with two pages that have a picture",
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                await goToPage(page, (await getPages(page))[0].id);
                await typeInGroup(page, ".bookTitle", "en", bookTitle);
                firstPageId = await addPageAndGetId(page, "Basic Text & Image");
                secondPageId = await addPageAndGetId(
                    page,
                    "Basic Text & Image",
                );
            },
        );

        let firstName = "";
        await step(
            `Add the picture named ${huge.digits}.png to the first page with the Image Chooser`,
            async () => {
                await goToPage(page, firstPageId);
                firstName = await chooseImageFileInChooser(page, picturePath);
            },
        );

        await step(
            "Check that the book keeps the picture under a name that starts with the number",
            async () => {
                expect(
                    firstName.startsWith(huge.digits) &&
                        firstName.toLowerCase().endsWith(".png"),
                    `the page should show the picture as a .png whose name starts with ${huge.digits}, but shows ${firstName}`,
                ).toBe(true);
                // Leaving the page saves the book; Bloom renames its folder to match its title then.
                await reloadPageBeingEdited(page);
                expect(
                    await shownPictureName(page),
                    "the saved page should show the picture added",
                ).toBe(firstName);
                expectBookKeepsPicture(
                    await findBookFolder(page, bookTitle),
                    firstName,
                );
            },
        );

        let secondName = "";
        await step(
            "Add the same picture to the second page with the Image Chooser",
            async () => {
                await goToPage(page, secondPageId);
                secondName = await chooseImageFileInChooser(page, picturePath);
            },
        );

        await step(
            "Check that the second picture has a name of its own and the first page keeps its picture",
            async () => {
                expect(
                    secondName.startsWith(huge.digits) &&
                        secondName.toLowerCase().endsWith(".png"),
                    `the page should show the picture as a .png whose name starts with ${huge.digits}, but shows ${secondName}`,
                ).toBe(true);
                expect(
                    secondName,
                    "the second picture should not take the first one's file",
                ).not.toBe(firstName);
                await reloadPageBeingEdited(page);
                expect(
                    await shownPictureName(page),
                    "the saved second page should show the picture added to it",
                ).toBe(secondName);
                const bookFolder = await findBookFolder(page, bookTitle);
                expectBookKeepsPicture(bookFolder, firstName);
                const files = expectBookKeepsPicture(bookFolder, secondName);
                expect(
                    files.filter((f) => f.startsWith(huge.digits)).sort(),
                    "the book's folder should hold the two pictures, and no other file named with the number",
                ).toEqual([firstName, secondName].sort());

                await goToPage(page, firstPageId);
                expect(
                    await shownPictureName(page),
                    "the first page should still show its own picture",
                ).toBe(firstName);
            },
        );
    });
}
