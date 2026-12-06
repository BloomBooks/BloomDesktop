// Switching Bloom's UI to another language localizes the areas that have, at one time or another,
// stayed in English after a switch - the manual case "Check UI In Another Language" (Test Case ID
// 656). The Notion card asks for "a few areas of UI" and points at the bugs that came of it; the
// areas checked here are those bugs' areas plus the ones the older written-out version of the case
// walks through:
//
//  - the three workspace tabs;
//  - the book pane's "Edit this book" button (BL-10429: it kept its English label);
//  - a toolbox tool's heading (BL-10430: the toolbox kept its English);
//  - the "Change Layout" switch above a page (BL-12413: it was never localized);
//  - the BloomPUB screen's banner title on the Publish tab.
//
// ui-language.spec.ts (Test Case ID 69) checks the Collections tab's strings, one per way localized
// text reaches the web UI; this test goes through the Edit and Publish tabs as well. It uses
// Spanish, as the written-out case does: every string checked here has an approved, final Spanish
// translation in DistFiles/localization/es/Bloom.xlf, so it shows while only approved translations
// do (a fresh Bloom's setting). It then goes back to English, where every area must read English
// again.
//
// The UI language is a user setting, and this Bloom keeps its own (the launch fixture gives it a
// fresh user-settings folder), so the test changes it freely and has nothing to put back.

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import type { IBloomApp } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    bookPaneEditButton,
    clickBookTile,
    listEditableBooks,
} from "../helpers/collection";
import { changeLayoutSwitch } from "../helpers/origami";
import {
    publishScreenBannerTitle,
    selectPublishDestination,
} from "../helpers/publish";
import {
    enableToolForBook,
    expandToolByHeader,
    toolHeaderLocator,
} from "../helpers/toolbox";
import { chooseUiLanguage, setUiStateViaApi } from "../helpers/uiLanguage";
import {
    switchTab,
    waitForActiveTab,
    workspaceTab,
} from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "ui-another-language", languages: ["en"] },
});

/** What each checked area reads in one UI language. */
interface IAreaStrings {
    collectionsTab: string;
    editTab: string;
    publishTab: string;
    /** The book pane's button for a book in the editable collection (CollectionTab.EditBookButton). */
    editThisBook: string;
    /** The Talking Book tool's accordion heading (EditTab.Toolbox.TalkingBookTool). */
    talkingBookTool: string;
    /** The switch above a page that allows a custom layout (EditTab.CustomPage.ChangeLayout). */
    changeLayout: string;
    /** The BloomPUB screen's banner title (PublishTab.BloomPUB.BannerTitle). */
    bloomPubBanner: string;
}

const english: IAreaStrings = {
    collectionsTab: "Collections",
    editTab: "Edit",
    publishTab: "Publish",
    editThisBook: "Edit this book",
    talkingBookTool: "Talking Book Tool",
    changeLayout: "Change Layout",
    bloomPubBanner: "Publish as BloomPUB",
};

const spanish: IAreaStrings = {
    collectionsTab: "Colecciones",
    editTab: "Editar",
    publishTab: "Publicar",
    editThisBook: "Editar este libro",
    talkingBookTool: "Herramienta de Audiolibros",
    changeLayout: "Cambiar el diseño",
    bloomPubBanner: "Publicar como BloomPUB",
};

/**
 * Expect `area` to be showing on screen (not merely in the page) and to read exactly `wanted`.
 */
async function expectShowing(
    area: Locator,
    wanted: string,
    what: string,
): Promise<void> {
    await expect(area, `${what} should be showing.`).toBeVisible({
        timeout: slowed(60000),
    });
    await expect(area, `${what} should read "${wanted}".`).toHaveText(wanted, {
        timeout: slowed(30000),
    });
}

/**
 * Walk the areas the way the case does, starting on the Collections tab, and check each reads as
 * `strings` says: click the book's tile and read the tabs and the book pane's button, press that
 * button to go to the Edit tab, show the custom-layout page and read its Change Layout switch and
 * the Talking Book tool's heading, then open the BloomPUB screen and read its banner. Ends back
 * on the Collections tab.
 */
async function expectAreasRead(
    bloomApp: IBloomApp,
    bookId: string,
    customPageId: string,
    strings: IAreaStrings,
    languageName: string,
): Promise<void> {
    const page = bloomApp.page;
    await waitForActiveTab(page, "collection");
    await clickBookTile(page, bookId);

    for (const [tab, wanted] of [
        ["collection", strings.collectionsTab],
        ["edit", strings.editTab],
        ["publish", strings.publishTab],
    ] as const) {
        await expectShowing(
            workspaceTab(page, tab),
            wanted,
            `The ${tab} tab, in ${languageName}`,
        );
    }

    const editButton = bookPaneEditButton(page);
    await expectShowing(
        editButton,
        strings.editThisBook,
        `The book pane's Edit button, in ${languageName}`,
    );

    await editButton.click();
    await waitForActiveTab(page, "edit");
    await goToPage(page, customPageId);
    await expectShowing(
        changeLayoutSwitch(page),
        strings.changeLayout,
        `The Change Layout switch, in ${languageName}`,
    );

    await expandToolByHeader(page, "talkingBook");
    await expectShowing(
        toolHeaderLocator(page, "talkingBook"),
        strings.talkingBookTool,
        `The Talking Book tool's heading, in ${languageName}`,
    );

    await selectPublishDestination(page, "BloomPUB");
    await expectShowing(
        publishScreenBannerTitle(page),
        strings.bloomPubBanner,
        `The BloomPUB screen's banner title, in ${languageName}`,
    );

    await switchTab(page, "collection");
}

test("the tabs, book pane, toolbox, Change Layout and Publish screen follow the UI language [Test Case ID 656]", async ({
    bloomApp,
}, testInfo) => {
    // A book made and visited three times over, with two project reopens between.
    testInfo.setTimeout(slowed(15 * 60 * 1000));

    // The English checks assume an English UI with only approved translations; a fresh Bloom's
    // UI language follows the operating system's.
    await setUiStateViaApi(bloomApp, "en", false);

    const bookFolder = await makeBookFromTemplate(bloomApp.page, "Basic Book");
    // "Just Text" is a page that allows a custom layout, so the Edit tab offers Change Layout on it.
    const customPageId = await addPageAndGetId(bloomApp.page, "Just Text");
    await enableToolForBook(bloomApp.page, bookFolder, "talkingBook");
    await switchTab(bloomApp.page, "collection");
    const samePath = (a: string, b: string): boolean =>
        a.replace(/\\/g, "/").toLowerCase() ===
        b.replace(/\\/g, "/").toLowerCase();
    const book = (await listEditableBooks(bloomApp.page)).find((b) =>
        samePath(b.folderPath, bookFolder),
    );
    if (!book)
        throw new Error(
            `The collection does not list the book just made at ${bookFolder}.`,
        );

    await expectAreasRead(bloomApp, book.id, customPageId, english, "English");

    await chooseUiLanguage(bloomApp, "es");
    await expectAreasRead(bloomApp, book.id, customPageId, spanish, "Spanish");

    await chooseUiLanguage(bloomApp, "en");
    await expectAreasRead(
        bloomApp,
        book.id,
        customPageId,
        english,
        "English again",
    );
});
