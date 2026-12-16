// A BloomPUB carries the fonts its text needs, so that Bloom Reader shows the book in them: Bloom
// copies each font file into the BloomPUB beside the book and declares it in fonts.css with an
// @font-face rule (BloomPubMaker.EmbedFonts). It embeds only the fonts that published text is drawn
// in: not the font of a language left out of the publication, and not the font of a style that no
// text uses any more. It never embeds Andika, which Bloom Reader has already.
//
// Automates the manual test "Font Embedding In BloomPUB" (Test Case ID 193). The manual case uses a
// book with four fonts: one each for Language 1, Language 2 and French, and one for the Big Words
// style. It takes them away one by one (French out of the publication, then the page in Big Words
// back to Normal, then Andika for Language 1 and Language 2) and checks after each that the
// BloomPUB stops carrying that font.
//
// A test machine has only two fonts that Bloom may embed and that are not Andika: ABeeZee, which
// ships with Bloom (DistFiles/fonts), and one more, which the nightly runner has from
// bloom-testing-inputs (Luciole; another machine uses any such font it has). So the test gives
// the roles to those two fonts so that each step still takes one font out of the BloomPUB:
//
// - Language 1 and Language 2 use ABeeZee, and French uses the second font. The first BloomPUB
//   carries both, and the BloomPUB made after French is left out carries ABeeZee only.
// - Only then does the Big Words style get the second font. The page in Big Words brings the font
//   back into the BloomPUB, and the page going back to Normal takes it out again. Had Big Words
//   had the second font from the start, leaving French out would have taken nothing out.
// - Language 1 and Language 2 then get Andika in the Collection Settings dialog, and the BloomPUB
//   carries no font at all.
//
// The BloomPUB is read from the files that PREVIEW stages, which are the files that Save zips.
// Save itself opens the operating system's save dialog, which no test can answer.

