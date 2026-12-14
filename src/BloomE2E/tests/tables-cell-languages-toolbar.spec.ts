// A table's text cells and the toolbar's language menu (BL-17105). A cell shows the languages
// ticked in its own Languages menu, whatever the toolbar shows, while an ordinary text box goes on
// following the toolbar. When the toolbar leaves out the collection's first language, Bloom has to
// make a cell a box for it that the rest of the book does not use, and that box has to take typing
// and formatting like any other.
//
// The Language submenu of a Text Block on a custom cover is tested here too, with the toolbar
// putting the collection's second language first, because that is the toolbar these tests already
// set up.
//
// The tests are serial and share one book: each starts from the state the one before it left, so
// the first failure is the one to read. Tables are a Pro-tier feature behind the "tables"
// experiment; see tables-core.spec.ts for why the collection is given both this way.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    getContentLanguages,
    getPages,
    goToPage,
    reloadPageBeingEdited,
    setContentLanguages,
} from "../helpers/bookMaking";
import {
    chooseCanvasElementLanguage,
    dragPaletteItemOntoCanvas,
    getCanvasElementLanguageChoices,
    getCanvasElementTextBoxes,
    makeCanvasElementTextBold,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import {
    cellTextBox,
    getCellLanguages,
    getCellText,
    getTableCellLanguages,
    makeBookWithTableOnCanvasPage,
    toggleCellLanguageInCellMenu,
    typeInCell,
    waitForTableAttached,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-languages-toolbar",
        languages: ["en", "fr", "es"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test.describe.configure({ mode: "serial" });

/** Make all the text in one language's box of a cell bold with Control+B, as a person does. */
async function makeCellTextBold(
    page: Page,
    row: number,
    column: number,
    languageTag: string,
): Promise<void> {
    const box = await cellTextBox(page, row, column, languageTag);
    await box.press("Control+a");
    await box.press("Control+b");
    await expect(
        box.locator("strong, b").first(),
        `Control+B should have made the "${languageTag}" text in the cell at row ${row}, ` +
            `column ${column} bold.`,
    ).toBeVisible({ timeout: slowed(15000) });
}

/** The languages that a canvas element is showing, in order. */
async function getShownLanguages(page: Page, index: number): Promise<string[]> {
    return (await getCanvasElementTextBoxes(page, index))
        .filter((box) => box.shown)
        .map((box) => box.language);
}

/** The index of the Text Block that the second test drops onto the page. */
let textBlock = -1;

/** The index of the Text Block that the third test drops onto the custom cover. */
let coverTextBlock = -1;

test.describe("a table's text cells and the toolbar's languages", () => {
    test("with the toolbar showing only L2, a new table's cells get an L1 box that takes typing and bold, after a reload too", async ({
        page,
        step,
    }) => {
        // This test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step(
            "Make a book whose toolbar shows only French, the collection's L2, with a table",
            async () => {
                await makeBookWithTableOnCanvasPage(page, ["fr"]);
                expect(
                    await getContentLanguages(page),
                    "The toolbar should leave out English, the collection's L1.",
                ).toEqual(["fr"]);
            },
        );

        await step(
            "Check every cell shows English, and type and bold it",
            async () => {
                expect(await getTableCellLanguages(page)).toEqual([
                    [["en"], ["en"]],
                    [["en"], ["en"]],
                ]);
                await typeInCell(page, 0, 0, "en", "Apple");
                await makeCellTextBold(page, 0, 0, "en");
            },
        );

        await step("Leave the page and come back", async () => {
            await reloadPageBeingEdited(page);
            await waitForTableAttached(page);
            expect(
                await getCellLanguages(page, 0, 0),
                "The saved cell should still show English.",
            ).toEqual(["en"]);
            expect(await getCellText(page, 0, 0, "en")).toBe("Apple");
            await expect(
                (await cellTextBox(page, 0, 0, "en"))
                    .locator("strong, b")
                    .first(),
                "The bold made before the page was saved should still be there.",
            ).toBeVisible();
        });

        await step(
            "Type and bold in another cell after the reload",
            async () => {
                await typeInCell(page, 1, 1, "en", "Pear");
                await makeCellTextBold(page, 1, 1, "en");
            },
        );
    });

    test("changing the toolbar's languages leaves the table's cells as they are, while a Text Block follows it", async ({
        page,
        step,
    }) => {
        const cellsBefore = await step(
            "Tick L3 in one cell, and add a Text Block",
            async () => {
                // One cell that shows a language besides L1, so that a toolbar change that
                // reached the cells would show in more than one way.
                await toggleCellLanguageInCellMenu(page, 0, 1, "L3");
                expect(await getCellLanguages(page, 0, 1)).toEqual([
                    "en",
                    "es",
                ]);
                textBlock = await dragPaletteItemOntoCanvas(page, "none", {
                    xFraction: 0.3,
                    yFraction: 0.85,
                });
                expect(
                    await getShownLanguages(page, textBlock),
                    "A new Text Block should show the toolbar's first language.",
                ).toEqual(["fr"]);
                return await getTableCellLanguages(page);
            },
        );
        if (!cellsBefore)
            throw new Error("The cells' languages were never read.");

        // Each toolbar is a change from the one before it, ending with French first again.
        const toolbars = [
            ["en"],
            ["en", "fr"],
            ["en", "fr", "es"],
            ["fr", "es"],
        ];
        for (const toolbar of toolbars) {
            await step(
                `Show ${toolbar.join(" and ")} on the toolbar`,
                async () => {
                    await setContentLanguages(page, toolbar);
                    await waitForTableAttached(page);
                    expect(await getContentLanguages(page)).toEqual(toolbar);
                    expect(
                        await getTableCellLanguages(page),
                        `With ${toolbar.join(" and ")} on the toolbar, every cell should still show ` +
                            `the languages ticked in its own menu.`,
                    ).toEqual(cellsBefore);
                    expect(
                        await getShownLanguages(page, textBlock),
                        "The Text Block should show the toolbar's first language.",
                    ).toEqual([toolbar[0]]);
                },
            );
        }
    });

    // The toolbar puts French, the collection's L2, first. The submenu's "Normal" setting (V)
    // and its L2 setting (N1) would then both show French, so French is listed once, and English,
    // which the toolbar leaves out, not at all (languageMenuItem.test.ts). What is chosen has to
    // show at once and still show after the page is saved and loaded again.
    test("with L2 first on the toolbar, a Text Block's Language submenu shows each choice at once and after a reload", async ({
        page,
        step,
    }) => {
        await step(
            "Give the cover a custom layout, and add a Text Block to it",
            async () => {
                // The Language submenu is offered only on a page with a custom layout.
                const cover = (await getPages(page))[0];
                await goToPage(page, cover.id);
                await choosePageLayout(page, "Custom");
                coverTextBlock = await dragPaletteItemOntoCanvas(page, "none");
            },
        );

        await step("Read the Language submenu's choices", async () => {
            await selectCanvasElement(page, coverTextBlock);
            expect(await getCanvasElementLanguageChoices(page)).toEqual([
                "French",
                "Spanish",
            ]);
        });

        for (const { name, tag, text } of [
            { name: "Spanish", tag: "es", text: "Manzana" },
            { name: "French", tag: "fr", text: "Pomme" },
        ]) {
            await step(`Choose ${name}, type and bold`, async () => {
                await selectCanvasElement(page, coverTextBlock);
                await chooseCanvasElementLanguage(page, name, tag);
                expect(await getShownLanguages(page, coverTextBlock)).toEqual([
                    tag,
                ]);
                await typeInCanvasElement(page, text);
                await makeCanvasElementTextBold(page);
            });

            await step(
                `Leave the page and come back, and check ${name} still shows`,
                async () => {
                    await reloadPageBeingEdited(page);
                    expect(
                        await getShownLanguages(page, coverTextBlock),
                        `The Text Block should still show ${name} after the page was saved.`,
                    ).toEqual([tag]);
                    const box = (
                        await getCanvasElementTextBoxes(page, coverTextBlock)
                    ).find((b) => b.language === tag);
                    expect(box?.text).toBe(text);
                    expect(
                        box?.hasEditor,
                        `The ${name} box should still take typing and formatting.`,
                    ).toBe(true);
                },
            );
        }
    });
});
