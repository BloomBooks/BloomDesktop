// A book whose text is in Andika in a bold style, with a word inside that style bolded again
// directly, is uploaded to Bloom Library: the harvester must not report Andika as a missing font.
// Automates the manual test "Harvester Font Report Is Accurate" (Test Case ID 703), Verify 2.
//
// The browser draws a word that is bold twice over (a <strong> inside a bold style) at font-weight
// 900, a weight that Andika has no face of. The harvester's font report is the list of font
// families that Bloom's getfonts command finds in the book (bloom-harvester's FontChecker), and the
// harvester logs each family that it does not have as "Error: MissingFont - <family>" in the book
// record's harvestLog, which Bloom Library shows staff. So the test makes such a book, uploads it to
// dev.bloomlibrary.org for real, waits for the sandbox's harvester to finish with it, and checks that
// harvestLog has no MissingFont entry for Andika. It also reads the book as it was uploaded, to make
// sure that what the harvester read had the bold style in Andika and the directly bolded word.
//
// The case's other Verify lines are unit tests: a hyphenated family such as M-Myanmar1 comes out
// whole (Verify 1), and a font that only an unused style or an unpublished language names is left
// out (Verify 3), in GetUsedFontsCommandTests.cs and HtmlDomTests.cs.
//
// Like the other real-upload tests, it signs in to the sandbox as the shared test account, gives its
// book's title a prefix of its own, and deletes only books with that prefix (see
// findBooksUploadedBy). The account's password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD:
// without it the test skips locally and fails on CI.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { apiGetJson } from "../helpers/api";
import {
    chooseFont,
    closeFormatDialog,
    createStyle,
    getStyleIdShown,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
    toggleEmphasis,
} from "../helpers/formatDialog";
import {
    selectLastWordIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    fetchUploadedBookBytes,
    fetchUploadedBookHtml,
    findBooksUploadedBy,
    getLatestUploadBaseUrl,
    waitForHarvestToFinish,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import { slowed } from "../fixtures/slowMode";

const LANG = "en";

test.use({
    collectionSpec: {
        name: "upload-harvester-font-report-bold",
        languages: [LANG],
    },
});

const FONT = "Andika";

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Harvester Font Report Bold";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

const GROUP = ".bloom-translationGroup";
const PAGE_TEXT = "Bold words in Andika with one extra";
/** The style that carries the font and the bold. Style names are letters only. */
const BOLD_STYLE = "AndikaBold";

let login: IBloomLibraryLogin | undefined;

/**
 * The declarations that `html` (a page's markup, with its <style> elements) gives the style
 * `styleId`, from every rule whose selector names the class `<styleId>-style`, joined.
 */
function styleDeclarations(html: string, styleId: string): string {
    const rule = new RegExp(`\\.${styleId}-style\\b[^{]*\\{([^}]*)\\}`, "g");
    return [...html.matchAll(rule)].map((m) => m[1]).join(";");
}

test.describe("Andika, bold through a style and again directly, uploaded to dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("the harvester does not report Andika as missing when a word is bold twice over [Test Case ID 703]", async ({
        page,
        step,
    }) => {
        skipIfNoLibraryPassword();
        const fonts = (
            await apiGetJson<{ fonts: string[] }>(page, "fonts/names")
        ).fonts;
        test.skip(
            !fonts.includes(FONT),
            `Bloom does not offer ${FONT} on this machine, so the Format dialog cannot choose it. ` +
                `Install ${FONT} to run this test.`,
        );
        // One real upload and one harvest.
        test.setTimeout(slowed(600000) + slowed(900000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        await step(
            `Make a book whose page text is in a bold style in ${FONT}, with its last word bolded directly too`,
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                await typeInGroup(page, ".bookTitle", LANG, BOOK_TITLE);
                await addPage(page, "Just Text", 1);
                const [contentPage] = await getContentPages(page);
                await goToPage(page, contentPage.id);
                await typeInGroup(page, GROUP, LANG, PAGE_TEXT);
                const box = await clickInGroup(page, GROUP, LANG);
                await scrollFormatGearIntoView(page);
                await openFormatDialog(page);
                await showFormatDialogTab(page, "styleName");
                await createStyle(page, BOLD_STYLE);
                expect(await getStyleIdShown(page)).toBe(BOLD_STYLE);
                await showFormatDialogTab(page, "characters");
                await chooseFont(page, FONT);
                expect(await toggleEmphasis(page, "bold")).toBe(true);
                await closeFormatDialog(page);

                const word = await selectLastWordIn(page, box);
                expect(
                    await toggleSelectionFormatting(page, "bold"),
                    `The selection toolbar's bold button should turn on for "${word}".`,
                ).toBe(true);
                // What the case is about: the word is drawn at weight 900 in Andika.
                const drawn = await box.evaluate((boxElement, wanted) => {
                    const strong = [
                        ...boxElement.querySelectorAll("strong, b"),
                    ].find((e) => e.textContent?.includes(wanted));
                    if (!strong) return null;
                    const style = getComputedStyle(strong);
                    return {
                        weight: style.fontWeight,
                        family: style.fontFamily,
                    };
                }, word.trim());
                expect(
                    drawn,
                    `"${word}" should be in a <strong> after the bold button. The box holds: ${await box.innerHTML()}`,
                ).not.toBeNull();
                expect(drawn!.weight).toBe("900");
                expect(
                    drawn!.family.split(",")[0].replace(/["']/g, "").trim(),
                ).toBe(FONT);
                await waitForSnapshotStreamIdle(page);
            },
        );

        await step("Upload the book to dev.bloomlibrary.org", async () => {
            // Leaving Edit for Publish saves the book.
            await openPublishToWeb(page);
            await clickToFixMissingItem(page, "Copyright");
            await setCopyrightHolder(page, "Bloom Automated Test");
            await acceptAllAgreements(page);
            await uploadBookForReal(page);
        });

        const record = await step(
            "The harvester finishes with the book",
            async () => {
                const books = await findBooksUploadedBy(login!, BOOK_TITLE);
                expect(
                    books,
                    `The sandbox should have one record titled "${BOOK_TITLE}" after the upload.`,
                ).toHaveLength(1);
                const finished = await waitForHarvestToFinish(
                    books[0].bookInstanceId,
                );
                expect(
                    finished.harvestState,
                    `The harvester should have finished "${BOOK_TITLE}" without failing. Its log: ` +
                        `${finished.harvestLog.join(" | ")}`,
                ).toBe("Done");
                return finished;
            },
        );
        if (!record) throw new Error("The harvest step returned no record.");

        await step(
            `The book as uploaded has the bold style in ${FONT} and the directly bolded word`,
            async () => {
                const baseUrl = await getLatestUploadBaseUrl(record);
                const html = await fetchUploadedBookHtml(baseUrl);
                const declarations = styleDeclarations(html, BOLD_STYLE);
                // Andika is the collection's default font, so Bloom names it for the language in
                // defaultLangStyles.css rather than in the style; the harvester's font report
                // reads both (GetUsedFontsCommand).
                const defaultLangStyles = (
                    await fetchUploadedBookBytes(
                        baseUrl,
                        "defaultLangStyles.css",
                    )
                ).toString("utf8");
                const namesFont = new RegExp(
                    `font-family:\\s*["']?${FONT}["']?\\s*(!important)?\\s*[;}]`,
                );
                const languageRule = new RegExp(
                    `\\[lang=['"]${LANG}['"]\\][^{]*\\{([^}]*)\\}`,
                ).exec(defaultLangStyles);
                expect(
                    namesFont.test(declarations) ||
                        (!!languageRule && namesFont.test(languageRule[1])),
                    `The uploaded book should name ${FONT} for its text, in its ${BOLD_STYLE} style ` +
                        `or in defaultLangStyles.css for "${LANG}". The style: ${declarations}. ` +
                        `defaultLangStyles.css: ${defaultLangStyles}`,
                ).toBe(true);
                expect(
                    declarations,
                    `The uploaded book's ${BOLD_STYLE} style should be bold.`,
                ).toMatch(/font-weight:\s*(bold|700)\b/);
                expect(
                    html,
                    "The uploaded book should hold the directly bolded word.",
                ).toMatch(/<(strong|b)\b[^>]*>\s*extra\s*<\/\1>/);
            },
        );

        await step(
            `The harvester's log does not report ${FONT} as a missing font`,
            async () => {
                const missingFonts = record.harvestLog.filter((entry) =>
                    /\bMissingFont\b/.test(entry),
                );
                expect(
                    missingFonts,
                    `The harvester should report no missing font for "${BOOK_TITLE}". Its log: ` +
                        `${record.harvestLog.join(" | ")}`,
                ).toEqual([]);
            },
        );
    });
});
