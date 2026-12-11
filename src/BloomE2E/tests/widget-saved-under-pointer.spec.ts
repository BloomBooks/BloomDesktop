// A widget page that Bloom saves while the pointer is over its widget box, so that the box shows
// its Choose Widget button, must keep its widget: the button is editing chrome, and is left out of
// the saved page. When the button was saved, the widget was gone from the Edit tab the next time
// the page was shown (BL-17301).

import * as fs from "node:fs";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
import { findBookHtmlPath, findEditorLeftovers } from "../helpers/bookHtml";
import {
    addPageAndGetId,
    editBook,
    goToPage,
    makeBookFromTemplate,
    waitForBloomToHavePageAsItIs,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseWidgetOnPage,
    hoverWidgetBoxUntilChooseButtonShows,
    kCounterWidget,
    readSavedWidgetSources,
    waitForEditTabWidget,
} from "../helpers/widgets";
import { switchTab, waitForActiveTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "widget-saved-under-pointer",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Make a book with a Widget Page showing the counter widget, and return where it is. */
async function makeCounterWidgetPage(
    page: Page,
): Promise<{ bookFolder: string; pageId: string }> {
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const pageId = await addPageAndGetId(page, "Widget Page");
    await goToPage(page, pageId);
    await chooseWidgetOnPage(page, kCounterWidget.path);
    await waitForEditTabWidget(page, kCounterWidget.text);
    return { bookFolder, pageId };
}

/** Check that the saved book holds no editing chrome and still has the page's counter widget. */
async function expectSavedPageHasOnlyTheWidget(
    page: Page,
    bookFolder: string,
    pageId: string,
    message: string,
): Promise<void> {
    expect(await findEditorLeftovers(page, bookFolder), message).toEqual([]);
    expect(await readSavedWidgetSources(page, bookFolder)).toEqual({
        [pageId]: kCounterWidget.src,
    });
}

test("a widget page saved with the pointer over its widget keeps the widget", async ({
    page,
}) => {
    const { bookFolder, pageId } = await makeCounterWidgetPage(page);

    // Put the pointer in the widget box and keep it there, so that the box has its button when
    // leaving the Edit tab saves the page.
    await hoverWidgetBoxUntilChooseButtonShows(page);

    // A click on the Collections tab would move the pointer out of the box, and the page that Bloom
    // saves would then have the button or not depending on whether the browser's snapshot taken
    // after the pointer left reached Bloom first. Asking for the tab the way the top bar does,
    // without the click, saves the page as it is with the pointer still in the box.
    await waitForBloomToHavePageAsItIs(page);
    await apiPost(
        page,
        "workspace/selectTab",
        JSON.stringify({ tab: "collection" }),
        "application/json",
    );
    await waitForActiveTab(page, "collection");
    await expectSavedPageHasOnlyTheWidget(
        page,
        bookFolder,
        pageId,
        "The saved book should hold no editing chrome, such as the Choose Widget button",
    );

    await editBook(page, bookFolder);
    await goToPage(page, pageId);
    // Fails unless the Edit tab shows the widget again.
    await waitForEditTabWidget(page, kCounterWidget.text);
});

// A book saved before the fix holds the button, without the bloom-ui class, in front of the
// widget's frame. Bloom must show that page's widget and drop the button when the page is saved.
test("a widget page saved with the Choose Widget button shows its widget and loses the button", async ({
    page,
    bloomApp,
}) => {
    const { bookFolder, pageId } = await makeCounterWidgetPage(page);
    await switchTab(page, "collection");

    const frameTag = `<iframe src="${kCounterWidget.src}"`;
    const restarted = await bloomApp.restart(() => {
        const htmlPath = findBookHtmlPath(bookFolder);
        const html = fs.readFileSync(htmlPath, "utf8");
        expect(
            html.split(frameTag).length,
            "Sanity check: the saved book should have one counter widget frame",
        ).toBe(2);
        fs.writeFileSync(
            htmlPath,
            html.replace(
                frameTag,
                `<button class="chooseWidgetButton imageButton imageOverlayButton " title="Choose Widget"></button>${frameTag}`,
            ),
        );
    });
    expect(
        fs.readFileSync(findBookHtmlPath(bookFolder), "utf8"),
        "Sanity check: after the restart the book should hold the Choose Widget button",
    ).toContain("chooseWidgetButton");

    await editBook(restarted, bookFolder);
    await goToPage(restarted, pageId);
    // Fails unless the Edit tab shows the widget of a page saved with the button.
    await waitForEditTabWidget(restarted, kCounterWidget.text);

    await switchTab(restarted, "collection");
    await expectSavedPageHasOnlyTheWidget(
        restarted,
        bookFolder,
        pageId,
        "Saving the page should drop the Choose Widget button it was saved with",
    );
});
