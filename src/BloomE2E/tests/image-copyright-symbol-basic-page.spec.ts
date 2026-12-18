// The image information button at the top left of the picture on a "Basic Text & Image" page,
// which tells a person whether the picture has its copyright. Notion test case "Image Copyright
// Symbol" (Test Case ID 725), a check of BL-14151, where Bloom 6.1 showed the copyright icon on a
// picture that had no copyright.
//
// A picture with no copyright gets the red "missing information" button, which always shows. Once
// the picture has its copyright, the button becomes the blue copyright icon, which shows while the
// pointer is over the picture. On a page whose picture box holds nothing but the picture, the
// stylesheet shows it on hover with no need to select the picture first (editMode.less, the
// `.bloom-canvas:hover` rule for a canvas with no other canvas element); a Canvas page's
// background picture, which "Background Image Copyright Button" (Test Case ID 341) tests, shows it
// only while the picture is selected.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    expectImageInfoButton,
    getImageInfoButtonState,
    hoverOverCanvas,
    imageInfoButton,
    movePointerOffPage,
    pictureCanvasOf,
} from "../helpers/canvasElements";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-copyright-symbol-basic-page",
        languages: ["en"],
    },
});

const kBird = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

// A copyright holder unusual enough that finding it on the picture cannot be a coincidence.
const kHolder = "Kingfisher Pictures";

// The icons the button's style picks (editMode.less): the blue copyright icon for a picture that
// has its copyright, and one of two red icons for a picture that lacks it (the solid one while the
// picture is selected, the subtler one otherwise).
const kKnownIcon = "imageMetaDataButton.svg";
const kMissingIcons = ["imageMissingMetaData.svg", "MissingInfoIndicator.svg"];

// Where the pointer rests to hover the picture: away from the button at the top left and from the
// Change Image button at the top right.
const kPictureMiddle = { xFraction: 0.5, yFraction: 0.6 };

/** The picture on the page being edited. */
function picture(page: Page) {
    return editablePageFrame(page).locator(FIRST_IMAGE).first();
}

/** The copyright Bloom has written onto the picture of the page being edited. */
async function getPictureCopyright(page: Page): Promise<string> {
    return picture(page).evaluate(
        (img) => img.getAttribute("data-copyright") ?? "",
    );
}

/** Fail with `why` unless the button wears one of the red "missing information" icons now. */
async function expectMissingInfoIcon(page: Page, why: string): Promise<void> {
    const state = await getImageInfoButtonState(
        page,
        pictureCanvasOf(picture(page)),
    );
    expect(kMissingIcons, `${why} It wears "${state.icon}".`).toContain(
        state.icon,
    );
}

test("a Basic Text & Image picture's information button changes from the missing-information icon to the copyright icon [Test Case ID 725]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));

    // The Copyright and License dialog's fields and buttons are found by their English wording,
    // and a freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        "Make a Basic Book with a Basic Text & Image page and choose a picture that has no copyright",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await chooseImageFile(page, kBird);
            await expect(
                picture(page),
                "The chosen picture is not on the page.",
            ).toHaveAttribute("src", /bird/, { timeout: slowed(30000) });
            expect(
                await getPictureCopyright(page),
                "Sanity check: the picture should start with no copyright.",
            ).toBe("");
        },
    );

    await step(
        "Without its copyright, the picture shows the red missing-information button, hovered or not",
        async () => {
            const pictureBox = pictureCanvasOf(picture(page));
            await movePointerOffPage(page);
            await expectImageInfoButton(
                page,
                { showing: true, missingInfo: true },
                "With the pointer off the page, the picture that lacks its copyright does not show the missing-information button.",
                pictureBox,
            );
            await expectMissingInfoIcon(
                page,
                "With the pointer off the page, the button over a picture that lacks its copyright is not a red missing-information icon.",
            );
            await hoverOverCanvas(page, kPictureMiddle, pictureBox);
            await expectImageInfoButton(
                page,
                { showing: true, missingInfo: true },
                "With the pointer over the picture, the picture that lacks its copyright does not show the missing-information button.",
                pictureBox,
            );
            await expectMissingInfoIcon(
                page,
                "With the pointer over the picture, the button over a picture that lacks its copyright is not a red missing-information icon.",
            );
        },
    );

    await step(
        "Click the button and give the picture a copyright holder",
        async () => {
            await realClick(
                imageInfoButton(page, pictureCanvasOf(picture(page))),
            );
            await setCopyrightHolder(page, kHolder);
            await expect
                .poll(async () => getPictureCopyright(page), {
                    timeout: slowed(30000),
                    message:
                        "OK in the dialog opened from the button did not put the copyright on the picture.",
                })
                .toContain(kHolder);
        },
    );

    await step(
        "With its copyright, the button is the blue copyright icon while the pointer is over the picture",
        async () => {
            const pictureBox = pictureCanvasOf(picture(page));
            await movePointerOffPage(page);
            await expectImageInfoButton(
                page,
                { showing: false, missingInfo: false },
                "With the pointer off the page, the button over a picture that has its copyright still shows.",
                pictureBox,
            );
            await hoverOverCanvas(page, kPictureMiddle, pictureBox);
            await expectImageInfoButton(
                page,
                { showing: true, missingInfo: false, icon: kKnownIcon },
                "With the pointer over the picture, the button over a picture that has its copyright is not the blue copyright icon.",
                pictureBox,
            );
        },
    );
});
