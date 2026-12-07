// Checks a book that already holds a table in the text of a text box (BL-17178): a table between
// two paragraphs of one language's text, whose cells hold text boxes of their own. Bloom has no
// command yet that inserts such a table, so each test writes one into its book's file
// (putTableInTextInSavedBook), as a book made by a newer Bloom would hold it.
//
// What is typed in a cell must survive leaving the page and coming back, also when the table is in
// the second language's text, and the text box's own undo (Ctrl+Z, the Undo button, Ctrl+Y) must
// change only the box's own text, never what the cells hold, and leave the box working.
//
// Each test makes its own book, so that none depends on what another did.

import { type Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import {
    addPage,
    editBook,
    getContentPages,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getCellText, typeInCellKeyByKey } from "../helpers/tables";
import {
    clickAfterText,
    getTextBoxLayout,
    putTableInTextInSavedBook,
} from "../helpers/tablesInText";
import { clickUndoButton } from "../helpers/undo";
import { switchTab } from "../helpers/workspace";

// Tables need a subscription and the experimental Tables feature, as for the other table tests.
test.use({
    collectionSpec: {
        name: "tables-in-text",
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

const GROUP = ".bloom-translationGroup";
const LANG = "en";
// The collection's second language.
const SECOND_LANG = "fr";
const ABOVE = "The kingfisher waits.";
const BELOW = "The heron fishes.";
// How getTextBoxLayout lists the text box with the table between its two paragraphs.
const LAYOUT = [`P:${ABOVE}`, "[table]", `P:${BELOW}`];

/**
 * Make a book with one Just Text page whose `languageTag` text box holds ABOVE, a table and BELOW,
 * and show that page. For the second language, the book shows both languages. Bloom is restarted to
 * put the table in, so use the page this returns, not the old one.
 */
async function makePageWithTableInText(
    page: Page,
    bloomApp: IBloomApp,
    languageTag = LANG,
): Promise<Page> {
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const pageId = (await getContentPages(page))[0].id;
    await goToPage(page, pageId);
    if (languageTag === SECOND_LANG)
        await setContentLanguages(page, [LANG, SECOND_LANG]);
    await typeInGroup(page, GROUP, languageTag, ABOVE);
    // Leaving the book saves it.
    await switchTab(page, "collection");
    const shell = await bloomApp.restart(() =>
        putTableInTextInSavedBook(
            bookFolder,
            pageId,
            ABOVE,
            BELOW,
            languageTag,
        ),
    );
    await editBook(shell, bookFolder);
    await goToPage(shell, pageId);
    expect(
        await getTextBoxLayout(shell, GROUP, languageTag),
        "test setup: the page should open with the table between the paragraphs",
    ).toEqual(LAYOUT);
    return shell;
}

/** Wait until the paragraph that starts the text box's text holds exactly `text`. */
async function expectTextAbove(page: Page, text: string): Promise<void> {
    await expect(
        groupTextBox(page, GROUP, LANG).locator("> p").first(),
    ).toHaveText(text, { timeout: 15000 });
}

test("A table in the second language's text keeps what was typed in its cell after leaving the page and coming back", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    let shell = page;
    await step(
        "Open a page that shows English and French, with a table in its French text",
        async () => {
            shell = await makePageWithTableInText(page, bloomApp, SECOND_LANG);
        },
    );

    await step("Type in a cell, leave the page and come back", async () => {
        // A cell shows the collection's first language, whatever the language of the text
        // the table is in.
        await typeInCellKeyByKey(shell, 0, 0, LANG, "Bird");
        await reloadPageBeingEdited(shell);
    });

    expect(await getTextBoxLayout(shell, GROUP, SECOND_LANG)).toEqual(LAYOUT);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");
});

test("Ctrl+Z in the text above a table undoes only that typing, and the cell keeps its text", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    let shell = page;
    await step("Open a page with a table in its text", async () => {
        shell = await makePageWithTableInText(page, bloomApp);
    });

    await step("Type in the text above the table, then in a cell", async () => {
        await clickAfterText(shell, GROUP, LANG, ABOVE);
        await shell.keyboard.type(" Now");
        await expectTextAbove(shell, `${ABOVE} Now`);
        await typeInCellKeyByKey(shell, 0, 0, LANG, "Bird");
    });

    await step(
        "Click in the text above the table and press Ctrl+Z",
        async () => {
            await clickAfterText(shell, GROUP, LANG, `${ABOVE} Now`);
            await shell.keyboard.press("Control+z");
        },
    );

    await expectTextAbove(shell, ABOVE);
    expect(await getTextBoxLayout(shell, GROUP, LANG)).toEqual(LAYOUT);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");
});

test("The Undo button, then Ctrl+Y and Ctrl+Z, after typing in a cell, change only the box's own text and leave it working", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    let shell = page;
    await step("Open a page with a table in its text", async () => {
        shell = await makePageWithTableInText(page, bloomApp);
    });

    await step("Type in the text above the table, then in a cell", async () => {
        await clickAfterText(shell, GROUP, LANG, ABOVE);
        await shell.keyboard.type(" Now");
        await expectTextAbove(shell, `${ABOVE} Now`);
        await typeInCellKeyByKey(shell, 0, 0, LANG, "Bird");
    });

    await step("Click in the text above the table and click Undo", async () => {
        await clickAfterText(shell, GROUP, LANG, `${ABOVE} Now`);
        await clickUndoButton(shell);
    });
    await expectTextAbove(shell, ABOVE);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");

    await step("Press Ctrl+Y", () => shell.keyboard.press("Control+y"));
    await expectTextAbove(shell, `${ABOVE} Now`);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");

    await step("Press Ctrl+Z", () => shell.keyboard.press("Control+z"));
    await expectTextAbove(shell, ABOVE);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");

    await step("Type in the text above the table again", async () => {
        await clickAfterText(shell, GROUP, LANG, ABOVE);
        await shell.keyboard.type(" Again");
    });
    await expectTextAbove(shell, `${ABOVE} Again`);
    expect(await getTextBoxLayout(shell, GROUP, LANG)).toEqual([
        `P:${ABOVE} Again`,
        "[table]",
        `P:${BELOW}`,
    ]);
    expect(await getCellText(shell, 0, 0, LANG)).toBe("Bird");
});
