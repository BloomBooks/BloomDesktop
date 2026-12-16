// A template's author can give a text box a hint bubble, which tells the people who later make
// books from the template what to put in the box. The author writes it on the Hint Bubbles tab of
// the box's Text Box Properties, in Change Layout mode, and Bloom offers that tab only in a
// template, such as a book made with Template Starter (initializeHintTab in TextBoxProperties.ts).
// Automates the manual test "Text Box Hint Bubbles" [Test Case ID 372]. The case says "Picture & Word",
// the name Basic Book gave the page that it now calls "Image & Word".
//
// The first test does what the case does: it makes a template with Template Starter, adds an
// Image & Word page, opens the Text Box Properties of the text box below the picture, types a
// hint on the Hint Bubbles tab, closes the dialog and leaves Change Layout. The page must then show
// a hint bubble with that text beside the text box, and the template's file must keep the hint.
// The second test checks the other half of "must be in a book started with the Template Starter":
// in a book made from Basic Book the dialog has no Hint Bubbles tab.
//
// On a Debug build these tests fail while BL-17169 is open: each time Text Box Properties opens,
// a Debug build reports that one of the dialog's strings (the Hint Bubbles tab's "{lang}") cannot be
// localized, and the fixture fails a test during which Bloom reports a problem. A Release build,
// which the nightly runs, reports nothing.

import * as fs from "node:fs";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import { describeSections, setChangeLayoutMode } from "../helpers/origami";
import {
    closeTextBoxProperties,
    openTextBoxProperties,
} from "../helpers/textBoxProperties";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import type { Locator } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "text-box-hint-bubbles", languages: ["en"] },
});

/** The Basic Book page the case adds: a picture with a text box below it. */
const kPageLabel = "Image & Word";
/** The hint the case types. */
const kHint = "This is a test page";

/**
 * Wait until the open Text Box Properties dialog has run its setup, which is when it decides
 * whether to show the Hint Bubbles tab. The dialog is drawn first and set up just after (the
 * setTimeout in TextBoxProperties.ts), and the last thing that setup starts is filling in the
 * names of the book's languages, so a name there means the tab has been shown or hidden for good.
 */
async function waitForTextBoxPropertiesSetUp(dialog: Locator): Promise<void> {
    await expect(
        dialog.locator("#tbprop-lang1"),
        "Text Box Properties never filled in the name of the book's first language, so its setup did not finish.",
    ).toHaveText(/\(.+\)/, { timeout: slowed(15000) });
}

/** The Hint Bubbles tab of the Text Box Properties dialog, found by its localization id. */
function hintBubblesTab(dialog: Locator): Locator {
    return dialog.locator(
        'h2.tab[data-i18n="EditTab.TextBoxProperties.HintBubbles"]',
    );
}

/**
 * Make sure Bloom's UI is in English, which a freshly launched Bloom takes from the system: the
 * Add Page helpers find template pages by their English labels.
 */
async function useEnglishUi(bloomApp: IBloomApp): Promise<void> {
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
}