import * as fs from "fs";
import * as Path from "path";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    chooseCollectionSettingsLanguageFont,
    getCollectionSettingsLanguageFont,
    openCollectionSettings,
    restartFromCollectionSettings,
    restartWithCollectionSettings,
    showCollectionSettingsPage,
    type ICollectionSettings,
} from "../helpers/collectionSettings";
import { pickEmbeddableFont } from "../helpers/fontChooser";
import {
    applyStyleById,
    chooseFont,
    closeFormatDialog,
    getStyleIdShown,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import {
    clickLanguage,
    expectLanguageRowsInAnyOrder,
    getLanguageRows,
    getLanguagesInBook,
    openPublishDestination,
    stageBloomPub,
} from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const L1 = "en";
const L2 = "es";
const FRENCH = "fr";
/** The font of Language 1 and Language 2 until the last step. It ships with Bloom. */
const BUNDLED_FONT = "ABeeZee";
/** The font that Bloom Reader has already, so a BloomPUB never carries it. */
const READER_FONT = "Andika";

const GROUP = ".bloom-translationGroup";
const BIG_WORDS_STYLE = "BigWords";
const NORMAL_STYLE = "normal";
const kLanguage1 = "Written Language 1";
const kLanguage2 = "Written Language 2";

const SETTINGS: ICollectionSettings = {
    languages: [L1, L2, FRENCH],
    fonts: [BUNDLED_FONT, BUNDLED_FONT],
};

test.use({
    collectionSpec: { name: "bloompub-embedded-fonts", ...SETTINGS },
});

test("a BloomPUB embeds the fonts its published text uses, and stops when they are no longer used [Test Case ID 193]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(480000));

    // The Collection Settings helpers find the Languages page and the language groups by their
    // English names. The UI language is a user setting, so it lasts through the restarts below.
    await step("Show Bloom in English", () =>
        setUiStateViaApi(bloomApp, "en", false),
    );

    const secondFont = await step(
        "Give Language 1 and Language 2 ABeeZee, and French a second font that Bloom may embed",
        async () => {
            const font = await pickEmbeddableFont(bloomApp.page, [
                BUNDLED_FONT,
                READER_FONT,
            ]);
            await restartWithCollectionSettings(bloomApp, {
                ...SETTINGS,
                fonts: [BUNDLED_FONT, BUNDLED_FONT, font],
            });
            return font;
        },
    );
    if (!secondFont)
        throw new Error("The step that picks a second font returned none.");
    let page = bloomApp.page;

    const book = await step(
        "Make a book with two pages of text in all three languages",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 2);
            await setContentLanguages(page, [L1, L2, FRENCH]);
            const [first, second] = await getContentPages(page);
            // Every page has French, so French is a complete translation: once the book stops
            // showing it, the BloomPUB's Text Languages still tick it by default, and the test
            // has to untick it, as the manual case does. An incomplete language starts unticked.
            await goToPage(page, first.id);
            await typeInGroup(page, GROUP, L1, "Words in English");
            await typeInGroup(page, GROUP, L2, "Palabras en español");
            await typeInGroup(page, GROUP, FRENCH, "Des mots en français");
            await goToPage(page, second.id);
            await typeInGroup(page, GROUP, L1, "Big words");
            await typeInGroup(page, GROUP, L2, "Palabras grandes");
            await typeInGroup(page, GROUP, FRENCH, "Des grands mots");
            // Leaving the page is what saves what was typed on it.
            await goToPage(page, first.id);
            return { bookFolder: folder, secondPageId: second.id };
        },
    );
    if (!book) throw new Error("The step that makes the book returned none.");
    const { bookFolder, secondPageId } = book;

    await step(
        "The BloomPUB embeds ABeeZee and the French font, and not Andika",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            await expectBloomPubFonts(page, [BUNDLED_FONT, secondFont]);
        },
    );

    await step(
        "Stop showing French in the book, and untick it in the BloomPUB's Text Languages",
        async () => {
            await switchTab(page, "edit");
            await setContentLanguages(page, [L1, L2]);
            await openPublishDestination(page, "BloomPUB");
            const french = (await getLanguagesInBook(page)).find(
                (l) => l.code === FRENCH,
            );
            if (!french)
                throw new Error(
                    "Bloom does not list French among the book's languages.",
                );
            const rowsBefore = await getLanguageRows(page, "text");
            const frenchRow = rowsBefore.find((r) => r.name === french.name);
            expect(
                frenchRow,
                "French should be ticked, and free to untick, before the test unticks it.",
            ).toMatchObject({ checked: true, disabled: false });
            await clickLanguage(page, "text", french.name);
            await expectLanguageRowsInAnyOrder(
                page,
                "text",
                rowsBefore.map((r) =>
                    r.name === french.name ? { ...r, checked: false } : r,
                ),
                "Clicking French should have unticked it, and nothing else",
            );
            // The check box changes at once, and publish/includeLanguage saves the choice in the
            // background (PublishLanguagesGroup), so a BloomPUB staged before Bloom has saved it
            // would still carry French.
            await expect
                .poll(
                    async () =>
                        (await getLanguagesInBook(page)).find(
                            (l) => l.code === FRENCH,
                        )?.includeText,
                    {
                        timeout: slowed(30000),
                        message:
                            "Bloom never recorded French as left out of the publication.",
                    },
                )
                .toBe(false);
        },
    );

    await step(
        "The BloomPUB no longer embeds the font that only French used",
        async () => {
            await expectBloomPubFonts(page, [BUNDLED_FONT]);
        },
    );

    await step(
        "Put page 2's English in the Big Words style, and give Big Words the second font",
        async () => {
            await switchTab(page, "edit");
            await goToPage(page, secondPageId);
            await clickInGroup(page, GROUP, L1);
            await scrollFormatGearIntoView(page);
            await openFormatDialog(page);
            await showFormatDialogTab(page, "styleName");
            await applyStyleById(page, BIG_WORDS_STYLE);
            expect(await getStyleIdShown(page)).toBe(BIG_WORDS_STYLE);
            await showFormatDialogTab(page, "characters");
            await chooseFont(page, secondFont);
            await closeFormatDialog(page);
            await waitForSnapshotStreamIdle(page);
        },
    );

    await step(
        "The BloomPUB embeds the second font again, now for the Big Words text",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            await expectBloomPubFonts(page, [BUNDLED_FONT, secondFont]);
        },
    );

    await step("Change page 2's style from Big Words to Normal", async () => {
        await switchTab(page, "edit");
        await goToPage(page, secondPageId);
        await clickInGroup(page, GROUP, L1);
        await scrollFormatGearIntoView(page);
        await openFormatDialog(page);
        await showFormatDialogTab(page, "styleName");
        expect(
            await getStyleIdShown(page),
            "Page 2's English should still be in Big Words before the test changes it.",
        ).toBe(BIG_WORDS_STYLE);
        await applyStyleById(page, NORMAL_STYLE);
        expect(await getStyleIdShown(page)).toBe(NORMAL_STYLE);
        await closeFormatDialog(page);
        await waitForSnapshotStreamIdle(page);
    });

    await step(
        "The BloomPUB no longer embeds the font that only Big Words used",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            await expectBloomPubFonts(page, [BUNDLED_FONT]);
        },
    );

    const reopenedPage = await step(
        "In Collection Settings, give Language 1 and Language 2 Andika",
        async () => {
            await switchTab(page, "collection");
            await openCollectionSettings(page);
            await showCollectionSettingsPage(page, "Languages");
            for (const heading of [kLanguage1, kLanguage2]) {
                // Polled: the fonts arrive after the page shows.
                await expect
                    .poll(() =>
                        getCollectionSettingsLanguageFont(page, heading),
                    )
                    .toBe(BUNDLED_FONT);
                await chooseCollectionSettingsLanguageFont(
                    page,
                    heading,
                    READER_FONT,
                );
            }
            // A font change has to reach every book, so OK becomes Restart, which
            // restartFromCollectionSettings checks, by its localized label, before pressing it.
            const reopened = await restartFromCollectionSettings(bloomApp);
            await selectBook(reopened, bookFolder);
            return reopened;
        },
    );
    if (!reopenedPage)
        throw new Error(
            "The step that restarts from Collection Settings returned no page.",
        );
    page = reopenedPage;

    await step("The BloomPUB embeds no font at all", async () => {
        await openPublishDestination(page, "BloomPUB");
        await expectBloomPubFonts(page, []);
    });
});

