// The page menu's "Choose Different Layout" keeps what it can of a page's content, warns before
// it would lose any, and with "Change all similar pages in this book to this layout" changes every
// page like the selected one.
//
// Automates the manual test "Choose Different Layout" (Test Case ID 352).
//
// Bloom moves a page's content into the new layout box by box (HtmlDom.MigrateEditableData): text
// boxes (translation groups), pictures (bloom-canvas), videos and widgets, each kind in document
// order, and drops what has no box of its kind to go to. The dialog warns, and keeps "Use This
// Layout" disabled until "Continue anyway" is ticked, when the selected layout has fewer boxes of
// some kind than the page (willLoseData in PageChooserDialog.tsx). The first test goes from Just
// Text to Basic Text & Image, to Image in Middle, and back to Just Text, with text and a picture on
// the page; the second has Moon & Cap's pages changed together to Image on Left.
//
// Image in Middle has two text boxes and one picture, so a page of Basic Text & Image (one of each)
// loses nothing going to it, and Bloom shows no warning. The case expects a warning at that step;
// this test checks instead that the text and the picture both come across and that no warning
// shows, which is what willLoseData works out for that pair of layouts.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    closeAddPageDialog,
    pressUseThisLayout,
    selectPageInAddPageDialog,
    useThisLayoutButton,
} from "../helpers/addPageDialog";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromSourceBook,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import { setPageSize } from "../helpers/pageSize";
import {
    pageListFrame,
    runPageMenuCommand,
    selectPage,
} from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "choose-different-layout", languages: ["en"] },
});

/** The id of Basic Book's "Basic Text & Image" page, the first id in a page's lineage. */
const kBasicTextAndImageId = "adcd48df-e9ab-4a07-afd4-6a24d0398382";

const TEXT_BOX = ".bloom-translationGroup:not(.bloom-imageDescription)";

const TEXT =
    "The kingfisher waits on the branch above the pool, still enough that the water forgets it is there.";

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

/** What the page being edited holds: the text of each English text box, and how many pictures. */
async function readShownContent(
    page: Page,
): Promise<{ texts: string[]; pictureBoxes: number }> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .evaluate((pageDiv) => {
            const texts = Array.from(
                pageDiv.querySelectorAll(
                    ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-editable[lang='en']",
                ),
            )
                .filter((box) => !box.closest(".bloom-canvas"))
                .map((box) =>
                    (box.textContent ?? "").replace(/\s+/g, " ").trim(),
                );
            return {
                texts,
                pictureBoxes: pageDiv.querySelectorAll(".bloom-canvas").length,
            };
        });
}

/**
 * Open Choose Different Layout on the page `pageId` (which is selected first) and select `label`
 * from Basic Book. Returns the dialog.
 */
async function openChooserOn(
    page: Page,
    pageId: string,
    label: string,
): Promise<Locator> {
    await selectPage(page, pageId);
    await runPageMenuCommand(page, pageId, "Choose Different Layout");
    return selectPageInAddPageDialog(page, label, "Basic Book");
}

/** The dialog's "Continue anyway" box, which is there only with the warning of lost content. */
const continueAnyway = (dialog: Locator) =>
    dialog.locator("#convertAnywayCheckbox");

/** The dialog's "Change all similar pages in this book to this layout." box. */
const changeAllSimilar = (dialog: Locator) =>
    dialog.locator("#convertWholeBookCheckbox");

/** The warning that converting to the selected layout will lose content. */
const lossWarning = (dialog: Locator) =>
    dialog.getByText(
        "Converting to this layout will cause some content to be lost.",
    );

/** Check that the dialog does not warn of lost content, and lets the person go ahead. */
async function expectNoLossWarning(dialog: Locator, label: string) {
    await expect(
        useThisLayoutButton(dialog),
        `"Use This Layout" was disabled for "${label}".`,
    ).toBeEnabled();
    await expect(
        continueAnyway(dialog),
        `The dialog asked to continue anyway for "${label}", which has a box for everything on the page.`,
    ).toHaveCount(0);
    await expect(lossWarning(dialog)).toHaveCount(0);
}

