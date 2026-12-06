// A template's author can give a template page a description, which the Add Page dialog shows
// beside the page's preview when a book made from the template adds a page. Bloom has no UI for it:
// the Template Starter's own instructions say to quit Bloom and edit the template's HTML, filling in
// the page's `pageDescription` div. Automates the manual test "Template Starter Page Description".
//
// The test does what those instructions say: it makes a template with Template Starter, adds a page
// from Basic Book, quits Bloom, writes the description into the template's .htm, starts Bloom
// again, makes a book from the template, and selects the template's page in that book's Add Page
// dialog. The dialog takes the description from the template page's first `.pageDescription`
// element (getPageDescription in PageChooserDialog.tsx).

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    closeAddPageDialog,
    openAddPageDialog,
    selectPageInAddPageDialog,
} from "../helpers/addPageDialog";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromBookInCollectionWithItsMenu,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { bookHtmlPath, readPagesOnDisk } from "../helpers/bookHtml";
import { waitForCollectionReady } from "../helpers/collection";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "template-starter-page-description",
        languages: ["en"],
    },
});

// The template's title, which is also its folder name. A developer's machine can hold a downloaded
// template called "My Template", Template Starter's own name for a new template, so the test gives
// its template a name of its own.
const TEMPLATE_TITLE = "TC74 Described Template";
// The Basic Book page the template offers, and so the label the Add Page dialog shows for it.
const PAGE_LABEL = "Just Text";
// The description the author writes. No template page that Bloom ships has these words.
const PAGE_DESCRIPTION =
    "TC74: a page for one paragraph of the story, with no picture.";

/**
 * The template's HTML with the description of the page `pageId` set to `description`. The page's
 * `pageDescription` div gets the text, as the Template Starter's instructions show; a page that has
 * no such div gets one, in English, as the first thing inside the page.
 */
function withPageDescription(
    html: string,
    pageId: string,
    description: string,
): string {
    const idAt = html.indexOf(`id="${pageId}"`);
    if (idAt < 0)
        throw new Error(`The template's HTML has no page with id ${pageId}.`);
    const pageStart = html.lastIndexOf("<div", idAt);
    const nextPage = html.indexOf('class="bloom-page', idAt);
    const pageEnd =
        nextPage < 0 ? html.length : html.lastIndexOf("<div", nextPage);
    const pageHtml = html.slice(pageStart, pageEnd);
    const descriptionDiv =
        /(<div\b[^>]*\bclass="[^"]*\bpageDescription\b[^"]*"[^>]*>)[\s\S]*?(<\/div>)/;
    const newPageHtml = descriptionDiv.test(pageHtml)
        ? pageHtml.replace(descriptionDiv, `$1${description}$2`)
        : pageHtml.replace(
              />/,
              `><div class="pageDescription" lang="en">${description}</div>`,
          );
    return html.slice(0, pageStart) + newPageHtml + html.slice(pageEnd);
}

test("a description written into a Template Starter template's page shows in Add Page for a book made from it [Test Case ID 74]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    // The Add Page helpers find the dialog and its buttons by their English wording, and a freshly
    // launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    let page = bloomApp.page;

    const templateFolder = await step(
        "Make a template with Template Starter and give it a title",
        async () => {
            await makeBookFromTemplate(page, "Template Starter");
            // The template's title is the "Template Title" box of its "About" page. Leaving that
            // page saves it, and Bloom then renames the folder to match; wait for that before
            // adding a page, so the rename does not land in the middle of an add.
            const pages = await getPages(page);
            const aboutPage = pages.find((p) => p.caption === "About");
            expect(
                aboutPage,
                `Template Starter made a book with no "About" page. Its pages: ` +
                    pages.map((p) => p.caption).join(", "),
            ).toBeDefined();
            await goToPage(page, aboutPage!.id);
            await typeInGroup(page, ".title", "en", TEMPLATE_TITLE);
            await goToPage(page, pages[0].id);
            const folder = await findBookFolder(page, TEMPLATE_TITLE);
            expect(
                Path.basename(folder),
                "Bloom did not rename the template's folder to match its new title",
            ).toBe(TEMPLATE_TITLE);
            return folder;
        },
    );
    if (!templateFolder) throw new Error("No template was made.");

    await step(`Add a "${PAGE_LABEL}" page to the template`, async () => {
        await addPage(page, PAGE_LABEL, 1, "Basic Book");
        expect(
            (await getContentPages(page)).length,
            "the template did not end up with the page added to it",
        ).toBe(1);
        // Leave the page, so that Bloom writes it to the template's file.
        const cover = (await getPages(page)).find((p) => !p.isContentPage);
        expect(cover, "the template has no front matter page").toBeDefined();
        await goToPage(page, cover!.id);
    });

    const restarted = await step(
        "Quit Bloom, write a description into the template page's HTML, and start Bloom again",
        async () => {
            // Read the page's id while Bloom is still running: readPagesOnDisk parses with the page.
            const templatePages = (
                await readPagesOnDisk(page, templateFolder)
            ).filter((p) => p.label === PAGE_LABEL);
            expect(
                templatePages.length,
                `the template's file should hold one "${PAGE_LABEL}" page`,
            ).toBe(1);
            const pageId = templatePages[0].id;
            return bloomApp.restart(() => {
                const htmPath = bookHtmlPath(templateFolder);
                const html = fs.readFileSync(htmPath, "utf8");
                expect(
                    html,
                    "test setup: the template's file should not hold the description yet",
                ).not.toContain(PAGE_DESCRIPTION);
                const edited = withPageDescription(
                    html,
                    pageId,
                    PAGE_DESCRIPTION,
                );
                fs.writeFileSync(htmPath, edited, "utf8");
            });
        },
    );
    if (!restarted) throw new Error("Bloom did not restart.");
    page = restarted;

    await step(
        "Check that Bloom kept the description in the template's file",
        async () => {
            await waitForCollectionReady(page);
            expect(
                fs.readFileSync(bookHtmlPath(templateFolder), "utf8"),
                "the description written into the template's file is gone",
            ).toContain(PAGE_DESCRIPTION);
        },
    );

    const bookFolder = await step("Make a new book from the template", () =>
        makeBookFromBookInCollectionWithItsMenu(page, templateFolder),
    );
    if (!bookFolder) throw new Error("No book was made from the template.");

    await step(
        `Open Add Page, select the template's "${PAGE_LABEL}" page, and check its description shows`,
        async () => {
            expect(
                Path.normalize(bookFolder),
                "Bloom did not make a new book; it is showing the template",
            ).not.toBe(Path.normalize(templateFolder));
            await openAddPageDialog(page);
            const dialog = await selectPageInAddPageDialog(
                page,
                PAGE_LABEL,
                TEMPLATE_TITLE,
            );
            // The description must be on screen, not only in the dialog's markup.
            await expect(
                dialog
                    .locator("#previewDescriptionTextContainer")
                    .getByText(PAGE_DESCRIPTION, { exact: true }),
                `the Add Page dialog does not show the description of the template's "${PAGE_LABEL}" page`,
            ).toBeVisible({ timeout: slowed(15000) });
            await closeAddPageDialog(page);
        },
    );
});
