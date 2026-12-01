// "Paste Image Credits", the link in the hint bubble of the title page's contributions box, which
// writes one line per credit for the pictures of the whole book, naming the pages each credit's
// pictures are on. Automates the manual test "Paste Image Credits" (Test Case ID 273).
//
// The book is made so that every rule the card names has something to act on:
//  - Pictures by one holder on the front cover and on three pages in a row, two of them made by
//    duplicating the first, which must come out as "Front Cover, 1–3", with an en dash.
//  - A picture by a second holder on one page, and an overlay picture by a third holder on a Canvas
//    page, which must each get a line of their own.
//  - A game page, whose two animated GIFs (smiling-flowers.gif, sad-face.gif) carry credits of
//    their own, which are credited like any picture (BL-14829), and whose buttons are pictures too,
//    which are not. The two GIFs share one credit on one page, which must name that page once.
//  - The Enterprise test subscription, whose branding (src/content/branding/Test) puts a butterfly
//    picture on the title page, the credits page and the back cover. Branding is not credited.
//
// So the pasted credits must be exactly four lines, one per holder, with nothing about the game's
// buttons, the branding, or credits that are missing.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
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

// The holder named in the credits of the Games template's GIFs.
const GAME_GIF_HOLDER = "Ilona Spaeder";

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

test("Paste Image Credits lists every picture's credits by page, and leaves out branding and game buttons [Test Case ID 273]", async ({
    page,
    step,
}) => {
    test.setTimeout(600000);

    await step("Make a book with a picture on the cover", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        const cover = (await getPages(page)).find(
            (p) => !p.isContentPage && /front cover/i.test(p.caption),
        );
        if (!cover)
            throw new Error(
                `The new book has no Front Cover. Its pages: ${(await getPages(page)).map((p) => p.caption).join(", ")}.`,
            );
        await goToPage(page, cover.id);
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
        "Add a Canvas page with an overlay picture by a third holder",
        async () => {
            await addPage(page, "Canvas");
            const contentPages = await getContentPages(page);
            await goToPage(page, contentPages[contentPages.length - 1].id);
            const overlay = await dragPaletteItemOntoCanvas(page, "image", {
                xFraction: 0.4,
                yFraction: 0.4,
            });
            await chooseImageFile(
                page,
                fixtureImage("blue-square.png"),
                canvasElement(page, overlay),
            );
            await setImageCopyrightHolder(
                page,
                OVERLAY_HOLDER,
                canvasElement(page, overlay),
            );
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

    let credits: string[] = [];
    await step("Click Paste Image Credits on the title page", async () => {
        await goToTitlePage(page);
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
            "Expected one line per copyright holder, in page order.",
        ).toHaveLength(4);
        expect(credits[0]).toMatch(
            new RegExp(
                `^Images on pages Front Cover, 2–4 by .*${COVER_AND_PAGES_HOLDER}`,
            ),
        );
        expect(credits[1]).toMatch(
            new RegExp(`^Image on page 5 by .*${SINGLE_PAGE_HOLDER}`),
        );
        expect(credits[2]).toMatch(
            new RegExp(`^Image on page 6 by .*${OVERLAY_HOLDER}`),
        );
        expect(
            credits[3],
            "The game page's two GIFs share one credit, which names their page once (BL-17183).",
        ).toMatch(new RegExp(`^Images? on page 7 by .*${GAME_GIF_HOLDER}`));
        const all = credits.join("\n");
        expect(
            all,
            "Every picture that should be credited has credits, and branding and game pictures " +
                "should not be listed as missing them.",
        ).not.toContain("Missing credits");
    });
});