/** One @font-face rule of a BloomPUB's fonts.css. */
interface IFontFace {
    family: string;
    /** The font file the rule points to, which sits beside fonts.css. */
    file: string;
}

/** The extensions of the font files that Bloom knows (FontMetadata.fontFileTypesBloomKnows). */
const FONT_FILE = /\.(ttf|otf|woff|woff2)$/i;

/**
 * Stage the BloomPUB of the book that the BloomPUB screen shows, and expect it to embed exactly
 * the font families `families`, in any order: its fonts.css declares faces of those families and
 * no others, each face points to a font file that the BloomPUB carries, and the BloomPUB carries
 * no font file that no face points to.
 */
async function expectBloomPubFonts(
    page: Page,
    families: string[],
): Promise<void> {
    const folder = await stageBloomPub(page);
    const fontsCss = Path.join(folder, "fonts.css");
    expect(
        fs.existsSync(fontsCss),
        `The staged BloomPUB in ${folder} should have a fonts.css, even when it is empty.`,
    ).toBe(true);
    const faces = parseFontFaces(fs.readFileSync(fontsCss, "utf8"));
    expect(
        [...new Set(faces.map((f) => f.family))].sort(),
        `The BloomPUB's fonts.css should declare these font families and no others. It has: ${JSON.stringify(faces)}.`,
    ).toEqual([...families].sort());
    const fontFiles = fs
        .readdirSync(folder)
        .filter((name) => FONT_FILE.test(name))
        .sort();
    expect(
        fontFiles,
        "The BloomPUB should carry exactly the font files that its fonts.css points to.",
    ).toEqual([...new Set(faces.map((f) => f.file))].sort());
}

/** The @font-face rules of a fonts.css that BloomPubMaker.EmbedFonts wrote. */
function parseFontFaces(css: string): IFontFace[] {
    const rules = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    return rules.map((rule) => {
        const read = (pattern: RegExp, what: string): string => {
            const match = rule.match(pattern);
            if (!match)
                throw new Error(
                    `An @font-face rule of the BloomPUB's fonts.css has no ${what}: ${rule}`,
                );
            return match[1].trim();
        };
        return {
            family: read(/font-family:\s*'([^']+)'/, "font-family"),
            file: read(/src:\s*url\('([^']+)'\)/, "src url"),
        };
    });
}