test("a hint typed on the Hint Bubbles tab of a Template Starter text box shows as a hint bubble [Test Case ID 372]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await useEnglishUi(bloomApp);
    const page = bloomApp.page;

    const templateFolder = await step(
        "Make a template with Template Starter",
        () => makeBookFromTemplate(page, "Template Starter"),
    );

    if (!templateFolder) throw new Error("Template Starter made no template.");

    await step(`Add a "${kPageLabel}" page and show it`, async () => {
        const pageId = await addPageAndGetId(page, kPageLabel);
        await goToPage(page, pageId);
    });

    await step(
        "Turn on Change Layout and check that the text box is below the picture",
        async () => {
            await setChangeLayoutMode(page, true);
            const sections = await describeSections(page);
            const picture = sections.find((s) => s.content === "image");
            const text = sections.find((s) => s.content === "text");
            expect(
                picture && text,
                `The "${kPageLabel}" page should have a picture and a text box. Its sections hold: ` +
                    sections.map((s) => s.content).join(", "),
            ).toBeTruthy();
            expect(
                text!.rect.y,
                "The text box should be below the picture",
            ).toBeGreaterThanOrEqual(
                picture!.rect.y + picture!.rect.height - 2,
            );
        },
    );

    await step(
        "Open the text box's Text Box Properties, check it has a Hint Bubbles tab, and type the hint there",
        async () => {
            const dialog = await openTextBoxProperties(page);
            await waitForTextBoxPropertiesSetUp(dialog);
            const tab = hintBubblesTab(dialog);
            await expect(
                tab,
                "Text Box Properties in a Template Starter template should offer a Hint Bubbles tab.",
            ).toBeVisible();
            await tab.click();
            const hintBox = dialog.locator("#hint-content");
            await expect(
                hintBox,
                "test setup: the box has no hint yet",
            ).toHaveText("");
            await hintBox.click();
            await page.keyboard.type(kHint);
            await expect(hintBox).toHaveText(kHint);
            await closeTextBoxProperties(page);
        },
    );

    await step(
        "Turn off Change Layout and check that the hint shows as a bubble beside the text box",
        async () => {
            await setChangeLayoutMode(page, false);
            const frame = editablePageFrame(page);
            const bubble = frame
                .locator(".qtip:visible")
                .filter({ hasText: kHint });
            await expect(
                bubble,
                `The page shows no hint bubble saying "${kHint}".`,
            ).toHaveCount(1, { timeout: slowed(30000) });
            await expect(bubble).toBeVisible();
            // The bubble must belong to the page's text box: qtip ties a bubble to the element it
            // describes through that element's aria-describedby.
            const bubbleId = await bubble.getAttribute("id");
            expect(bubbleId, "the hint bubble has no id").toBeTruthy();
            await expect(
                frame.locator(
                    `.marginBox .bloom-translationGroup[aria-describedby~="${bubbleId}"], ` +
                        `.marginBox .bloom-translationGroup [aria-describedby~="${bubbleId}"]`,
                ),
                "The hint bubble is not attached to the page's text box.",
            ).not.toHaveCount(0);
        },
    );

    await step("Check that the template's file keeps the hint", async () => {
        const hintLabel = new RegExp(
            `<label[^>]*class="bubble"[^>]*>${kHint}</label>`,
        );
        await expect
            .poll(() => fs.readFileSync(bookHtmlPath(templateFolder), "utf8"), {
                timeout: slowed(30000),
                message: `The template's file has no hint label saying "${kHint}".`,
            })
            .toMatch(hintLabel);
    });
});

test("Text Box Properties offers no Hint Bubbles tab in a book that is not a template [Test Case ID 372]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await useEnglishUi(bloomApp);
    const page = bloomApp.page;

    await step("Make a book from Basic Book", () =>
        makeBookFromTemplate(page, "Basic Book"),
    );

    await step(`Add a "${kPageLabel}" page and show it`, async () => {
        const pageId = await addPageAndGetId(page, kPageLabel);
        await goToPage(page, pageId);
    });

    await step(
        "Open the text box's Text Box Properties and check it has no Hint Bubbles tab",
        async () => {
            await setChangeLayoutMode(page, true);
            const dialog = await openTextBoxProperties(page);
            await waitForTextBoxPropertiesSetUp(dialog);
            // Sanity check that the dialog's tabs are showing at all.
            await expect(
                dialog.locator(
                    'h2.tab[data-i18n="EditTab.TextBoxProperties.Alignment"]',
                ),
            ).toBeVisible();
            await expect(
                hintBubblesTab(dialog),
                "Text Box Properties in a book that is not a template should not offer a Hint Bubbles tab.",
            ).toBeHidden();
            await closeTextBoxProperties(page);
            await setChangeLayoutMode(page, false);
        },
    );
});
