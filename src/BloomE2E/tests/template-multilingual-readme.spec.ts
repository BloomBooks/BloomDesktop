// A template's author can describe the template in several languages: a ReadMe-<lang>.md file in
// the template's folder for each one. When the template is selected on the Collections tab, Bloom
// shows the ReadMe in the language of its UI, under the preview of the book, and the English one
// when there is none in that language. Automates the manual test "Template Multilingual ReadMe
// Files".
//
// Bloom picks the file in BloomFileLocator.GetBestLocalizedFile (from Book.AboutBookMdPath), turns
// its Markdown into HTML in WorkspaceView.GetCurrentSelectedBookInfo, and the book pane
// (CollectionsTabBookPane.tsx) shows that HTML in a frame of its own.
//
// The English ReadMe also shows a picture from the template's ReadMeImages folder, as Template
// Starter's own ReadMe tells authors to do. The picture loads only when the HTML that Bloom makes
// from the Markdown is served from an address in the template's folder, against which the
// picture's relative link resolves (BL-17279).
//
// The manual case has the tester put the template in a source collection and look at it from
// another collection, under Sources for New Books. Bloom's only source collections besides the
// factory ones are in the user's own installed-collections folder, which an e2e Bloom shares with
// the developer's Bloom, so the test selects the template in its own collection. The ReadMe is
// chosen and shown by the same code wherever the template is.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import { makeSolidColorPng } from "../helpers/paintedPixels";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "template-multilingual-readme",
        languages: ["en"],
    },
});

// The template's title, which is also its folder name. A developer's machine can hold a template
// called "My Template", Template Starter's own name for a new one, so the test names its own.
const TEMPLATE_TITLE = "TC75 Readme Template";

// What the author writes in each ReadMe. Each has a heading and a paragraph, so that the test sees
// that Bloom turned the Markdown into HTML and did not show it as plain text.
const README = {
    en: {
        heading: "Weekly lessons template",
        paragraph: "Make one book for each week of the school year.",
    },
    fr: {
        heading: "Modèle de leçons hebdomadaires",
        paragraph: "Faites un livre pour chaque semaine de l'année scolaire.",
    },
};

// The picture that the English ReadMe shows, as the Markdown links it: a PNG in the template's
// ReadMeImages folder, README_IMAGE_WIDTH pixels wide.
const README_IMAGE_PATH = "ReadMeImages/example.png";
const README_IMAGE_WIDTH = 8;

/** The frame under the book's preview in which the Collections tab shows the book's ReadMe. */
const readmeFrame = (page: Page) =>
    page
        .getByTestId("collections-tab-book-pane")
        .getByTestId("collections-tab-book-readme");

/**
 * Select the template on the Collections tab, and check that the pane under its preview shows the
 * ReadMe written in `lang`: the heading and the paragraph, as HTML, and for English the picture
 * from the template's ReadMeImages folder, loaded.
 */
async function expectReadmeShown(
    page: Page,
    templateFolder: string,
    lang: keyof typeof README,
): Promise<void> {
    await switchTab(page, "collection");
    await selectBook(page, templateFolder);
    const frame = readmeFrame(page);
    await expect(
        frame,
        "the Collections tab shows no ReadMe under the template's preview",
    ).toBeVisible({ timeout: slowed(30000) });
    const content = frame.contentFrame();
    await expect(
        content.getByRole("heading", { level: 1 }),
        `the ReadMe's heading is not the one in ReadMe-${lang}.md`,
    ).toHaveText(README[lang].heading, { timeout: slowed(30000) });
    await expect(
        content.locator("p").first(),
        `the ReadMe's paragraph is not the one in ReadMe-${lang}.md`,
    ).toHaveText(README[lang].paragraph);
    const images = content.locator("img");
    const hasPicture = lang === "en";
    await expect(
        images,
        `the ReadMe does not show the pictures that ReadMe-${lang}.md has`,
    ).toHaveCount(hasPicture ? 1 : 0);
    if (!hasPicture) return;
    // A picture that did not load has a natural width of 0.
    await expect
        .poll(
            () => images.evaluate((img: HTMLImageElement) => img.naturalWidth),
            {
                message: `the ReadMe's picture did not load from ${README_IMAGE_PATH} in the template's folder`,
                timeout: slowed(30000),
            },
        )
        .toBe(README_IMAGE_WIDTH);
}

test("a template made with Template Starter shows its ReadMe in the UI language, falling back to English [Test Case ID 75]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    // A freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);

    const templateFolder = await step(
        "Make a template with Template Starter and give it a title",
        async () => {
            const page = bloomApp.page;
            await makeBookFromTemplate(page, "Template Starter");
            // The template's title is the "Template Title" box of its "About" page. Leaving that
            // page saves it, and Bloom then renames the folder to match.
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

    await step(
        "Give the template a ReadMe-en.md with a picture and a ReadMe-fr.md",
        async () => {
            await makeSolidColorPng(
                bloomApp.page,
                Path.join(templateFolder, README_IMAGE_PATH),
                README_IMAGE_WIDTH,
                README_IMAGE_WIDTH,
                { r: 0, g: 128, b: 0, a: 255 },
            );
            for (const lang of ["en", "fr"] as const) {
                const picture =
                    lang === "en" ? `\n![](${README_IMAGE_PATH})\n` : "";
                fs.writeFileSync(
                    Path.join(templateFolder, `ReadMe-${lang}.md`),
                    `# ${README[lang].heading}\n\n${README[lang].paragraph}\n${picture}`,
                    "utf8",
                );
            }
            // Sanity check: no other ReadMe that Bloom could pick instead.
            expect(
                fs
                    .readdirSync(templateFolder)
                    .filter((f) => /^readme-/i.test(f))
                    .sort(),
                "the template's folder holds ReadMe files the test did not write",
            ).toEqual(["ReadMe-en.md", "ReadMe-fr.md"]);
        },
    );

    await step(
        "With Bloom in English, the template shows the English ReadMe",
        () => expectReadmeShown(bloomApp.page, templateFolder, "en"),
    );

    await step(
        "With Bloom in French, the template shows the French ReadMe",
        async () => {
            await setUiStateViaApi(bloomApp, "fr", false);
            await expectReadmeShown(bloomApp.page, templateFolder, "fr");
        },
    );

    await step(
        "With Bloom in Spanish, for which the template has no ReadMe, it shows the English one",
        async () => {
            await setUiStateViaApi(bloomApp, "es-ES", false);
            await expectReadmeShown(bloomApp.page, templateFolder, "en");
        },
    );
});
