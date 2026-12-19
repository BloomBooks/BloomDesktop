// A rule in a collection's customCollectionStyles.css wins over the default that appearance.css
// gives the same setting.
//
// Each book's appearance.css sets defaults for the settings a person may change, such as the
// gutter (--page-gutter: 0mm) and how far the page number sits from the bottom of the page
// (--pageNumber-bottom: 15px), with selectors as plain as `.bloom-page`. A person who writes the
// same setting in customCollectionStyles.css, with an equally plain selector, wins only because
// Bloom links the collection's stylesheet after appearance.css
// (BookStorage.OrderedPrefixesOfCssFilesToSortAfterUnknownStylesheets). Before BL-14467 it was
// linked before, and appearance.css quietly undid the person's rule.
//
// The test makes a book with a numbered content page and measures, in the Edit tab, the page's
// padding on its gutter side and the distance of its page number from the bottom. Then, with Bloom
// stopped, it writes a collection stylesheet with the settings of BL-14467 (a 50mm gutter, the page
// number 20mm from the bottom), on appearance.css's own `.bloom-page`, and starts Bloom again. The gutter-side padding must have grown by
// 50mm, and the page number must sit 20mm from the bottom. The stylesheet carries the marker that
// says it was written for Bloom's appearance system, and touches no .marginBox layout, so Bloom
// keeps the book on the Default theme and uses it as it is (AppearanceSettings.MayBeIncompatible).
//
// Automates the manual test "Style Order Versus Appearance" (Test Case ID 769).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    editBook,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { getBookAppearance } from "../helpers/bookSettings";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "collection-styles-order", languages: ["en"] },
});

// CSS pixels in a millimetre.
const kPxPerMm = 96 / 25.4;

// The settings of BL-14467, which appearance.css also sets.
const kGutterMm = 50;
const kPageNumberBottomMm = 20;

// The comment that tells Bloom a stylesheet was written for its appearance system (6.0 and up).
const kAppearanceMarker = "/* compatibleWithAppearanceVersion: 6.0 */";

// Both settings go on `.bloom-page`, the selector on which appearance.css sets their defaults, so
// that only the order of the two stylesheets decides which wins. (BL-14467 put the page number's
// on `.numberedPage:after`, which sets it on the page number itself and so wins over the default
// that the page number inherits from `.bloom-page`, whatever the order.)
const kCollectionCss = `${kAppearanceMarker}
.bloom-page {
    --page-gutter: ${kGutterMm}mm;
    --pageNumber-bottom: ${kPageNumberBottomMm}mm;
}
`;

/** Where Bloom lays out the content page it is showing, in CSS pixels. */
interface IPageLayout {
    /** The page's padding on the side next to the binding, where the gutter goes. */
    gutterSidePadding: number;
    /** How far the bottom of the page number is from the bottom of the page. */
    pageNumberBottom: number;
}

/** Show the book's first content page in the Edit tab and measure its gutter and page number. */
async function readContentPageLayout(
    page: Page,
    bookFolder: string,
): Promise<IPageLayout> {
    await editBook(page, bookFolder);
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    const bloomPage = editablePageFrame(page).locator(
        `.bloom-page[id="${contentPage.id}"]`,
    );
    await bloomPage.waitFor({ state: "visible", timeout: slowed(30000) });
    return bloomPage.evaluate((element) => {
        if (!element.classList.contains("numberedPage"))
            throw new Error(
                `test setup: the content page should show a page number, but its classes are "${element.className}"`,
            );
        // The gutter is on the right of a left-hand page and on the left of a right-hand page
        // (basePage.less).
        const isLeftHandPage = element.classList.contains("side-left");
        if (!isLeftHandPage && !element.classList.contains("side-right"))
            throw new Error(
                `test setup: the content page should be a left- or right-hand page, but its classes are "${element.className}"`,
            );
        const style = getComputedStyle(element);
        return {
            gutterSidePadding: parseFloat(
                isLeftHandPage ? style.paddingRight : style.paddingLeft,
            ),
            pageNumberBottom: parseFloat(
                getComputedStyle(element, "::after").bottom,
            ),
        };
    });
}

/** The file names of the stylesheets linked into the page Bloom is showing, in order. */
async function readLinkedStylesheets(page: Page): Promise<string[]> {
    return editablePageFrame(page)
        .locator('link[rel="stylesheet"]')
        .evaluateAll((links) =>
            links.map((link) => {
                const href = link.getAttribute("href") ?? "";
                return href.split("?")[0].split("/").pop() ?? "";
            }),
        );
}

test("customCollectionStyles.css wins over the defaults in appearance.css [Test Case ID 769]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const bookFolder = await step(
        "Make a book with a content page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            return folder;
        },
    );
    if (!bookFolder) throw new Error("The book was not made.");

    const before = await step(
        "Measure the content page's gutter and page number with appearance.css's defaults",
        () => readContentPageLayout(page, bookFolder),
    );
    if (!before) throw new Error("The content page was not measured.");

    const shell = await step(
        "Add a collection stylesheet that sets the gutter and the page number's position, and restart Bloom",
        () =>
            bloomApp.restart(() => {
                fs.writeFileSync(
                    Path.join(
                        bloomApp.collectionDir,
                        "customCollectionStyles.css",
                    ),
                    kCollectionCss,
                    "utf8",
                );
            }),
    );
    if (!shell) throw new Error("Bloom did not start again.");

    await step(
        "Check the collection stylesheet's gutter and page number position win over appearance.css",
        async () => {
            const after = await readContentPageLayout(shell, bookFolder);
            const stylesheets = await readLinkedStylesheets(shell);
            expect(
                stylesheets,
                "the stylesheets linked into the content page",
            ).toEqual(
                expect.arrayContaining([
                    "appearance.css",
                    "customCollectionStyles.css",
                ]),
            );
            expect(
                stylesheets.indexOf("customCollectionStyles.css"),
                "the collection's stylesheet should come after appearance.css",
            ).toBeGreaterThan(stylesheets.indexOf("appearance.css"));
            expect(
                (await getBookAppearance(shell)).cssThemeName,
                "Bloom should keep the book on the Default theme",
            ).toBe("default");
            expect(
                after.gutterSidePadding - before.gutterSidePadding,
                `the padding on the gutter side should grow by the collection's ${kGutterMm}mm gutter (it was ${before.gutterSidePadding}px)`,
            ).toBeCloseTo(kGutterMm * kPxPerMm, 0);
            expect(
                after.pageNumberBottom,
                `the page number should sit ${kPageNumberBottomMm}mm from the bottom, as the collection says (it was ${before.pageNumberBottom}px)`,
            ).toBeCloseTo(kPageNumberBottomMm * kPxPerMm, 0);
        },
    );
});
