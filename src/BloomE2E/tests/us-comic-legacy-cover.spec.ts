// The front cover of a US Comic book in the Legacy theme, in Edit and in a full bleed PDF (BL-15274).
// Automates Test Case ID 700 in the Notion test inventory.
//
// The Legacy theme once carried a rule, taken from one project's front and back matter, that
// stretched the front cover's margin box over the whole page whenever the book used full bleed.
// The title, the cover picture and the branding then ran up to the paper's edge, so a print shop
// trimming at the cut line would cut into them.
//
// The case makes a Paper Comic Book, which is US Comic size, gives it a title, and puts it in the
// Legacy theme. Its first check is that the cover shows the title at the top and the branding at
// the bottom; this measures that in the Edit tab. Then it turns on full bleed and makes a Simple
// PDF with its print bleed, and checks in a PDF viewer that shows the trim box that everything
// significant is inside it. This reads the trim box and where the cover's words and pictures land
// from the PDF file the PDF & Print screen previews, and checks that each is inside the trim box
// with room to spare, the title still at the top and the branding still at the bottom. The PDF
// gives only where each line of text starts, so the test also measures, in the Edit tab with full
// bleed on, that the cover's margin box, which holds every line whole, is inside the cut line.
//
// As in the steps the card BL-15274 gives, the cover has a portrait picture and the Little Zebra
// branding, which puts its logo at the bottom of the cover. A test cannot enter a subscription
// code for a branding, so it sets the branding with the e2e/setBranding hook. Full bleed needs an
// Enterprise subscription, so the collection has one.
//
// What stays manual: the Save PDF button, which opens the operating system's save dialog. Without
// a CMYK colour profile chosen, saving copies the file the screen is previewing.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    setBookAppearance,
} from "../helpers/bookSettings";
import { selectBook } from "../helpers/collection";
import {
    kEnterpriseSubscriptionCode,
    setBranding,
} from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { kBleedMm } from "../helpers/pageMargins";
import { getPageSize } from "../helpers/pageSize";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    setExcludePrintBleed,
    type IPdfBox,
} from "../helpers/pdfPrint";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "us-comic-legacy-cover",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kTitle = "Zebra Comic";

/** A US Comic page, which is where the printer cuts the paper: 6.625 by 10.25 inches. */
const kUSComicMm = { width: 168.275, height: 260.35 };

/**
 * How far a measurement in the PDF may be from the exact figure. The PDF maker draws the page in
 * whole pixels.
 */
const kToleranceMm = 0.3;

/**
 * The least room there must be between the cut line and anything on the cover. A rule that
 * stretches the margin box over the page puts things at the paper's edge, 3mm past the cut, so
 * anything short of this much room inside it is a cover a print shop would cut into or crowd.
 */
const kLeastRoomMm = 3;

// A portrait picture, shipped with the suite: 274 by 300 pixels.
const kCoverPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