test("Choose Different Layout keeps a page's text and picture, and warns before losing the picture [Test Case ID 352]", async ({
    page,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", 1, "Basic Book");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, TEXT_BOX, "en", TEXT);

    // Just Text -> Basic Text & Image: one more box of each kind, so no warning, and the text comes
    // across into the new layout's text box.
    let dialog = await openChooserOn(
        page,
        contentPage.id,
        "Basic Text & Image",
    );
    await expectNoLossWarning(dialog, "Basic Text & Image");
    await pressUseThisLayout(page, dialog);
    expect(
        await readShownContent(page),
        "After changing Just Text to Basic Text & Image, the page should hold the text and an empty picture box.",
    ).toEqual({ texts: [TEXT], pictureBoxes: 1 });

    await chooseImageFile(page, fixtureImage("bird.png"));
    const pictureFile = (await getImagePlacement(page)).fileName;

    // Basic Text & Image -> Just Text would keep the one text box and lose only the picture, so the
    // dialog warns for the picture alone. The dialog is closed without changing the page.
    dialog = await openChooserOn(page, contentPage.id, "Just Text");
    await expect(
        lossWarning(dialog),
        "The dialog did not warn that changing Basic Text & Image, with a picture, to Just Text loses the picture.",
    ).toBeVisible();
    await expect(useThisLayoutButton(dialog)).toBeDisabled();
    await closeAddPageDialog(page);
    expect(
        await readShownContent(page),
        "Closing the dialog changed the page.",
    ).toEqual({ texts: [TEXT], pictureBoxes: 1 });

    // Basic Text & Image -> Image in Middle: two text boxes and a picture, so nothing is lost. The
    // text goes to the first text box and the picture to the picture box.
    dialog = await openChooserOn(page, contentPage.id, "Image in Middle");
    await expectNoLossWarning(dialog, "Image in Middle");
    await pressUseThisLayout(page, dialog);
    expect(
        await readShownContent(page),
        "After changing to Image in Middle, the page should hold the text in its first box, an empty second box, and the picture.",
    ).toEqual({ texts: [TEXT, ""], pictureBoxes: 1 });
    expect(
        (await getImagePlacement(page)).fileName,
        "The picture did not come across to Image in Middle.",
    ).toBe(pictureFile);

    // Image in Middle -> Just Text, as the case does it: one text box fewer and no picture box. The
    // dialog warns, and lets the person go ahead only once they tick "Continue anyway".
    dialog = await openChooserOn(page, contentPage.id, "Just Text");
    await expect(
        lossWarning(dialog),
        "The dialog did not warn that changing a page with a picture to Just Text loses content.",
    ).toBeVisible();
    await expect(
        useThisLayoutButton(dialog),
        `"Use This Layout" was enabled before "Continue anyway" was ticked.`,
    ).toBeDisabled();
    await expect(changeAllSimilar(dialog)).toBeDisabled();
    await continueAnyway(dialog).check();
    await expect(useThisLayoutButton(dialog)).toBeEnabled();
    await pressUseThisLayout(page, dialog);
    // Just Text has one text box: the first box's text stays, and the picture goes.
    expect(
        await readShownContent(page),
        "After changing to Just Text with Continue anyway, the page should hold the text and no picture.",
    ).toEqual({ texts: [TEXT], pictureBoxes: 0 });
});

/** One page of a saved book, as far as this test needs it. */
interface ISavedPage {
    id: string;
    /** The id of the template page the page was first made from. */
    firstAncestor: string;
    /** True when the page is laid out as Image on Left: the picture left, the text right. */
    imageOnLeft: boolean;
    /** The English text of each text box, outside pictures. */
    texts: string[];
    /** The file of each picture, outside buttons. */
    pictures: string[];
}

/** Every page of the book saved in `bookFolder`, read from disk. */
async function readSavedPages(
    page: Page,
    bookFolder: string,
): Promise<ISavedPage[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(dom.querySelectorAll(".bloom-page[id]")).map((p) => {
            const outsidePictures = (e: Element) => !e.closest(".bloom-canvas");
            const split = p.querySelector(".marginBox > .split-pane");
            const left = split?.querySelector(
                ":scope > .split-pane-component.position-left",
            );
            const right = split?.querySelector(
                ":scope > .split-pane-component.position-right",
            );
            const imageOnLeft =
                !!split?.classList.contains("vertical-percent") &&
                !!left?.querySelector(".bloom-canvas") &&
                !left.querySelector(
                    ".bloom-translationGroup:not(.bloom-imageDescription)",
                ) &&
                !!right?.querySelector(".bloom-translationGroup") &&
                !right.querySelector(".bloom-canvas");
            return {
                id: p.id,
                firstAncestor: (p.getAttribute("data-pagelineage") ?? "").split(
                    /[;,]/,
                )[0],
                imageOnLeft,
                texts: Array.from(
                    p.querySelectorAll(
                        ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-editable[lang='en']",
                    ),
                )
                    .filter(outsidePictures)
                    .map((box) =>
                        (box.textContent ?? "").replace(/\s+/g, " ").trim(),
                    ),
                pictures: Array.from(p.querySelectorAll(".bloom-canvas img"))
                    .filter((img) => !img.closest("button"))
                    .map((img) =>
                        decodeURIComponent(
                            (img.getAttribute("src") ?? "").split("?")[0],
                        ),
                    ),
            };
        });
    }, html);
}

