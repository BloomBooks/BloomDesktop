// A "Just Text" page saved by an older Bloom keeps its text group inside a
// div.split-pane-component-inner of its own, with no split pane around it, and with an extra empty
// editable in the old placeholder language "z". Books on Bloom Library still carry such pages, and
// every book translated from them inherits them (BL-17219).
//
// In the Edit tab such a page's text group should fill the page's margin box, as it does on a
// "Just Text" page made from today's template. On master it shrinks to about one line instead,
// and Bloom can mark the empty box as overflowing.
//
// The old page's split-pane-component-inner carries an inline style="position: relative;". The
// rule in lib/split-pane/split-pane.css that fills a Just Text page
// (.marginBox > .split-pane-component-inner:has(> .bloom-translationGroup:not(.box-header-off)))
// makes the inner position:absolute with insets and height:initial, and the inline style wins
// over its position, so the inner keeps no height and, being a size container, is 0px tall.
//
// The test makes its own old page: it adds two "Just Text" pages, then, while Bloom is stopped,
// rewrites the first one's margin box as BL-17219's problem book has it. The second page is the
// control.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    editBook,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "old-just-text-page", languages: ["en"] },
});

const BOOK_TITLE = "Old Just Text Page";

// The margin box of page 3 of BL-17219's problem book (Bloom 6.4.5 saved it; the page goes back
// to an older template), with its vernacular language as English.
const OLD_MARGIN_BOX = `<div class="marginBox">
            <div min-height="60px 150px 250px" min-width="60px 150px 250px" style="position: relative;" class="split-pane-component-inner">
                <div class="bloom-translationGroup bloom-trailingElement bloom-vertical-align-center" data-default-languages="auto">
                    <div style="" class="bloom-editable normal-style" lang="z" contenteditable="true">
                        <p></p>
                    </div><div style="" class="bloom-editable normal-style bloom-visibility-code-on bloom-content1" lang="en" contenteditable="true"></div>
                </div>
            </div>
        </div>`;

/** Replace the margin box of the page whose id is `pageId` in `html`. */
function withOldMarginBox(html: string, pageId: string): string {
    const pageStart = html.indexOf(`id="${pageId}"`);
    if (pageStart < 0) throw new Error(`The book has no page ${pageId}.`);
    const boxStart = html.indexOf('<div class="marginBox"', pageStart);
    const nextPage = html.indexOf('<div class="bloom-page', boxStart);
    if (boxStart < 0 || nextPage < 0)
        throw new Error(`Could not find the margin box of page ${pageId}.`);
    return (
        html.slice(0, boxStart) +
        OLD_MARGIN_BOX +
        "\n    </div>\n    " +
        html.slice(nextPage)
    );
}

interface ITextGroupFit {
    marginBoxHeight: number;
    groupHeight: number;
    overflowing: boolean;
    detail: string;
}

test("an old Just Text page's text group fills the page in the Edit tab (BL-17219)", async ({
    bloomApp,
}) => {
    test.setTimeout(slowed(300000));
    let page = bloomApp.page;

    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
    await addPage(page, "Just Text", 2);
    const [oldPage, controlPage] = (await getContentPages(page)).map(
        (p) => p.id,
    );
    const bookFolder = await findBookFolder(page, BOOK_TITLE);
    const cover = (await getPages(page)).find((p) => !p.isContentPage);
    await goToPage(page, cover!.id);
    const htmlPath = bookHtmlPath(bookFolder);
    await expect
        .poll(() => fs.readFileSync(htmlPath, "utf8").includes(controlPage), {
            message: "Bloom never saved the book with its two pages.",
            timeout: slowed(30000),
        })
        .toBe(true);

    page = await bloomApp.restart(() => {
        fs.writeFileSync(
            htmlPath,
            withOldMarginBox(fs.readFileSync(htmlPath, "utf8"), oldPage),
        );
    });
    await editBook(page, await findBookFolder(page, BOOK_TITLE));

    const fitOf = async (pageId: string): Promise<ITextGroupFit> => {
        await goToPage(page, pageId);
        const frame = page.frame({ name: "page" });
        if (!frame) throw new Error("The Edit tab shows no page.");
        await frame
            .locator(`.bloom-page[id="${pageId}"] .bloom-translationGroup`)
            .first()
            .waitFor();
        return frame.evaluate((id) => {
            const bloomPage = document.querySelector(
                `.bloom-page[id="${id}"]`,
            )!;
            const marginBox = bloomPage.querySelector(".marginBox")!;
            const group = bloomPage.querySelector(".bloom-translationGroup")!;
            const parent = group.parentElement!;
            return {
                marginBoxHeight: marginBox.getBoundingClientRect().height,
                groupHeight: group.getBoundingClientRect().height,
                overflowing: !!bloomPage.querySelector(".overflow"),
                detail: `group class "${group.className}" display ${getComputedStyle(group).display} height ${getComputedStyle(group).height}; parent class "${parent.className}" display ${getComputedStyle(parent).display} height ${getComputedStyle(parent).height}; marginBox display ${getComputedStyle(marginBox).display}`,
            };
        }, pageId);
    };

    const control = await fitOf(controlPage);
    const old = await fitOf(oldPage);
    expect(
        control.groupHeight,
        "Today's Just Text page should fill its margin box.",
    ).toBeGreaterThan(control.marginBoxHeight * 0.9);
    expect(
        old.groupHeight,
        `The old Just Text page's text group is ${Math.round(old.groupHeight)}px tall in a margin box ${Math.round(old.marginBoxHeight)}px tall (${old.detail}).`,
    ).toBeGreaterThan(old.marginBoxHeight * 0.9);
    expect(
        old.overflowing,
        "The old page's empty box shows as overflowing.",
    ).toBe(false);
});