test("a US Comic book's Legacy cover keeps its title at the top, its branding at the bottom, and all of it inside the trim of a full bleed PDF [Test Case ID 700]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(420000));

    let coverId = "";
    await step(
        "Make a Paper Comic Book with a title and a portrait cover picture",
        async () => {
            await makeBookFromTemplate(page, "Paper Comic Book");
            // The rest stands on the template's US Comic page.
            expect(await getPageSize(page)).toBe("USComicPortrait");
            await typeInGroup(page, ".bookTitle", "en", kTitle);
            coverId = (await getPages(page))[0].id;
            await goToPage(page, coverId);
            await chooseImageFile(page, kCoverPicture);
        },
    );

    await step(
        "Put the collection under the Little Zebra branding",
        async () => {
            await switchTab(page, "collection");
            await selectBook(page, await findBookFolder(page, kTitle));
            await setBranding(page, "Little-Zebra");
            await switchTab(page, "edit");
            await goToPage(page, coverId);
        },
    );

    await step("Choose the Legacy theme", async () => {
        await setBookAppearance(page, {
            cssThemeName: "legacy-5-6",
            fullBleed: false,
        });
        await goToPage(page, coverId);
    });

    await step(
        "Check that the cover shows the title at the top and the branding at the bottom",
        async () => {
            // The logo may still be loading after Bloom rebuilt the page for the new theme.
            await expect
                .poll(
                    async () =>
                        (await measureCoverInEdit(page)).brandingPictures,
                    {
                        message:
                            "The cover's bottom branding should show the Little Zebra logo.",
                        timeout: slowed(15000),
                    },
                )
                .toEqual(["Little-Zebra.png"]);
            const cover = await measureCoverInEdit(page);
            expect(
                cover.titleText,
                "The cover should show the book's title.",
            ).toBe(kTitle);
            const room = Math.min(
                cover.margins.left,
                cover.margins.top,
                cover.margins.right,
                cover.margins.bottom,
            );
            expect(
                room,
                `The cover's margins should leave room on every side: ${JSON.stringify(cover.margins)} (mm)`,
            ).toBeGreaterThanOrEqual(kLeastRoomMm);
            // Top to bottom: the title, then the picture, then the branding, which ends at the
            // bottom of the margin box.
            expect(
                cover.title.bottom,
                "The title should be above the cover picture.",
            ).toBeLessThanOrEqual(cover.picture.top + kToleranceMm);
            expect(
                cover.title.top - cover.marginBox.top,
                "The title should be at the top of the cover.",
            ).toBeLessThanOrEqual(kToleranceMm);
            expect(
                cover.branding.top,
                "The branding should be below the cover picture.",
            ).toBeGreaterThanOrEqual(cover.picture.bottom - kToleranceMm);
            expect(
                Math.abs(cover.marginBox.bottom - cover.branding.bottom),
                "The branding should be at the bottom of the cover.",
            ).toBeLessThanOrEqual(kToleranceMm);
        },
    );

    await step("Turn on Use full bleed page layout", async () => {
        await setBookAppearance(page, { fullBleed: true });
        expect(
            await isPageDrawnWithFullBleed(page),
            "Bloom is not drawing the book's pages with full bleed.",
        ).toBe(true);
    });

    await step(
        "Check in the Edit tab that the cover's margin box, which holds the title, the picture and the branding, is inside the cut line",
        async () => {
            await goToPage(page, coverId);
            // The PDF below gives where each line of text starts, not how far its letters
            // reach; the margin box holds the whole of every line, measured from the cut.
            const { margins } = await measureCoverInEdit(page);
            const short = Object.entries(margins).filter(
                ([, mm]) => mm < kLeastRoomMm,
            );
            expect(
                short,
                `The cover's margin box should be at least ${kLeastRoomMm}mm inside the cut line on every side: ${JSON.stringify(margins)} (mm)`,
            ).toEqual([]);
        },
    );

    let trim: IPdfBox | undefined;
    let drawing:
        | Awaited<ReturnType<typeof getPdfPreviewPageDrawing>>
        | undefined;
    await step(
        "Make a Simple PDF with its print bleed and read its cover",
        async () => {
            await setExcludePrintBleed(page, false);
            await choosePdfMode(page, "Simple");
            const pages = await getPdfPreviewPageBoxes(page);
            // Every page is US Comic size, so the cover's trim box is any page's.
            const trims = pages.map((p, i) => {
                if (!p.trim)
                    throw new Error(
                        `Page object ${i + 1} of the PDF records no trim box, so a PDF reader has no trim lines to show.`,
                    );
                return p.trim;
            });
            trim = trims[0];
            for (const other of trims)
                expect(
                    other,
                    "Every page of the PDF should be trimmed alike.",
                ).toEqual(trim);
            drawing = await getPdfPreviewPageDrawing(page, 0);
        },
    );

    await step(
        "Check that the title, the picture and the branding are inside the trim box, title at the top and branding at the bottom",
        () => {
            const cut = trim!;
            const { texts, pictures } = drawing!;
            // The trim box is the US Comic page.
            expect(
                Math.abs(cut.right - cut.left - kUSComicMm.width),
                `The trim box should be ${kUSComicMm.width}mm wide, and is ${(cut.right - cut.left).toFixed(2)}mm.`,
            ).toBeLessThanOrEqual(kToleranceMm);
            expect(
                Math.abs(cut.top - cut.bottom - kUSComicMm.height),
                `The trim box should be ${kUSComicMm.height}mm high, and is ${(cut.top - cut.bottom).toFixed(2)}mm.`,
            ).toBeLessThanOrEqual(kToleranceMm);

            const title = texts.find((t) => t.text === kTitle);
            expect(
                title,
                `The PDF's cover should draw the title. It draws: ${JSON.stringify(texts.map((t) => t.text))}`,
            ).toBeDefined();

            // The cover picture is the portrait one; the other is the branding's logo.
            expect(
                pictures.map((p) => `${p.width}x${p.height}`).sort(),
                "The PDF's cover should draw two pictures: the cover picture and the branding's logo.",
            ).toHaveLength(2);
            const coverPicture = pictures.find(
                (p) => p.width === 274 && p.height === 300,
            );
            expect(
                coverPicture,
                `The PDF's cover should draw the 274 by 300 cover picture. It draws pictures of ${pictures.map((p) => `${p.width}x${p.height}`).join(", ")}.`,
            ).toBeDefined();
            const logo = pictures.find((p) => p !== coverPicture)!;

            // Everything significant is inside the trim box, with room to spare. A line of text
            // is placed by the start of its baseline.
            const outside: string[] = [];
            const checkInside = (
                what: string,
                box: IPdfBox | undefined,
            ): void => {
                if (!box) {
                    outside.push(`${what} does not show at all`);
                    return;
                }
                const room = {
                    left: box.left - cut.left,
                    bottom: box.bottom - cut.bottom,
                    right: cut.right - box.right,
                    top: cut.top - box.top,
                };
                const short = Object.entries(room).filter(
                    ([, mm]) => mm < kLeastRoomMm,
                );
                if (short.length > 0)
                    outside.push(
                        `${what} is ${short.map(([side, mm]) => `${mm.toFixed(1)}mm from the ${side} trim line`).join(", ")}`,
                    );
            };
            for (const text of texts)
                checkInside(`the text "${text.text}"`, {
                    left: text.x,
                    right: text.x,
                    bottom: text.y,
                    top: text.y,
                });
            checkInside("the cover picture", coverPicture!.shownBox);
            checkInside("the branding's logo", logo.shownBox);
            expect(
                outside,
                `Everything on the cover should be at least ${kLeastRoomMm}mm inside the trim box.`,
            ).toEqual([]);

            // The title is at the top, above the picture; the logo at the bottom, below it.
            const pictureBox = coverPicture!.shownBox!;
            const logoBox = logo.shownBox!;
            expect(
                title!.y,
                "The title should be above the cover picture.",
            ).toBeGreaterThan(pictureBox.top);
            expect(
                logoBox.top,
                "The branding's logo should be below the cover picture.",
            ).toBeLessThanOrEqual(pictureBox.bottom + kToleranceMm);
            const height = cut.top - cut.bottom;
            expect(
                cut.top - title!.y,
                "The title should be in the top tenth of the cover.",
            ).toBeLessThan(height / 10);
            expect(
                logoBox.bottom - cut.bottom,
                "The branding's logo should be in the bottom tenth of the cover.",
            ).toBeLessThan(height / 10);
        },
    );
});

