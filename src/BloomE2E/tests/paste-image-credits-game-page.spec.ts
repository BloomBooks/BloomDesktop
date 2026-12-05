// "Paste Image Credits" in a book with a game page's stock pictures and one picture of the user's
// own (BL-14829, BL-17182). Automates the manual test "No Spam Game Image Credits" (Test Case ID
// 791), and the last step of "Paste Image Credits" (Test Case ID 273): "does not give credits for
// branding images or game GIFs".
//
// A "Drag Images to Targets" page from the Games template brings along its pictures: the
// smiling-flowers.gif and sad-face.gif that show when an answer is right or wrong, which carry
// credits of their own (Ilona Spaeder, Pixabay license), and the pictures on its Check, Try Again,
// Show Answer and page-turn buttons, which have none. Bloom leaves the button pictures out of the
// credits (ImageApi.IsImgInsideGameButton), and the Games template's own GIFs too
// (ImageApi.GetGamesTemplateStockGifs), so neither is credited or listed as missing credits.
//
// A paste with nothing to credit leaves the contributions box as it was, which a test cannot tell
// from a paste that never ran. So the book also has a picture of the user's own, with a copyright
// holder: the pasted credits must be one line, crediting that holder and nobody else, with nothing
// missing.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
} from "../helpers/bookMaking";
import { readSavedPagePictures } from "../helpers/bookHtml";
import {
    expectImageInfoButton,
    imageInfoButton,
    pictureCanvasOf,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { makeBookWithGamePage } from "../helpers/games";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import {
    getOriginalContributions,
    goToTitlePage,
    pasteImageCredits,
} from "../helpers/titlePage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";

test.use({
    collectionSpec: {
        name: "paste-image-credits-game-page",
        languages: ["en"],
        // Games need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// The holder named in the credits of the Games template's GIFs.
const GAME_GIF_HOLDER = "Ilona Spaeder";

// Pictures the game page brings into the book: the two credited GIFs, and pictures on its buttons,
// which have no credits.
const GAME_GIFS = ["smiling-flowers.gif", "sad-face.gif"];
const GAME_BUTTON_PICTURES = [
    "Check Answer Symbol.svg",
    "Try Again Symbol.svg",
    "Show Answer Symbol.svg",
    "Page Nav.svg",
];

// The user's own picture, from the suite's fixtures/images folder, and the copyright holder that
// the test gives it. Unusual enough that finding it cannot be a coincidence.
const USER_PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
const USER_HOLDER = "Kingfisher Pictures";

test("Paste Image Credits credits neither a game page's stock GIFs nor its button pictures [Test Case ID 791]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(400000);

    // The Copyright and License dialog's fields and buttons are found by their English wording,
    // and a freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let bookFolder = "";
    let gamePageId = "";
    await step(
        'Create a book and add a "Drag Images to Targets" game page',
        async () => {
            ({ bookFolder, gamePageId } = await makeBookWithGamePage(
                page,
                "Drag Images to Targets",
            ));
        },
    );

    await step(
        `Add a picture page with a picture of the user's own, with the copyright holder "${USER_HOLDER}"`,
        async () => {
            const picturePageId = await addPageAndGetId(
                page,
                "Basic Text & Image",
            );
            await goToPage(page, picturePageId);
            await chooseImageFile(page, USER_PICTURE);
            const userPicture = editablePageFrame(page)
                .locator(FIRST_IMAGE)
                .first();
            const pictureBox = pictureCanvasOf(userPicture);
            // A picture with no copyright gets the red "missing information" button, which
            // always shows; that is the button a person clicks.
            await expectImageInfoButton(
                page,
                { showing: true, missingInfo: true },
                "The user's picture, which has no copyright yet, does not show the red image information button.",
                pictureBox,
            );
            await realClick(imageInfoButton(page, pictureBox));
            await setCopyrightHolder(page, USER_HOLDER);
            await expect
                .poll(
                    async () =>
                        userPicture.evaluate(
                            (img) => img.getAttribute("data-copyright") ?? "",
                        ),
                    {
                        timeout: 30000,
                        message:
                            "OK in the Copyright and License dialog did not put the copyright on the user's picture.",
                    },
                )
                .toContain(USER_HOLDER);
        },
    );

    await step("Go to the title page", async () => {
        await goToTitlePage(page);
    });

    // Bloom credits the pictures that the book's pages show, as the book holds them
    // (ImageApi.GetWhichImagesAreUsedOnWhichPages reads the book's markup), and skips a picture
    // whose file is not in the book folder. So the saved game page must show the GIFs, and the
    // button pictures on its buttons, with their files in the folder, for the check below to test
    // how Bloom treats them. Leaving the pages for the title page saved them. Checked before the
    // paste, so that a missing picture is named here rather than passing as one left out.
    const savedGamePage = await readSavedPagePictures(
        page,
        bookFolder,
        gamePageId,
    );
    expect(
        GAME_BUTTON_PICTURES.filter(
            (name) => !savedGamePage.onButtons.includes(name),
        ),
        "Sanity check: the saved game page should show each button picture on a game or page-turn button.",
    ).toEqual([]);
    expect(
        GAME_GIFS.filter((name) => !savedGamePage.elsewhere.includes(name)),
        "Sanity check: the saved game page should show both GIFs.",
    ).toEqual([]);
    expect(
        [...GAME_GIFS, ...GAME_BUTTON_PICTURES].filter(
            (name) => !fs.existsSync(Path.join(bookFolder, name)),
        ),
        "Sanity check: the game page should have brought its pictures into the book folder.",
    ).toEqual([]);

    let credits: string[] = [];
    await step('Click "Paste Image Credits"', async () => {
        expect(
            await getOriginalContributions(page),
            "The title page's contributions box should start empty.",
        ).toEqual([]);
        await pasteImageCredits(page);
        credits = await getOriginalContributions(page);
    });

    await step(
        "Check that the only credit is the user's picture's, with nothing missing",
        async () => {
            expect(
                credits.filter((line) => line.includes(GAME_GIF_HOLDER)),
                "The Games template's stock GIFs should get no credit.",
            ).toEqual([]);
            expect(
                credits,
                "Expected exactly one line of credits, for the user's picture. " +
                    "Button pictures have no credits and must not be listed as missing them.",
            ).toHaveLength(1);
            const [credit] = credits;
            // Bloom writes "Images by {0}." when every credited picture has the same credit.
            expect(credit).toMatch(/^Images by /);
            expect(credit).toContain(USER_HOLDER);
        },
    );
});
