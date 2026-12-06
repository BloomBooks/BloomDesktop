// Text pasted from Microsoft Word into the ISBN box comes in as plain text. The ISBN box has no
// CKEditor (its language is "*"), so CKEditor's paste filter does not clean what Word puts on the
// clipboard; Word's spans, with their font-family, stayed in the box and in the saved book, and
// Bloom Library's harvester then refused the book for a font it did not have (BL-12662).

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame, makeBookFromTemplate } from "../helpers/bookMaking";
import { goToXmatterPage } from "../helpers/branding";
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

test("an ISBN pasted from Word keeps none of Word's formatting", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    let bookFolder = "";
    await step("Make a book and show its credits page", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await goToXmatterPage(page, "credits");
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
    const htm = fs
        .readdirSync(bookFolder)
        .find((f) => f.toLowerCase().endsWith(".htm"));
    const saved = fs.readFileSync(Path.join(bookFolder, htm!), "utf8");
    expect(styled, "the ISBN box should hold no styled element").toEqual([]);
    expect(
        saved,
        "the saved book should not name the font that Word's paste carried",
    ).not.toContain("AndikaNewBasic-Regular");
});
