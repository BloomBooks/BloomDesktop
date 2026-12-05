// Undo takes back a picture pasted with Ctrl+V or the top bar's Paste button (BL-17305).
//
// Those two ways of pasting go through CanvasElementClipboard.finishPasteImageFromClipboard, which
// fills an empty background image, replaces the selected picture, or replaces the picture of a page
// that cannot hold canvas elements (a Standard Layout cover). Each of those is a change of picture,
// so Undo, with the picture selected, puts back the picture that was there before, as it does for a
// picture changed through its menu.
//
// Each test pastes only once by Ctrl+V or the Paste button. Both run Bloom's paste command, which
// ignores a second run within the double-click time (Command.Bouncing, BL-3426), and a test moves on
// faster than that. A picture that has to be there first goes in by the picture's right-click menu,
// which does not use that command.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { copyToClipboard } from "../helpers/clipboard";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    expectBackgroundEmpty,
    expectBackgroundShows,
    goToBlankCanvas,
    kBird,
    kHouse,
    kPasteMethodsWithoutSelection,
    overlays,
    pasteClipboardPicture,
    pastePicture,
    selectBackgroundImage,
    type PictureAreaPageType,
} from "../helpers/imagePasting";
import { clickUndoButton } from "../helpers/undo";

test.use({
    collectionSpec: {
        name: "undo-pasted-picture",
        languages: ["en"],
        // Without a subscription, Bloom offers no Canvas page.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The pages the card names: an interior Canvas page, and a front cover in its Standard Layout. */
const kPageTypes: PictureAreaPageType[] = [
    "an interior Canvas page",
    "the Standard Layout front cover",
];

/** Make a book and show the page of `pageType`, whose background image shows kBird. */
async function goToBirdPicture(
    page: Page,
    pageType: PictureAreaPageType,
): Promise<void> {
    await goToBlankCanvas(page, pageType);
    await pastePicture(page, kBird, "the background image's right-click menu");
    await expectBackgroundShows(page, kBird, "test setup: the first picture");
}

for (const pageType of kPageTypes) {
    for (const method of kPasteMethodsWithoutSelection) {
        test(`Undo takes back a picture pasted by ${method} into the empty picture of ${pageType}`, async ({
            page,
        }) => {
            await goToBlankCanvas(page, pageType);
            await pastePicture(page, kBird, method);
            await expectBackgroundShows(page, kBird, method);
            await expect(
                overlays(page),
                `${method} put the picture in a new element instead of the empty picture.`,
            ).toHaveCount(0);

            await selectBackgroundImage(page);
            await clickUndoButton(page);
            await expectBackgroundEmpty(page, `Undo after ${method}`);
        });
    }
}

for (const method of kPasteMethodsWithoutSelection) {
    test(`Undo takes back a picture pasted by ${method} over the selected picture`, async ({
        page,
    }) => {
        await goToBirdPicture(page, "an interior Canvas page");
        await copyToClipboard(page, { picture: kHouse.path });
        await selectBackgroundImage(page);
        await pasteClipboardPicture(page, method);
        await expectBackgroundShows(page, kHouse, `${method} over it`);
        await expect(
            overlays(page),
            `${method} with the picture selected added a new element instead of replacing it.`,
        ).toHaveCount(0);

        await selectBackgroundImage(page);
        await clickUndoButton(page);
        await expectBackgroundShows(
            page,
            kBird,
            `Undo after ${method} over it`,
        );
    });

    test(`Undo takes back a picture pasted by ${method} over a Standard Layout cover's picture`, async ({
        page,
    }) => {
        await goToBirdPicture(page, "the Standard Layout front cover");
        // With nothing selected, a paste on a page that cannot hold canvas elements replaces its
        // picture, even one that is not empty.
        await pastePicture(page, kHouse, method);
        await expectBackgroundShows(page, kHouse, `${method} over it`);

        await selectBackgroundImage(page);
        await clickUndoButton(page);
        await expectBackgroundShows(
            page,
            kBird,
            `Undo after ${method} over it`,
        );
    });
}
