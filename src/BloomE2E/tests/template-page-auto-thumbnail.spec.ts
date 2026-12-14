// When a template's author adds a page to their template, the Add Page dialog shows a thumbnail of
// that page which Bloom makes from the page itself: nobody draws it. Automates the manual test
// "Auto Thumbnail for New Page", which asks for "some reasonable approximation of the new page".
//
// Bloom makes a template page's thumbnail when the Add Page dialog first asks for it, by rendering
// the page, saves it as a PNG in the template's "template" folder, and has the dialog show it in
// place of the placeholder it showed meanwhile. In the template itself, a page saved after its PNG
// was made gets a new PNG the next time the dialog asks (FindOrGenerateThumbnail in
// PageTemplatesApi.cs). Other tests check that a thumbnail is made and shown (Test Case IDs 78 and
// 79); this one checks that it pictures the page: the test gives the new page a colour that no page
// Bloom ships has, and the thumbnail must have the page's shape, that colour all round its margin,
// and the grey bars that Bloom draws for the page's empty text box. Then the page gets another
// colour, and the thumbnail must follow it.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    closeAddPageDialog,
    getAddPageDialogGroups,
    openAddPageDialog,
    readAddPageThumbnailColors,
    type IAddPageThumbnail,
} from "../helpers/addPageDialog";
import {
    addPage,
    editablePageFrame,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setPageBackgroundColor } from "../helpers/bookSettings";
import {
    describeRgba,
    isRgbaClose,
    readImageFileColors,
    type IRgba,
} from "../helpers/paintedPixels";
import { readPngSize } from "../helpers/screenshot";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "template-page-auto-thumbnail",
        languages: ["en"],
    },
});

// The template's title, which is also its folder name. A developer's machine can hold a downloaded
// template called "My Template", Template Starter's own name for a new template, so the test gives
// its template a name of its own.
const TEMPLATE_TITLE = "TC77 Custom Template";
// The page added to the template.
const PAGE_LABEL = "Just Text";
// The page's first colour, and the colour it is changed to. Neither is white, grey or black, so
// neither can come from a thumbnail of some other page or from the placeholder.
const FIRST_COLOR = {
    css: "#1f78c8",
    rgba: { r: 0x1f, g: 0x78, b: 0xc8, a: 255 },
};
const SECOND_COLOR = {
    css: "#e0641c",
    rgba: { r: 0xe0, g: 0x64, b: 0x1c, a: 255 },
};
// How far each channel of a thumbnail pixel may be from the page's colour: a thumbnail is scaled
// down, and its edges blend with what is next to them.
const CHANNEL_TOLERANCE = 12;
// Points 3% in from the thumbnail's edges, five along each side: the page's margin, where nothing
// but the page's colour is drawn.
const EDGE = [0.03, 0.26, 0.5, 0.74, 0.97].flatMap((t) => [
    { x: t, y: 0.03, name: `top edge ${t}` },
    { x: t, y: 0.97, name: `bottom edge ${t}` },
    { x: 0.03, y: t, name: `left edge ${t}` },
    { x: 0.97, y: t, name: `right edge ${t}` },
]);
// Points spread evenly over the thumbnail, 9 by 9, from 5% to 95% of each side.
const GRID = Array.from({ length: 81 }, (_, i) => ({
    x: 0.05 + 0.1125 * (i % 9),
    y: 0.05 + 0.1125 * Math.floor(i / 9),
    name: `point ${i}`,
}));
const POINTS = [...EDGE, ...GRID];
// The grey of the bars that Bloom draws in a page thumbnail where the page has an empty text box
// (GetThumbnailForPage in BookThumbNailer.cs), so that the thumbnail shows where the text goes.
const TEXT_PLACEHOLDER_GREY: IRgba = { r: 128, g: 128, b: 128, a: 255 };
// The share of the grid's points that must show the page's colour, and the share that must show
// the grey bars. "Just Text" is one text box over most of the page: its bars cover about half the
// thumbnail, and the page's colour shows between them and around the box.
const MIN_SHARE_IN_PAGE_COLOR = 0.2;
const MIN_SHARE_IN_TEXT_PLACEHOLDER = 0.15;
// How far the thumbnail's height-to-width ratio may be from the page's.
const ASPECT_TOLERANCE = 0.05;

interface IThumbnailCheck {
    problem: string;
    shown?: IAddPageThumbnail;
}

/** How many of `colors` are close to `color`. */
function countClose(colors: IRgba[], color: IRgba): number {
    return colors.filter((c) => isRgbaClose(c, color, CHANNEL_TOLERANCE))
        .length;
}

