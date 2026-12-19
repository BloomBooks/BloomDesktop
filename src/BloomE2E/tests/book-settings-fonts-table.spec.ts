// The Fonts page of the Book and Page Settings dialog lists, for each style and language that the
// book's text uses, the font that the text is drawn in and the first page that uses it. A font that
// a person has just chosen in the Format dialog belongs in that table at once, even when they open
// Book and Page Settings straight from the page where they chose it, without going to another page
// first (BL-17567). Showing the table does not save the page: that happens, as before, when the
// person leaves the page.

import * as fs from "fs";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import {
    cancelBookSettings,
    openBookSettings,
    readFontsTable,
} from "../helpers/bookSettings";
import {
    chooseFont,
    closeFormatDialog,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

const LANGUAGE = "en";
const GROUP = ".bloom-translationGroup";
/** The collection's Default Font for its language. */
const DEFAULT_FONT = "Andika";
/** The font chosen in the Format dialog. It ships with Bloom, so every machine has it. */
const CHOSEN_FONT = "ABeeZee";

test.use({
    collectionSpec: {
        name: "book-settings-fonts-table",
        languages: [LANGUAGE],
        fonts: [DEFAULT_FONT],
    },
});

function readBookFile(bookFolder: string): string {
    return fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
}

/** The fonts that the Fonts table shows for text in the Normal style. */
async function readNormalFonts(page: Page): Promise<string[]> {
    return (await readFontsTable(page))
        .filter((r) => r.styleName === "Normal")
        .map((r) => r.fontName);
}

test("the Fonts table shows a font chosen on the page just before Book and Page Settings opens (BL-17567)", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(240000));
    const page = bloomApp.page;

    // The Book and Page Settings helpers find the dialog and its pages by their English names.
    await step("Show Bloom in English", () =>
        setUiStateViaApi(bloomApp, LANGUAGE, false),
    );

    const book = await step(
        "Make a book with text in the Normal style on a page, and save it by leaving the page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 2);
            const [first, second] = await getContentPages(page);
            await goToPage(page, first.id);
            await typeInGroup(page, GROUP, LANGUAGE, "Some words");
            // Leaving the page is what saves what was typed on it, so that the table has a page
            // with text in the Normal style before the font changes.
            await goToPage(page, second.id);
            await goToPage(page, first.id);
            return { bookFolder: folder, secondPageId: second.id };
        },
    );
    if (!book) throw new Error("The step that makes the book returned none.");
    const { bookFolder, secondPageId } = book;

    await step(
        `Before the change, the table shows Normal text in ${DEFAULT_FONT}`,
        async () => {
            await openBookSettings(page, "Fonts");
            expect(
                await readNormalFonts(page),
                `The Fonts table should show Normal text in ${DEFAULT_FONT}.`,
            ).toEqual([DEFAULT_FONT]);
            await cancelBookSettings(page);
        },
    );

    await step(
        `Give the Normal style ${CHOSEN_FONT} in the Format dialog, staying on the page`,
        async () => {
            await clickInGroup(page, GROUP, LANGUAGE);
            await scrollFormatGearIntoView(page);
            await openFormatDialog(page);
            await showFormatDialogTab(page, "characters");
            await chooseFont(page, CHOSEN_FONT);
            await closeFormatDialog(page);
            // Bloom has the page as it is now; only a save would put it in the book.
            await waitForSnapshotStreamIdle(page);
        },
    );

    await step(
        `Open Book and Page Settings at once: the Fonts table shows Normal text in ${CHOSEN_FONT}`,
        async () => {
            await openBookSettings(page, "Fonts");
            await expect
                .poll(() => readNormalFonts(page), {
                    timeout: slowed(15000),
                    message: `The Fonts table should show the Normal text in ${CHOSEN_FONT}, the font just chosen on the page.`,
                })
                .toEqual([CHOSEN_FONT]);
        },
    );

    // The table reads the page as it stands without saving it, so whatever the dialog is
    // previewing on the page (a page color, say) is not written by showing the Fonts page.
    await step(
        "Showing the Fonts page wrote nothing to the book file",
        async () => {
            expect(
                readBookFile(bookFolder),
                `The book file should not have ${CHOSEN_FONT} before the page is saved.`,
            ).not.toContain(CHOSEN_FONT);
            await cancelBookSettings(page);
        },
    );

    await step(
        `Leaving the page still saves ${CHOSEN_FONT} into the book file`,
        async () => {
            await goToPage(page, secondPageId);
            await expect
                .poll(() => readBookFile(bookFolder), {
                    timeout: slowed(15000),
                    message: `The book file should have ${CHOSEN_FONT} once the page is saved.`,
                })
                .toContain(CHOSEN_FONT);
        },
    );
});