test("Change all similar pages turns every page like the selected one into Image on Left [Test Case ID 352]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const bookFolder = await makeBookFromSourceBook(
        page,
        "Sample Shells",
        "The Moon and the Cap",
    );
    await setPageSize(page, "A5Landscape");
    const contentIds = (await getContentPages(page)).map((p) => p.id);
    const before = (await readSavedPages(page, bookFolder)).filter((p) =>
        contentIds.includes(p.id),
    );
    const similar = before.filter(
        (p) => p.firstAncestor === kBasicTextAndImageId,
    );
    const others = before.filter(
        (p) => p.firstAncestor !== kBasicTextAndImageId,
    );
    expect(
        similar[0]?.id,
        "test setup: the book's first content page was made from Basic Text & Image",
    ).toBe(contentIds[0]);
    expect(
        similar.length,
        "test setup: the book has several pages made from Basic Text & Image",
    ).toBeGreaterThan(2);
    expect(
        others.length,
        "test setup: the book has content pages made from other templates (its quiz pages)",
    ).toBeGreaterThan(0);
    expect(
        before.filter((p) => p.imageOnLeft).map((p) => p.id),
        "test setup: no page starts as Image on Left",
    ).toEqual([]);

    const dialog = await openChooserOn(page, contentIds[0], "Image on Left");
    await expectNoLossWarning(dialog, "Image on Left");
    await changeAllSimilar(dialog).check();
    await pressUseThisLayout(page, dialog);

    // Bloom saves the book once it has changed the pages.
    await expect
        .poll(
            async () =>
                (await readSavedPages(page, bookFolder)).find(
                    (p) => p.id === contentIds[0],
                )?.imageOnLeft,
            {
                timeout: slowed(30000),
                message: "The saved book never showed page 1 as Image on Left.",
            },
        )
        .toBe(true);
    const after = await readSavedPages(page, bookFolder);
    const afterOf = (id: string) => after.find((p) => p.id === id);

    for (const [index, old] of similar.entries()) {
        const now = afterOf(old.id);
        const name = `content page ${contentIds.indexOf(old.id) + 1} (the ${index + 1}th made from Basic Text & Image)`;
        expect(now, `${name} is missing from the saved book.`).toBeDefined();
        expect(now!.imageOnLeft, `${name} is not Image on Left.`).toBe(true);
        expect(now!.texts, `${name} did not keep its text.`).toEqual(old.texts);
        expect(now!.pictures, `${name} did not keep its picture.`).toEqual(
            old.pictures,
        );
    }
    for (const old of others) {
        const now = afterOf(old.id);
        expect(
            now?.imageOnLeft,
            `Content page ${contentIds.indexOf(old.id) + 1}, made from another template, was changed too.`,
        ).toBe(false);
        expect(now?.firstAncestor).toBe(old.firstAncestor);
        expect(now?.texts).toEqual(old.texts);
    }
});

/**
 * For each page id, whether its thumbnail in the page list shows Image on Left, judged as
 * readSavedPages judges a saved page: a vertical split with the picture on the left.
 */
async function readThumbnailsImageOnLeft(
    page: Page,
    ids: string[],
): Promise<boolean[]> {
    return pageListFrame(page)
        .locator("body")
        .evaluate(
            (body, pageIds) =>
                pageIds.map((id) => {
                    const split = body.ownerDocument
                        .getElementById(id)
                        ?.querySelector(".marginBox > .split-pane");
                    const left = split?.querySelector(
                        ":scope > .split-pane-component.position-left",
                    );
                    return (
                        !!split?.classList.contains("vertical-percent") &&
                        !!left?.querySelector(".bloom-canvas")
                    );
                }),
            ids,
        );
}

// BL-9718: Bloom changes every similar page but redraws only the selected page's thumbnail.
test("Change all similar pages redraws the thumbnail of every page it changed", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const bookFolder = await makeBookFromSourceBook(
        page,
        "Sample Shells",
        "The Moon and the Cap",
    );
    const contentIds = (await getContentPages(page)).map((p) => p.id);
    const similarIds = (await readSavedPages(page, bookFolder))
        .filter(
            (p) =>
                contentIds.includes(p.id) &&
                p.firstAncestor === kBasicTextAndImageId,
        )
        .map((p) => p.id);
    expect(
        similarIds.length,
        "test setup: the book has several pages made from Basic Text & Image",
    ).toBeGreaterThan(2);
    expect(
        await readThumbnailsImageOnLeft(page, similarIds),
        "test setup: no thumbnail starts as Image on Left",
    ).toEqual(similarIds.map(() => false));

    const dialog = await openChooserOn(page, contentIds[0], "Image on Left");
    await changeAllSimilar(dialog).check();
    await pressUseThisLayout(page, dialog);
    await expect
        .poll(
            async () =>
                (await readSavedPages(page, bookFolder))
                    .filter((p) => similarIds.includes(p.id))
                    .every((p) => p.imageOnLeft),
            {
                timeout: slowed(30000),
                message:
                    "The saved book never showed every similar page as Image on Left.",
            },
        )
        .toBe(true);

    await expect
        .poll(() => readThumbnailsImageOnLeft(page, similarIds), {
            timeout: slowed(15000),
            message:
                "The page list still shows the old layout on some of the pages that Bloom changed.",
        })
        .toEqual(similarIds.map(() => true));
});
