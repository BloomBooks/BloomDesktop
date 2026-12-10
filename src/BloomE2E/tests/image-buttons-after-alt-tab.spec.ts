// A picture's buttons must still come up after a person switches to another program with Alt+Tab
// and comes back. Notion test case "Image Buttons After Alt-Tab" (Test Case ID 736), a check of
// BL-13986: Bloom 6.0 hid every picture's buttons while Ctrl or Alt was held down, and showed them
// again on the key's release. Alt+Tab sends the page the Alt's keydown, but its keyup goes to the
// other program, so the buttons stayed hidden until the person went to another page and back.
//
// The picture is on a "Basic Text & Image" page, whose picture box holds nothing but the picture,
// so its Change Image button and its copyright button show while the pointer is over it. The
// picture is given a copyright first, so the copyright button too shows only on hover rather than
// always, as the red missing-information button does. The case's steps go there through a Custom
// page and its "Picture" link, a longer way to the same picture box.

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
    expectChangeImageButton,
    expectImageInfoButton,
    hoverOverCanvas,
    imageInfoButton,
    movePointerOffPage,
    pictureCanvasOf,
    waitForCanvasElementToolbar,
} from "../helpers/canvasElements";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchToAnotherProgramAndBack } from "../helpers/windowSwitch";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-buttons-after-alt-tab",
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

// The icon of the copyright button of a picture that has its copyright (editMode.less).
const kKnownIcon = "imageMetaDataButton.svg";

// Where the pointer rests to hover the picture: away from the buttons in its corners.
const kPictureMiddle = { xFraction: 0.5, yFraction: 0.6 };

/** The picture on the page being edited. */
function picture(page: Page) {
    return editablePageFrame(page).locator(FIRST_IMAGE).first();
}

/**
 * Fail with `when` in the message unless the picture's Change Image button and its copyright
 * button show while the pointer is over the picture, and both hide once it leaves the page (so
 * that showing them is the hover's doing). Then click the picture and fail unless its buttons and
 * its toolbar show, as the case checks.
 */
async function expectPictureButtonsWork(
    page: Page,
    when: string,
): Promise<void> {
    const pictureBox = pictureCanvasOf(picture(page));
    await movePointerOffPage(page);
    await expectChangeImageButton(
        page,
        false,
        `${when}, the Change Image button shows with the pointer off the page.`,
        pictureBox,
    );
    await expectImageInfoButton(
        page,
        { showing: false },
        `${when}, the copyright button shows with the pointer off the page.`,
        pictureBox,
    );

    await hoverOverCanvas(page, kPictureMiddle, pictureBox);
    await expectChangeImageButton(
        page,
        true,
        `${when}, the Change Image button does not show with the pointer over the picture.`,
        pictureBox,
    );
    await expectImageInfoButton(
        page,
        { showing: true, missingInfo: false, icon: kKnownIcon },
        `${when}, the copyright button does not show with the pointer over the picture.`,
        pictureBox,
    );

    await realClick(pictureBox);
    await waitForCanvasElementToolbar(page);
    await expectChangeImageButton(
        page,
        true,
        `${when}, the Change Image button does not show once the picture is clicked.`,
        pictureBox,
    );
    await expectImageInfoButton(
        page,
        { showing: true, missingInfo: false, icon: kKnownIcon },
        `${when}, the copyright button does not show once the picture is clicked.`,
        pictureBox,
    );
}

test("a picture's buttons still show after switching to another program and back with Alt+Tab [Test Case ID 736]", async ({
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
        "Make a Basic Book with a Basic Text & Image page, and give its picture a copyright",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await chooseImageFile(page, kBird);
            await expect(
                picture(page),
                "The chosen picture is not on the page.",
            ).toHaveAttribute("src", /bird/, { timeout: slowed(30000) });
            await realClick(
                imageInfoButton(page, pictureCanvasOf(picture(page))),
            );
            await setCopyrightHolder(page, "Kingfisher Pictures");
            await expect(
                picture(page),
                "OK in the Copyright and License dialog did not put the copyright on the picture.",
            ).toHaveAttribute("data-copyright", /Kingfisher Pictures/, {
                timeout: slowed(30000),
            });
        },
    );

    await step(
        "Before any Alt+Tab, the picture's buttons show on hover and on a click",
        async () => {
            await expectPictureButtonsWork(page, "Before any Alt+Tab");
        },
    );

    // The case switches away and back twice; a second switch starts from the state the first one
    // left.
    for (const round of [1, 2]) {
        await step(
            `Switch to another program and back with Alt+Tab (time ${round}); the picture's buttons still show`,
            async () => {
                // The page frame has the focus, as it does after a person clicks the picture.
                await realClick(pictureCanvasOf(picture(page)));
                await switchToAnotherProgramAndBack(page);
                await expectPictureButtonsWork(
                    page,
                    `After Alt+Tab to another program and back (time ${round})`,
                );
            },
        );
    }
});