/**
 * What is wrong with a thumbnail, from its colours at POINTS, as a picture of the "Just Text" page
 * in `color`; "" when nothing is. Every edge point must be the page's colour, the grid must show
 * both the page's colour and the grey bars of its empty text box, and no point may be `otherColor`.
 */
function describeThumbnailProblem(
    colors: IRgba[],
    color: IRgba,
    otherColor: IRgba,
): string {
    const edge = colors.slice(0, EDGE.length);
    const grid = colors.slice(EDGE.length);
    const problems: string[] = [];
    const offEdge = EDGE.flatMap((point, i) =>
        isRgbaClose(edge[i], color, CHANNEL_TOLERANCE)
            ? []
            : [`${point.name} ${describeRgba(edge[i])}`],
    );
    if (offEdge.length > 0)
        problems.push(
            `its margin is not all the page's colour ${describeRgba(color)}: ${offEdge.join(", ")}`,
        );
    const inColor = countClose(grid, color);
    if (inColor < MIN_SHARE_IN_PAGE_COLOR * GRID.length)
        problems.push(
            `only ${inColor} of ${GRID.length} grid points are the page's colour ${describeRgba(color)}`,
        );
    const inGrey = countClose(grid, TEXT_PLACEHOLDER_GREY);
    if (inGrey < MIN_SHARE_IN_TEXT_PLACEHOLDER * GRID.length)
        problems.push(
            `only ${inGrey} of ${GRID.length} grid points are the grey of the text box's bars`,
        );
    const inOtherColor = countClose(colors, otherColor);
    if (inOtherColor > 0)
        problems.push(
            `${inOtherColor} points are the page's other colour ${describeRgba(otherColor)}`,
        );
    return problems.join("; ");
}

/**
 * Whether the Add Page dialog shows, for the template's page, the PNG thumbnail Bloom saved for it,
 * and that thumbnail pictures the page in `color` and not in `otherColor`. Returns "" as `problem`
 * when it does.
 */
async function checkThumbnail(
    page: Page,
    templateFolder: string,
    thumbnailFile: string,
    color: IRgba,
    otherColor: IRgba,
): Promise<IThumbnailCheck> {
    const groups = await getAddPageDialogGroups(page);
    const group = groups.find(
        (g) =>
            Path.normalize(g.templateBookFolder) ===
            Path.normalize(templateFolder),
    );
    if (!group)
        return {
            problem: `Add Page has no group for the template. Groups: ${groups
                .map((g) => `${g.title} (${g.templateBookFolder})`)
                .join("; ")}`,
        };
    const labels = group.pages.map((p) => p.label);
    if (labels.join() !== PAGE_LABEL)
        return {
            problem: `the template's group shows the pages ${labels.join(", ")}, not only "${PAGE_LABEL}"`,
        };
    const shown = group.pages[0];
    if (!fs.existsSync(thumbnailFile))
        return { problem: `Bloom has not saved ${thumbnailFile}`, shown };
    const bytes = fs.readFileSync(thumbnailFile);
    if (bytes.length < 24)
        return { problem: `Bloom is still writing ${thumbnailFile}`, shown };
    const saved = readPngSize(bytes);
    if (
        !shown.thumbnailLoaded ||
        shown.naturalWidth !== saved.width ||
        shown.naturalHeight !== saved.height
    )
        return {
            problem:
                `the dialog shows a ${shown.naturalWidth}x${shown.naturalHeight} image, ` +
                `not Bloom's ${saved.width}x${saved.height} thumbnail`,
            shown,
        };
    const colors = await readAddPageThumbnailColors(
        page,
        shown.imageUrl,
        POINTS,
    );
    if (!colors)
        return {
            problem: `the dialog changed the thumbnail's image while it was being read`,
            shown,
        };
    const problem = describeThumbnailProblem(colors, color, otherColor);
    return {
        problem: problem ? `the thumbnail shown: ${problem}` : "",
        shown,
    };
}

/**
 * Wait until Add Page shows a thumbnail of the template's page in `color`, and check that the
 * thumbnail has the page's shape and that the file Bloom saved is that same picture.
 */
