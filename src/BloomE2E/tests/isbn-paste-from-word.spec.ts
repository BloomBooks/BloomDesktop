// Text pasted from Microsoft Word into the ISBN box comes in as plain text. The ISBN box has no
// CKEditor (its language is "*"), so no CKEditor paste filter cleans what Word puts on the
// clipboard; Word's spans would carry font names such as AndikaNewBasic-Regular into the saved
// book, and Bloom Library's harvester refuses a book that names a font it does not have
// (BL-12662).
// A box that CKEditor manages still gets CKEditor's paste alone, which keeps bold and the like.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { findBookHtmlPath } from "../helpers/bookHtml";
import { goToCreditsPage } from "../helpers/creditsPage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "isbn-paste-from-word", languages: ["en"] },
});

const ISBN = "978-9929-794-24-5";
/** What Word put on the clipboard for the ISBN in the book of BL-12662. */
const WORD_HTML =
    '<html><body><!--StartFragment--><p class="MsoNormal"><span style="font-size:10.0pt;line-height:107%;' +
    'font-family:AndikaNewBasic-Regular;mso-fareast-font-family:Calibri">978-9929-794<span style="color:red">' +
    "-24-5</span></span></p><!--EndFragment--></body></html>";
/** What Word puts on the clipboard for a bold word followed by a plain one. */
const WORD_BOLD_HTML =
    '<html><body><!--StartFragment--><p class="MsoNormal"><b><span style="font-family:' +
    'AndikaNewBasic-Regular">bold</span></b><span style="font-family:AndikaNewBasic-Regular">' +
    " plain</span></p><!--EndFragment--></body></html>";

test("an ISBN pasted from Word keeps none of Word's formatting", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    let bookFolder = "";
    await step("Make a book and show its credits page", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await goToCreditsPage(page);
    });
    const box = editablePageFrame(page)
        .locator(".ISBNContainer .bloom-editable:visible")
        .first();
    await step("Paste the ISBN from Word", async () => {
        await box.click();
        // A script-sent paste event inserts nothing in a box that no editor handles, so send the
        // event to see whether Bloom lets the browser's own paste go ahead, and then insert the
        // HTML as the browser's own paste of HTML does.
        await box.evaluate(
            (element, { html, isbn }) => {
                const transfer = new DataTransfer();
                transfer.setData("text/plain", isbn);
                transfer.setData("text/html", html);
                const event = new ClipboardEvent("paste", {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    clipboardData: transfer,
                });
                element.dispatchEvent(event);
                if (!event.defaultPrevented)
                    document.execCommand("insertHTML", false, html);
            },
            { html: WORD_HTML, isbn: ISBN },
        );
        await expect(box).toContainText("978-9929-794", {
            timeout: slowed(15000),
        });
    });
    const styled = await box.evaluate((element) =>
        Array.from(element.querySelectorAll("[style]")).map((e) =>
            e.getAttribute("style"),
        ),
    );
    await switchTab(page, "collection");
    const saved = fs.readFileSync(findBookHtmlPath(bookFolder), "utf8");
    expect(styled, "the ISBN box should hold no styled element").toEqual([]);
    expect(saved, "the saved book should hold the pasted ISBN").toContain(ISBN);
    expect(
        saved,
        "the saved book should not name the font that Word's paste carried",
    ).not.toContain("AndikaNewBasic-Regular");
});

test("a paste from Word into a page's text box keeps its bold", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await step("Make a book with a page of text", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 1);
    });
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    const box = await clickInGroup(page, ".bloom-translationGroup", "en");
    await step("Paste a bold word from Word", async () => {
        await copyToClipboard(page, {
            text: "bold plain",
            html: WORD_BOLD_HTML,
        });
        await pasteFromClipboard(page);
        await expect(box).toContainText("bold plain", {
            timeout: slowed(15000),
        });
    });
    // Were Bloom to take the box for one with no CKEditor, it would insert the plain text as well
    // as CKEditor's paste, and the box would hold the words twice.
    expect(
        (await box.innerText()).trim(),
        "the paste should go in once, as CKEditor makes it",
    ).toBe("bold plain");
    expect(
        await box.locator("strong").allInnerTexts(),
        "CKEditor's paste should keep the bold word bold",
    ).toEqual(["bold"]);
});
