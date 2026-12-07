// Automates "Add And Import Widgets" (Test Case ID 536): in a collection with a subscription
// (Enterprise, which reaches every feature), add both kinds of widget page that the Activity
// template offers ("Widget Page" and "Captive Widget Page") and import a widget into each, one
// from a .wdgt file and one from an .htm file in a folder. Bloom copies each widget into the
// book's activities folder and the page shows it in an iframe, with its script and stylesheet
// working.
//
// The widget's Choose Widget button opens Bloom's file chooser, which chooseWidgetOnPage answers
// through Bloom's e2e hook. add-import-widgets-basic.spec.ts checks that a collection without a
// subscription cannot add the pages.
//
// Widgets are a Pro feature, so the last test takes the subscriber's book below Pro, as
// .claude/skills/add-e2e-test/SKILL.md asks for every gated feature: someone with no subscription
// makes a book from it, sees its widget, translates its text, cannot add widget pages, and
// publishes it to BloomPUB and PDF; the subscriber's own book publishes too. A widget cannot be
// localized, so publishing below Pro leaves the widget pages out (FeatureRegistry's entry for
// Widget removes them from originals and derivatives alike).

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageFromDialog,
    closeAddPageDialog,
    expectAddPageWithheldBySubscription,
    openAddPageDialog,
} from "../helpers/addPageDialog";
import { findBookHtmlPath, readBook } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    getShownPageId,
    goToPage,
    makeBookFromBookInCollection,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import { closeFormatDialog, openFormatDialog } from "../helpers/formatDialog";
import { choosePdfMode, getPdfPreviewPageCount } from "../helpers/pdfPrint";
import {
    getPublishingBlockedNoticeText,
    isPublishingBlockedNoticeShowing,
    openPublishDestination,
    openPublishTab,
    stageBloomPub,
} from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import {
    chooseWidgetOnPage,
    getWidgetSrcOnPage,
    movePointerOffWidgetBox,
    readSavedWidgetSources,
    waitForEditTabWidget,
} from "../helpers/widgets";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const widgetFixtures = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "../fixtures/widgets",
);
const wdgtWidget = Path.join(widgetFixtures, "counter.wdgt");
const folderWidget = Path.join(widgetFixtures, "greeting", "greeting.htm");
const kWdgtWidgetText = "Counter widget from a wdgt file";
const kFolderWidgetText = "Greeting widget from a folder";
const kWdgtWidgetSrc = "activities/counter/index.html";
const kFolderWidgetSrc = "activities/greeting/index.html";
/** The colour that greeting.css gives the greeting widget's text. */
const kGreetingColor = "rgb(0, 128, 0)";

const kCollection = {
    name: "add-import-widgets",
    languages: ["en"],
    subscriptionCode: kEnterpriseSubscriptionCode,
};

test.use({ collectionSpec: kCollection });

/**
 * In the Edit tab, add a page of the Activity template's `label` kind from the Add Page dialog,
 * choose the widget at `widgetPath` on it, move the pointer off it (movePointerOffWidgetBox), and
 * return the new page's id.
 */
async function addWidgetPage(
    page: Page,
    label: string,
    widgetPath: string,
): Promise<string> {
    await openAddPageDialog(page);
    await addPageFromDialog(page, label);
    const pageId = await getShownPageId(page);
    if (!pageId) throw new Error(`The new "${label}" was never shown.`);
    await chooseWidgetOnPage(page, widgetPath);
    await movePointerOffWidgetBox(page);
    return pageId;
}

/** The pages of the book in `bookFolder`, saved or staged, that hold a widget box. */
async function countWidgetPages(page: Page, bookFolder: string) {
    return Object.keys(await readSavedWidgetSources(page, bookFolder)).length;
}

