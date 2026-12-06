// A collection's customCollectionStyles.css and a book's customBookStyles.css reach the pages
// Bloom shows for editing.
//
// A person customizes how books look by putting CSS in one of two files: customCollectionStyles.css
// in the collection's folder, for every book of the collection, and customBookStyles.css in a
// book's own folder, for that book alone. Bloom links both into each page it shows, after its own
// stylesheets, and puts the book's file after the collection's, so that a rule in the book's file
// wins over the same rule in the collection's (BookStorage.OrderedPrefixesOfCssFilesToSortAfterUnknownStylesheets).
//
// The test makes two books, then, with Bloom stopped, writes a collection stylesheet that makes the
// text of every text box italic and green, and a stylesheet for the first book that makes its text
// blue. Started again, Bloom must show the first book's text italic and blue, and the second
// book's text italic and green. Both stylesheets carry the marker that says they were written for
// Bloom's appearance system, and touch no .marginBox layout, so Bloom keeps the books on the
// Default theme and uses them as they are (AppearanceSettings.MayBeIncompatible).
//
// Automates the manual test "Custom Book Stylesheets" (Test Case ID 655).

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
    collectionSpec: { name: "custom-stylesheets", languages: ["en"] },
});

// The colors the stylesheets give text, as getComputedStyle reports them.
const kCollectionColor = "rgb(0, 128, 0)";
const kBookColor = "rgb(0, 0, 255)";

// The selector both stylesheets use, so that only their order decides which color wins.
const kTextBoxSelector = ".bloom-page .bloom-translationGroup .bloom-editable";

// The comment that tells Bloom a stylesheet was written for its appearance system (6.0 and up).
const kAppearanceMarker = "/* compatibleWithAppearanceVersion: 6.0 */";

const kCollectionCss = `${kAppearanceMarker}
${kTextBoxSelector} {
    font-style: italic;
    color: ${kCollectionColor};
}
`;

const kBookCss = `${kAppearanceMarker}
${kTextBoxSelector} {
    color: ${kBookColor};
}
`;

/** How the English text box of the content page Bloom is showing is drawn. */
interface ITextLook {
    color: string;
    fontStyle: string;
}

/** Show the book's first content page in the Edit tab and read how its text box is drawn. */
async function readContentPageText(
    page: Page,
    bookFolder: string,
): Promise<ITextLook> {
    await editBook(page, bookFolder);
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    const box = editablePageFrame(page)
        .locator('.bloom-translationGroup .bloom-editable[lang="en"]')
        .first();
    await box.waitFor({ state: "visible", timeout: slowed(30000) });
    return box.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.color, fontStyle: style.fontStyle };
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

test("custom collection and book stylesheets style the pages Bloom shows [Test Case ID 655]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const books = await step(
        "Make two books, each with a content page",
        async () => {
            const styledBook = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const otherBook = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            expect(
                otherBook,
                "test setup: the two books should have folders of their own",
            ).not.toBe(styledBook);
            return { styledBook, otherBook };
        },
    );
    if (!books) throw new Error("The books were not made.");
    const { styledBook, otherBook } = books;

    await step(
        "Check neither book's text is yet italic, green or blue",
        async () => {
            for (const bookFolder of [styledBook, otherBook]) {
                const look = await readContentPageText(page, bookFolder);
                expect(
                    look.fontStyle,
                    `the font-style of ${Path.basename(bookFolder)} before any custom stylesheet`,
                ).toBe("normal");
                expect(
                    [kCollectionColor, kBookColor],
                    `the color of ${Path.basename(bookFolder)} before any custom stylesheet`,
                ).not.toContain(look.color);
            }
        },
    );

    const shell = await step(
        "Add a collection stylesheet and a stylesheet for the first book, and restart Bloom",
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
                fs.writeFileSync(
                    Path.join(styledBook, "customBookStyles.css"),
                    kBookCss,
                    "utf8",
                );
            }),
    );
    if (!shell) throw new Error("Bloom did not start again.");

    await step(
        "Check the first book's text is italic, from the collection, and blue, from the book",
        async () => {
            const look = await readContentPageText(shell, styledBook);
            const stylesheets = await readLinkedStylesheets(shell);
            expect(
                stylesheets,
                "the stylesheets linked into the first book's page",
            ).toEqual(
                expect.arrayContaining([
                    "customCollectionStyles.css",
                    "customBookStyles.css",
                ]),
            );
            expect(
                stylesheets.indexOf("customBookStyles.css"),
                "the book's stylesheet should come after the collection's",
            ).toBeGreaterThan(
                stylesheets.indexOf("customCollectionStyles.css"),
            );
            expect(
                look.fontStyle,
                "the collection stylesheet's font-style should reach the first book",
            ).toBe("italic");
            expect(
                look.color,
                "the book stylesheet's color should win over the collection stylesheet's",
            ).toBe(kBookColor);
            expect(
                (await getBookAppearance(shell)).cssThemeName,
                "Bloom should keep the book on the Default theme",
            ).toBe("default");
        },
    );

    await step(
        "Check the second book's text is italic and green, from the collection alone",
        async () => {
            const look = await readContentPageText(shell, otherBook);
            const stylesheets = await readLinkedStylesheets(shell);
            expect(
                stylesheets,
                "the stylesheets linked into the second book's page",
            ).toContain("customCollectionStyles.css");
            expect(
                stylesheets,
                "the second book has no stylesheet of its own",
            ).not.toContain("customBookStyles.css");
            expect(look.fontStyle).toBe("italic");
            expect(look.color).toBe(kCollectionColor);
        },
    );
});