/** A box on the page being edited, in millimetres from the page's top left corner. */
interface IEditBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/**
 * Where the cover's title, picture and bottom branding are in the Edit tab, and how far its margin
 * box sits from each edge of the finished page (the cut line, when the book uses full bleed), in
 * millimetres from the finished page's top left corner, measured as ratios of the page's own size
 * so that the window's size and the Edit tab's zoom do not matter.
 */
async function measureCoverInEdit(page: Page): Promise<{
    titleText: string;
    brandingPictures: string[];
    margins: { left: number; top: number; right: number; bottom: number };
    marginBox: IEditBox;
    title: IEditBox;
    picture: IEditBox;
    branding: IEditBox;
}> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate(
            (bloomPage, args) => {
                // With full bleed, Bloom draws the page enlarged by the bleed on every side inside its
                // media box, and the finished page is the media box less the bleed: the cut line.
                // The Legacy theme does not give the page's width in --page-width, as the newer
                // themes do (see pageMargins.ts), so the test supplies US Comic's.
                const fullBleed =
                    bloomPage.ownerDocument.body.classList.contains(
                        "bloom-fullBleed",
                    );
                const mediaBox = bloomPage.closest(".bloom-mediaBox");
                if (fullBleed && !mediaBox)
                    throw new Error(
                        "Bloom draws the page with full bleed, but the page has no media box to measure the cut line from.",
                    );
                const outer = (
                    fullBleed ? mediaBox! : bloomPage
                ).getBoundingClientRect();
                const bleedMm = fullBleed ? args.bleedMm : 0;
                const pxPerMm = outer.width / (args.pageWidthMm + 2 * bleedMm);
                const pageBox = {
                    left: outer.left + bleedMm * pxPerMm,
                    top: outer.top + bleedMm * pxPerMm,
                    width: outer.width - 2 * bleedMm * pxPerMm,
                    height: outer.height - 2 * bleedMm * pxPerMm,
                };
                const find = (selector: string) => {
                    const found = bloomPage.querySelector(selector);
                    if (!found)
                        throw new Error(
                            `The cover in the Edit tab has nothing matching ${selector}.`,
                        );
                    return found as HTMLElement;
                };
                const measure = (element: Element) => {
                    const box = element.getBoundingClientRect();
                    return {
                        left: (box.left - pageBox.left) / pxPerMm,
                        top: (box.top - pageBox.top) / pxPerMm,
                        right: (box.right - pageBox.left) / pxPerMm,
                        bottom: (box.bottom - pageBox.top) / pxPerMm,
                    };
                };
                const marginBox = measure(find(".marginBox"));
                const titleEditable = find(
                    '.bookTitle .bloom-editable[lang="en"]',
                );
                const branding = find(
                    '[data-book="cover-branding-bottom-html"]',
                );
                return {
                    titleText: titleEditable.innerText.trim(),
                    // Only pictures a reader sees: loaded, and not hidden by the page's styles.
                    brandingPictures: Array.from(
                        branding.querySelectorAll("img"),
                    )
                        .filter(
                            (img) =>
                                img.naturalWidth > 0 &&
                                img.checkVisibility({
                                    opacityProperty: true,
                                    visibilityProperty: true,
                                }),
                        )
                        .map((img) =>
                            decodeURIComponent(
                                (img.getAttribute("src") ?? "")
                                    .split("/")
                                    .pop() ?? "",
                            ),
                        ),
                    margins: {
                        left: marginBox.left,
                        top: marginBox.top,
                        right: pageBox.width / pxPerMm - marginBox.right,
                        bottom: pageBox.height / pxPerMm - marginBox.bottom,
                    },
                    marginBox,
                    title: measure(find(".bookTitle")),
                    picture: measure(find(".bloom-canvas")),
                    branding: measure(branding),
                };
            },
            { pageWidthMm: kUSComicMm.width, bleedMm: kBleedMm },
        );
}