test("both kinds of widget page take a widget from a .wdgt file or an .htm in a folder [Test Case ID 536]", async ({
    page,
}) => {
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const widget = await getFeatureStatus(page, "widget");
    expect(
        widget.enabled,
        "Sanity check: an Enterprise collection should reach widgets",
    ).toBe(true);

    const widgetPageId = await addWidgetPage(page, "Widget Page", wdgtWidget);
    expect(await getWidgetSrcOnPage(page)).toBe(kWdgtWidgetSrc);
    // Fails unless the page shows the widget imported from the .wdgt file.
    const counter = await waitForEditTabWidget(page, kWdgtWidgetText);
    // The count changes only when the widget's own script, counter.js, loaded and runs.
    await counter.locator("#add").click();
    await expect(
        counter.locator("#count"),
        "Clicking the counter widget's button should count, which only its counter.js does",
    ).toHaveText("1", { timeout: slowed(15000) });
    await movePointerOffWidgetBox(page);

    const captivePageId = await addWidgetPage(
        page,
        "Captive Widget Page",
        folderWidget,
    );
    expect(captivePageId).not.toBe(widgetPageId);
    // Bloom zips the folder that holds the chosen .htm, names the widget after the folder, and
    // renames the chosen file index.html (WidgetHelper.CreateWidgetFromHtmlFolder).
    expect(await getWidgetSrcOnPage(page)).toBe(kFolderWidgetSrc);
    // Fails unless the page shows the widget imported from an .htm in a folder.
    const greeting = await waitForEditTabWidget(page, kFolderWidgetText);
    await expect(
        greeting.locator("#widget-text"),
        "The greeting widget's text should take its colour from its own stylesheet, greeting.css",
    ).toHaveCSS("color", kGreetingColor, { timeout: slowed(15000) });

    // Bloom copied every file of each widget into the book.
    for (const file of [
        kWdgtWidgetSrc,
        "activities/counter/counter.js",
        kFolderWidgetSrc,
        "activities/greeting/greeting.css",
    ])
        expect(
            fs.existsSync(Path.join(bookFolder, file)),
            `The book should have ${file}`,
        ).toBe(true);

    // Leaving a page saves it; come back to the first widget page, which saves the second.
    await goToPage(page, widgetPageId);
    // Fails unless the first widget page still shows its widget after the book moved off it.
    await waitForEditTabWidget(page, kWdgtWidgetText);
    await expect
        .poll(() => readSavedWidgetSources(page, bookFolder), {
            message: "The saved book should keep each page's widget",
            timeout: slowed(30000),
        })
        .toEqual({
            [widgetPageId]: kWdgtWidgetSrc,
            [captivePageId]: kFolderWidgetSrc,
        });
    expect(
        (await getContentPages(page)).map((p) => p.id),
        "Both widget pages should be in the book",
    ).toEqual(expect.arrayContaining([widgetPageId, captivePageId]));
});