async function expectThumbnailInColor(
    page: Page,
    templateFolder: string,
    thumbnailFile: string,
    pageAspect: number,
    color: IRgba,
    otherColor: IRgba,
): Promise<void> {
    let last: IThumbnailCheck = { problem: "" };
    await expect
        .poll(
            async () => {
                last = await checkThumbnail(
                    page,
                    templateFolder,
                    thumbnailFile,
                    color,
                    otherColor,
                );
                return last.problem;
            },
            {
                timeout: slowed(120000),
                message: `Add Page never showed a thumbnail of the template's page in ${describeRgba(color)}`,
            },
        )
        .toBe("");
    const shown = last.shown!;
    expect(
        Math.abs(shown.naturalHeight / shown.naturalWidth - pageAspect),
        `the thumbnail is ${shown.naturalWidth}x${shown.naturalHeight}, not the shape of the page ` +
            `(height ${pageAspect.toFixed(3)} times its width)`,
    ).toBeLessThan(ASPECT_TOLERANCE);
    const savedColors = await readImageFileColors(page, thumbnailFile, POINTS);
    expect(
        describeThumbnailProblem(savedColors, color, otherColor),
        `the thumbnail Bloom saved at ${thumbnailFile} does not picture the page`,
    ).toBe("");
}

/** Go to the page, give it `color`, and leave it, so that Bloom saves it. Returns its height/width. */
async function colorPage(
    page: Page,
    pageId: string,
    color: string,
): Promise<number> {
    await goToPage(page, pageId);
    await setPageBackgroundColor(page, color);
    const size = await editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate((e) => {
            const box = e.getBoundingClientRect();
            return { width: box.width, height: box.height };
        });
    const cover = (await getPages(page)).find((p) => !p.isContentPage);
    expect(cover, "the template has no front matter page").toBeDefined();
    await goToPage(page, cover!.id);
    return size.height / size.width;
}

test("Add Page shows a thumbnail that Bloom made of a template's new page, and remakes it when the page changes [Test Case ID 77]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    // The Add Page helpers find the dialog and its buttons by their English wording, and a freshly
    // launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const templateFolder = await step(
        "Make a template with Template Starter and give it a title",
        async () => {
            await makeBookFromTemplate(page, "Template Starter");
            // The template's title is the "Template Title" box of its "About" page. Leaving that
            // page saves it, and Bloom then renames the folder to match; wait for that before
            // adding pages, so the rename does not land in the middle of an add.
            const pages = await getPages(page);
            const aboutPage = pages.find((p) => p.caption === "About");
            expect(
                aboutPage,
                `Template Starter made a book with no "About" page. Its pages: ` +
                    pages.map((p) => p.caption).join(", "),
            ).toBeDefined();
            await goToPage(page, aboutPage!.id);
            await typeInGroup(page, ".title", "en", TEMPLATE_TITLE);
            await goToPage(page, pages[0].id);
            const folder = await findBookFolder(page, TEMPLATE_TITLE);
            expect(
                Path.basename(folder),
                "Bloom did not rename the template's folder to match its new title",
            ).toBe(TEMPLATE_TITLE);
            return folder;
        },
    );
    if (!templateFolder) throw new Error("No template was made.");
    const thumbnailFile = Path.join(
        templateFolder,
        "template",
        `${PAGE_LABEL}.png`,
    );

    const added = await step(
        "Add a page to the template and give it a colour",
        async () => {
            await addPage(page, PAGE_LABEL, 1, "Basic Book");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.map((p) => p.caption),
                "the template did not end up with the page added to it",
            ).toEqual([PAGE_LABEL]);
            const pageAspect = await colorPage(
                page,
                contentPages[0].id,
                FIRST_COLOR.css,
            );
            return { pageId: contentPages[0].id, pageAspect };
        },
    );
    if (!added) throw new Error("No page was added.");

    await step(
        "Open Add Page in the template, and check that it shows a thumbnail Bloom made of the new page",
        async () => {
            expect(
                fs.existsSync(thumbnailFile),
                "the template has a thumbnail of its page before Bloom was asked for one",
            ).toBe(false);
            await openAddPageDialog(page);
            await expectThumbnailInColor(
                page,
                templateFolder,
                thumbnailFile,
                added.pageAspect,
                FIRST_COLOR.rgba,
                SECOND_COLOR.rgba,
            );
            await closeAddPageDialog(page);
        },
    );

    await step(
        "Give the page another colour, and check that Add Page shows a new thumbnail in that colour",
        async () => {
            const pageAspect = await colorPage(
                page,
                added.pageId,
                SECOND_COLOR.css,
            );
            await openAddPageDialog(page);
            await expectThumbnailInColor(
                page,
                templateFolder,
                thumbnailFile,
                pageAspect,
                SECOND_COLOR.rgba,
                FIRST_COLOR.rgba,
            );
            await closeAddPageDialog(page);
        },
    );
});
