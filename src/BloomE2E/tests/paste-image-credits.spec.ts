// "Paste Image Credits", the link in the hint bubble of the title page's contributions box, which
// writes one line per credit for the pictures of the whole book, naming the pages each credit's
// pictures are on. Automates the manual test "Paste Image Credits" (Test Case ID 273).
//
// The book is made so that every rule the card names has something to act on:
//  - Pictures by one holder on the front cover and on three pages in a row, two of them made by
//    duplicating the first, which must come out as "Front Cover, 1–3", with an en dash.
//  - A picture by a second holder on one page, which must get a line of its own.
//  - Two overlay pictures by a third holder on one Canvas page. They are different files with the
//    same credits, so their one line must name the page once (BL-17183).
//  - A game page, whose two stock GIFs (smiling-flowers.gif, sad-face.gif) carry credits of their
//    own, and whose buttons show pictures that have none. Neither is credited (BL-17182).
//  - The Enterprise test subscription, whose branding (src/content/branding/Test) puts a butterfly
//    picture on the title page, the credits page and the back cover. Branding is not credited.
//
// So the pasted credits must be exactly three lines, one per holder, with nothing about the game's
// pictures, the branding, or credits that are missing.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { readSavedPagePictures } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { getBrandingSlot, goToXmatterPage } from "../helpers/branding";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, setImageCopyrightHolder } from "../helpers/images";
import { duplicateCurrentPage } from "../helpers/pageList";
import {
    getOriginalContributions,
    goToTitlePage,
    pasteImageCredits,
} from "../helpers/titlePage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "paste-image-credits",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// Copyright holders unusual enough that finding one in a credit cannot be a coincidence.
const COVER_AND_PAGES_HOLDER = "Kingfisher Pictures";
const SINGLE_PAGE_HOLDER = "Heron Studio";
const OVERLAY_HOLDER = "Otter Drawings";

// The stock GIFs that a "Drag Images to Targets" page brings into the book.
const GAME_GIFS = ["smiling-flowers.gif", "sad-face.gif"];

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

test("Paste Image Credits lists every picture's credits by page, and leaves out branding and the game's pictures [Test Case ID 273]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));

    // The Copyright and License dialog's fields and buttons are found by their English wording,
    // and a freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let bookFolder = "";
    await step("Make a book with a picture on the cover", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await goToXmatterPage(page, "frontCover");
        await chooseImageFile(page, fixtureImage("bird.png"));
        await setImageCopyrightHolder(page, COVER_AND_PAGES_HOLDER);
    });

    await step(
        "Add a page with the same holder's picture, and duplicate it twice",
        async () => {
            await addPage(page, "Basic Text & Image");
            const [first] = await getContentPages(page);
            await goToPage(page, first.id);
            await chooseImageFile(page, fixtureImage("bird.png"));
            await setImageCopyrightHolder(page, COVER_AND_PAGES_HOLDER);
            await duplicateCurrentPage(page, 2);
        },
    );

    await step("Add a page with another holder's picture", async () => {
        await addPage(page, "Basic Text & Image");
        const contentPages = await getContentPages(page);
        await goToPage(page, contentPages[contentPages.length - 1].id);
        await chooseImageFile(page, fixtureImage("house-landscape.png"));
        await setImageCopyrightHolder(page, SINGLE_PAGE_HOLDER);
    });

    await step(
        "Add a Canvas page with two overlay pictures by a third holder",
        async () => {
            await addPage(page, "Canvas");
            const contentPages = await getContentPages(page);
            await goToPage(page, contentPages[contentPages.length - 1].id);
            // A copy under another name, so that the book gets two picture files.
            const secondSquare = testInfo.outputPath("second-square.png");
            fs.copyFileSync(fixtureImage("blue-square.png"), secondSquare);
            for (const [picture, fraction] of [
                [fixtureImage("blue-square.png"), 0.2],
                [secondSquare, 0.65],
            ] as const) {
                const overlay = await dragPaletteItemOntoCanvas(page, "image", {
                    xFraction: fraction,
                    yFraction: fraction,
                });
                await chooseImageFile(
                    page,
                    picture,
                    canvasElement(page, overlay),
                );
                await setImageCopyrightHolder(
                    page,
                    OVERLAY_HOLDER,
                    canvasElement(page, overlay),
                );
            }
        },
    );

    await step("Add a game page", async () => {
        await addPage(page, "Drag Images to Targets", 1, "Games");
    });

    const contentPages = await getContentPages(page);
    expect(
        contentPages,
        "The book should have six content pages: three by the first holder, one by the second, " +
            "the Canvas page and the game page.",
    ).toHaveLength(6);

    await step("Go to the title page", async () => {
        await goToTitlePage(page);
    });

    // The pictures that must not be credited have to be in the book for their absence from the
    // credits to mean anything. Going to the title page saved the pages before it.
    const branding = await getBrandingSlot(
        page,
        "title-page-branding-bottom-html",
    );
    expect(
        branding.pictures.filter((p) => p.width > 0).map((p) => p.file),
        "Sanity check: the title page should show the branding's butterfly.",
    ).toContain("butterfly.png");
    const gamePage = await readSavedPagePictures(
        page,
        bookFolder,
        contentPages[5].id,
    );
    expect(
        gamePage.elsewhere,
        "Sanity check: the saved game page should show both stock GIFs.",
    ).toEqual(expect.arrayContaining(GAME_GIFS));
    expect(
        gamePage.onButtons,
        "Sanity check: the saved game page should show pictures on its buttons.",
    ).not.toEqual([]);

    let credits: string[] = [];
    await step("Click Paste Image Credits on the title page", async () => {
        expect(
            await getOriginalContributions(page),
            "The title page's contributions box should start empty.",
        ).toEqual([]);
        await pasteImageCredits(page);
        credits = await getOriginalContributions(page);
    });

    // Basic Book numbers its content pages from 2 (the title page is page 1).
    await step("Check the credits", async () => {
        expect(
            credits,
            "Expected one line per copyright holder, in page order, and nothing for the branding, " +
                "the game's GIFs and buttons, or missing credits.",
        ).toHaveLength(3);
        expect(credits[0]).toMatch(
            new RegExp(
                `^Images on pages Front Cover, 2–4 by .*${COVER_AND_PAGES_HOLDER}`,
            ),
        );
        expect(credits[1]).toMatch(
            new RegExp(`^Image on page 5 by .*${SINGLE_PAGE_HOLDER}`),
        );
        expect(
            credits[2],
            "The two overlay pictures share one credit, which names their page once (BL-17183).",
        ).toMatch(new RegExp(`^Image on page 6 by .*${OVERLAY_HOLDER}`));
    });
});
