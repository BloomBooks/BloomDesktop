// The bar of controls the Edit tab shows above the page being edited: the Change Layout switch on a
// page that allows a custom layout, the Standard/Custom layout menu on a cover, and the game tabs
// (Start, Correct, Wrong, Play) on a game page. Each page shows the controls that apply to it and no
// others, including none left over from the page shown before it.
//
// The tests are serial because they share one book, made by the first.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { isPageLayoutMenuShowing } from "../helpers/customCover";
import {
    areGameTabsShowing,
    goToGamePage,
    isGameTabEnabled,
} from "../helpers/games";
import { openImageDescriptionTool } from "../helpers/imageDescription";
import { isChangeLayoutSwitchShowing } from "../helpers/origami";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "controls-above-the-page",
        languages: ["en"],
        // Games and the custom cover need a subscription that includes them.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.describe.configure({ mode: "serial" });

interface IControlsShowing {
    changeLayoutSwitch: boolean;
    pageLayoutMenu: boolean;
    gameTabs: boolean;
}

async function getControlsShowing(page: Page): Promise<IControlsShowing> {
    return {
        changeLayoutSwitch: await isChangeLayoutSwitchShowing(page),
        pageLayoutMenu: await isPageLayoutMenuShowing(page),
        gameTabs: await areGameTabsShowing(page),
    };
}

// Wait until the bar shows exactly the controls expected. The controls appear a moment after the
// page does, as the page sets itself up.
async function expectControlsShowing(
    page: Page,
    expected: IControlsShowing,
    where: string,
): Promise<void> {
    await expect
        .poll(() => getControlsShowing(page), {
            timeout: slowed(30000),
            message: `The bar above the page did not show the controls expected on ${where}.`,
        })
        .toEqual(expected);
}

const kNone: IControlsShowing = {
    changeLayoutSwitch: false,
    pageLayoutMenu: false,
    gameTabs: false,
};

let book: {
    folder: string;
    coverId: string;
    titlePageId: string;
    textAndPicturePageId: string;
    gamePageId: string;
};

test("each page shows the controls above it that apply to it, and none from the page before", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const folder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    await addPage(page, "Drag Images to Targets", 1, "Games");
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "Sanity check: the book should have the two pages just added",
    ).toBe(2);
    const pages = await getPages(page);
    book = {
        folder,
        coverId: pages[0].id,
        // The page after the cover is front matter (the title page), with no custom layout.
        titlePageId: pages[1].id,
        textAndPicturePageId: contentPages[0].id,
        gamePageId: contentPages[1].id,
    };
    expect(
        pages[1].isContentPage,
        "Sanity check: the second page should be front matter",
    ).toBe(false);

    await goToPage(page, book.coverId);
    await expectControlsShowing(
        page,
        { ...kNone, pageLayoutMenu: true },
        "the cover",
    );
    await goToPage(page, book.textAndPicturePageId);
    await expectControlsShowing(
        page,
        { ...kNone, changeLayoutSwitch: true },
        "a Basic Text & Image page",
    );
    await goToGamePage(page, book.gamePageId);
    await expectControlsShowing(
        page,
        { ...kNone, gameTabs: true },
        "a game page",
    );
    await goToPage(page, book.titlePageId);
    await expectControlsShowing(
        page,
        kNone,
        "the title page, after a game page",
    );
    await goToPage(page, book.coverId);
    await expectControlsShowing(
        page,
        { ...kNone, pageLayoutMenu: true },
        "the cover, after the title page",
    );
    await goToPage(page, book.textAndPicturePageId);
    await expectControlsShowing(
        page,
        { ...kNone, changeLayoutSwitch: true },
        "a Basic Text & Image page, after the cover",
    );
});

test("while image descriptions show, Play cannot be chosen and the Change Layout switch is hidden", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await enableToolForBook(page, book.folder, "imageDescription");

    await goToGamePage(page, book.gamePageId);
    expect(
        await isGameTabEnabled(page, "Play"),
        "Sanity check: Play should be available before image descriptions show",
    ).toBe(true);
    await openImageDescriptionTool(page);
    await expect
        .poll(() => isGameTabEnabled(page, "Play"), {
            timeout: slowed(15000),
            message:
                "Play should not be available while image descriptions show",
        })
        .toBe(false);
    expect(
        await isGameTabEnabled(page, "Start"),
        "Start should stay available while image descriptions show",
    ).toBe(true);
    await expandToolByHeader(page, "game");
    await expect
        .poll(() => isGameTabEnabled(page, "Play"), {
            timeout: slowed(15000),
            message:
                "Play should be available again once image descriptions are hidden",
        })
        .toBe(true);

    // The Game tool isn't offered here, so the toolbox goes back to the Image Description tool.
    await goToPage(page, book.textAndPicturePageId);
    await openImageDescriptionTool(page);
    await expectControlsShowing(
        page,
        kNone,
        "a Basic Text & Image page while image descriptions show",
    );
    await expandToolByHeader(page, "talkingBook");
    await expectControlsShowing(
        page,
        { ...kNone, changeLayoutSwitch: true },
        "a Basic Text & Image page once image descriptions are hidden",
    );
});
