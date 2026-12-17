// The author of a template gives each of its pages a label, which the Add Page dialog shows under the
// page in every book made from the template. The Template Starter's own instructions ("Label Your
// Pages") say to click the label above the top left of the page and type a new one. On a template
// page, the bar of controls above the page shows the page's label in a box at its start. This checks
// that a click on that box reaches it, and that what the author types there is tidied as the page's
// label is and saved with the template. The bar once covered the label, so that no click reached it
// (BL-17185).

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    abovePageControls,
    addPage,
    editablePageFrame,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readPagesOnDisk } from "../helpers/bookHtml";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "template-page-label", languages: ["en"] },
});

// The template's title, which is also its folder name. Template Starter names every new template
// "My Template", and a developer's machine can hold a downloaded template of that name, so the test
// gives its template a name of its own.
const TEMPLATE_TITLE = "BL-17185 Labelled Template";
// The Basic Book page the template gets, and so the label that page comes with.
const ORIGINAL_LABEL = "Basic Text & Image";
// What the author types as the page's new label. The label also names the page's thumbnail file, so
// Bloom drops the colon, which a Windows file name cannot hold.
const TYPED_LABEL = "Picture: Above Story";
// The label Bloom keeps. No page that Bloom ships has this label.
const SAVED_LABEL = "Picture Above Story";

test("a template page's label can be clicked and renamed [BL-17185]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const templateFolder = await step(
        "Make a template with Template Starter and give it a title",
        async () => {
            await makeBookFromTemplate(page, "Template Starter");
            const pages = await getPages(page);
            const aboutPage = pages.find((p) => p.caption === "About");
            expect(
                aboutPage,
                `Template Starter made a book with no "About" page. Its pages: ` +
                    pages.map((p) => p.caption).join(", "),
            ).toBeDefined();
            await goToPage(page, aboutPage!.id);
            await typeInGroup(page, ".title", "en", TEMPLATE_TITLE);
            // Leaving the About page saves it, and Bloom then renames the folder to match.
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

    const labelledPageId = await step(
        "Add a page from Basic Book to the template",
        async () => {
            await addPage(page, ORIGINAL_LABEL, 1, "Basic Book");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.map((p) => p.caption),
                "the template did not end up with the page added to it",
            ).toEqual([ORIGINAL_LABEL]);
            return contentPages[0].id;
        },
    );
    if (!labelledPageId) throw new Error("No page was added to the template.");

    await step(
        "Check that the page's label shows above the page where a click reaches it",
        async () => {
            const field = abovePageControls(page).locator(
                ".template-page-label",
            );
            await expect(
                field,
                "nothing above the template page shows its label for the author to edit",
            ).toHaveValue(ORIGINAL_LABEL);
            // What a click at the middle of the label lands on: the label itself, or, when
            // something covers it, a description of that thing.
            await expect
                .poll(
                    () =>
                        field.evaluate((el) => {
                            const box = el.getBoundingClientRect();
                            const hit = document.elementFromPoint(
                                box.left + box.width / 2,
                                box.top + box.height / 2,
                            );
                            if (hit === el) return "label";
                            if (!hit) return "nothing";
                            return `<${hit.tagName.toLowerCase()} class="${hit.className}">`;
                        }),
                    {
                        message:
                            "a click on the template page's label lands on something that covers it",
                    },
                )
                .toBe("label");
        },
    );

    await step("Rename the page by typing in its label", async () => {
        const frame = editablePageFrame(page);
        const field = abovePageControls(page).locator(".template-page-label");
        await field.click();
        await expect(
            field,
            "the click on the label did not put the caret in it",
        ).toBeFocused();
        await page.keyboard.press("Control+A");
        await page.keyboard.type(TYPED_LABEL);
        await expect(
            frame.locator(".bloom-page .pageLabel"),
            "the page's own label did not get the new label, tidied, as the author typed it",
        ).toHaveText(SAVED_LABEL);
        await expect(
            field,
            "the label box does not show the label that the page keeps",
        ).toHaveValue(SAVED_LABEL);
        // Leaving the page saves it. The author goes to another page straight from the field,
        // with the caret still in it.
        await expect(field).toBeFocused();
        const cover = (await getPages(page)).find((p) => !p.isContentPage);
        expect(cover, "the template has no front matter page").toBeDefined();
        await goToPage(page, cover!.id);
    });

    await step("Check that the template saved the new label", async () => {
        await expect
            .poll(
                async () =>
                    (await readPagesOnDisk(page, templateFolder)).find(
                        (p) => p.id === labelledPageId,
                    )?.label,
                {
                    timeout: slowed(30000),
                    message:
                        "the template's file never held the label typed for its page",
                },
            )
            .toBe(SAVED_LABEL);
    });
});