// Below Pro, a subscriber's widget book can be reused and published, with its widget pages left
// out of what is published. The subscriber makes the book on the Enterprise tier; Bloom then
// restarts on the same collection with no subscription and French as its first language, as for a
// translator who received the book. Since this leaves Bloom below Pro, the test puts the
// collection back on Enterprise at its end, for the tests that follow it.
test("below Pro, a subscriber's widget book can be translated and published, with its widget pages left out [Test Case ID 536]", async ({
    page,
    bloomApp,
    step,
}) => {
    // Two books made, two restarts, three BloomPUBs staged and a PDF.
    test.setTimeout(slowed(600000));
    const englishText = "A counter to count with";
    const frenchText = "Un compteur pour compter";

    const original = await step(
        "As the subscriber, make a book with English text and a widget page",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const textPage = (await getContentPages(page))[0];
            if (!textPage) throw new Error("The text page was never added.");
            await goToPage(page, textPage.id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                englishText,
            );
            const widgetPageId = await addWidgetPage(
                page,
                "Widget Page",
                wdgtWidget,
            );
            // Leaving the book writes it out; the restart kills Bloom rather than asking it to quit.
            await switchTab(page, "collection");
            expect(
                await readSavedWidgetSources(page, bookFolder),
                "Sanity check: the subscriber's saved book should have its widget",
            ).toEqual({ [widgetPageId]: kWdgtWidgetSrc });
            return { bookFolder, textPageId: textPage.id, widgetPageId };
        },
    );
    if (!original) throw new Error("The subscriber's book was not made.");

    const belowPro = await step(
        "Restart the collection with no subscription and French first",
        () =>
            restartWithCollectionSettings(bloomApp, {
                languages: ["fr", "en"],
            }),
    );
    if (!belowPro) throw new Error("Bloom never restarted below Pro.");

    const widgetFeature = await step(
        "Check widgets are now above the collection's tier",
        async () => {
            const status = await getFeatureStatus(belowPro, "widget");
            expect(
                status.enabled,
                `With no subscription, widgets should be above the collection's tier. Bloom's whole answer: ${JSON.stringify(status)}`,
            ).toBe(false);
            // The PDF check below finds the Print button by its English name.
            await setUiStateViaApi(bloomApp, "en", false);
            return status;
        },
    );
    if (!widgetFeature)
        throw new Error("The widget feature's status was not read.");

    const derivative = await step(
        "Make a book from the subscriber's book, as a translator does: the widget page came along",
        async () => {
            const folder = await makeBookFromBookInCollection(
                belowPro,
                original.bookFolder,
            );
            const widgetPages = await readSavedWidgetSources(belowPro, folder);
            const widgetPageIds = Object.keys(widgetPages);
            expect(
                Object.values(widgetPages),
                "The translator's book should have the subscriber's widget page, with its widget.",
            ).toEqual([kWdgtWidgetSrc]);
            const textPage = (await readBook(belowPro, folder)).pages.find(
                (p) => p.text.includes(englishText),
            );
            if (!textPage)
                throw new Error(
                    `The book made at ${folder} has no page with "${englishText}", so the subscriber's text page was not copied.`,
                );
            return {
                folder,
                widgetPageId: widgetPageIds[0],
                textPageId: textPage.id,
            };
        },
    );
    if (!derivative) throw new Error("The translator's book was not made.");

    await step(
        "The widget page shows the subscriber's widget, and its script still runs",
        async () => {
            await goToPage(belowPro, derivative.widgetPageId);
            // Fails unless the translator's book shows the subscriber's widget.
            const counter = await waitForEditTabWidget(
                belowPro,
                kWdgtWidgetText,
            );
            await counter.locator("#add").click();
            await expect(
                counter.locator("#count"),
                "The subscriber's widget should still work in the translator's book.",
            ).toHaveText("1", { timeout: slowed(15000) });
        },
    );

    await step(
        "The text takes a translation, and its format gear works",
        async () => {
            await goToPage(belowPro, derivative.textPageId);
            await typeInGroup(
                belowPro,
                ".bloom-translationGroup",
                "fr",
                frenchText,
            );
            await openFormatDialog(belowPro);
            await closeFormatDialog(belowPro);
        },
    );

    await step(
        "Neither kind of widget page can be added to the translator's book",
        async () => {
            await openAddPageDialog(belowPro);
            for (const label of ["Widget Page", "Captive Widget Page"])
                await expectAddPageWithheldBySubscription(
                    belowPro,
                    label,
                    widgetFeature.subscriptionTier,
                );
            await closeAddPageDialog(belowPro);
        },
    );

    await step(
        "The translation is saved beside the subscriber's text, and the widget page is kept",
        async () => {
            // Leaving the book writes it out.
            await switchTab(belowPro, "collection");
            const saved = (
                await readBook(belowPro, derivative.folder)
            ).pages.find((p) => p.id === derivative.textPageId)!;
            expect(
                saved.text,
                "The translation should be saved beside the subscriber's text.",
            ).toContain(frenchText);
            expect(saved.text).toContain(englishText);
            expect(
                await readSavedWidgetSources(belowPro, derivative.folder),
                "The translator's saved book should still have the subscriber's widget.",
            ).toEqual({ [derivative.widgetPageId]: kWdgtWidgetSrc });
        },
    );

    await step(
        "Publish the translator's book: its BloomPUB has the translation and no widget page, and a PDF is made",
        async () => {
            await selectBook(belowPro, derivative.folder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                `The Publish tab refused the translator's book: ${await getPublishingBlockedNoticeText(belowPro)}`,
            ).toBe(false);
            await openPublishDestination(belowPro, "BloomPUB");
            const staged = await stageBloomPub(belowPro);
            expect(
                await countWidgetPages(belowPro, staged),
                "A widget cannot be localized, so the translator's BloomPUB should leave its widget page out.",
            ).toBe(0);
            expect(
                fs.readFileSync(findBookHtmlPath(staged), "utf8"),
                "The translator's BloomPUB should have the translated text.",
            ).toContain(frenchText);

            await choosePdfMode(belowPro, "Simple");
            expect(
                await getPdfPreviewPageCount(belowPro),
                "Bloom should make a PDF of the translator's book.",
            ).toBeGreaterThan(0);
        },
    );

    await step(
        "The subscriber's own book below Pro: Publish is open, and its BloomPUB leaves the widget page out",
        async () => {
            await switchTab(belowPro, "collection");
            await selectBook(belowPro, original.bookFolder);
            await openPublishTab(belowPro);
            expect(
                await isPublishingBlockedNoticeShowing(belowPro),
                `Widget pages are left out rather than blocking, so the Publish tab should not refuse the subscriber's book: ${await getPublishingBlockedNoticeText(belowPro)}`,
            ).toBe(false);
            await openPublishDestination(belowPro, "BloomPUB");
            const staged = await stageBloomPub(belowPro);
            expect(
                await countWidgetPages(belowPro, staged),
                "Below Pro, the subscriber's BloomPUB should leave its widget page out.",
            ).toBe(0);
            await switchTab(belowPro, "collection");
        },
    );

    await step(
        "Put the collection back on Enterprise, where the subscriber's BloomPUB keeps its widget page",
        async () => {
            const enterprise = await restartWithCollectionSettings(
                bloomApp,
                kCollection,
            );
            await selectBook(enterprise, original.bookFolder);
            await openPublishTab(enterprise);
            await openPublishDestination(enterprise, "BloomPUB");
            const staged = await stageBloomPub(enterprise);
            expect(
                await countWidgetPages(enterprise, staged),
                "Sanity check: with Enterprise, the subscriber's BloomPUB should keep its widget page, so what the steps above saw left out was the tier's doing.",
            ).toBe(1);
            await switchTab(enterprise, "collection");
        },
    );
});
