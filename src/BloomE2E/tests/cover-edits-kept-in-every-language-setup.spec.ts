// What a person puts on a cover is kept, whichever of the collection's languages are the same
// language (BL-17466). Bloom empties a box in Language 3 when its text is the same as Language 2's,
// so that the two do not repeat each other on the title page. In a collection where Language 2 and
// Language 3 were the same language, that emptied the cover title the person had just typed. And
// because a custom cover is saved as one whole margin box, and the page's own lang was Language 3,
// it emptied every element on a custom cover too.
//
// Each test opens one collection setup, makes a book, and then:
//   - types the title in every language the standard front cover shows, and checks the saved book;
//   - gives the front cover, the inside back cover and the outside back cover a custom layout, drops
//     a speech bubble on each, types in it, leaves the page and comes back, and checks that the
//     cover still has every element, on screen and in the saved book;
//   - switches the front cover back to the standard layout and checks that the title is kept.

import { expect, test } from "../fixtures/bloomTest";
import {
    readSavedCanvasTexts,
    readSavedTextBoxTexts,
} from "../helpers/bookHtml";
import {
    findBookFolder,
    findPageByCaption,
    getLanguagesShownInGroup,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    getCanvasElementCount,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { readSavedBubbleSpecs } from "../helpers/canvasToolOptions";
import {
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "cover-edits-kept",
        languages: ["en"],
        // A custom cover layout is a subscription feature.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * Every way the collection's three languages can repeat one another, plus a collection with no
 * Language 3 and one with a single language. Language tags only, in the order Language 1,
 * Language 2, Language 3.
 */
const kLanguageSetups: { description: string; languages: string[] }[] = [
    {
        description: "all three languages differ",
        languages: ["fr", "es", "en"],
    },
    { description: "Language 1 is Language 2", languages: ["en", "en", "fr"] },
    { description: "Language 2 is Language 3", languages: ["fr", "en", "en"] },
    { description: "Language 1 is Language 3", languages: ["en", "fr", "en"] },
    {
        description: "all three are one language",
        languages: ["en", "en", "en"],
    },
    { description: "there is no Language 3", languages: ["fr", "en"] },
    { description: "there is only Language 1", languages: ["en"] },
];

/** The covers that offer a custom layout, by their caption in the page list. */
const kCustomCovers = [
    "Front Cover",
    "Inside Back Cover",
    "Outside Back Cover",
];

/**
 * The title typed in one language's box on the cover of the book made for setup number `setup`.
 * The tests share one collection, and Bloom names a book's folder after its title, so each setup's
 * titles differ from every other's.
 */
function titleIn(language: string, setup: number): string {
    return `Title ${language} ${setup}`;
}

for (const [setupNumber, setup] of kLanguageSetups.entries()) {
    test(`cover edits are kept when ${setup.description}`, async ({
        bloomApp,
    }) => {
        test.setTimeout(slowed(240000));
        const page = await restartWithCollectionSettings(bloomApp, {
            languages: setup.languages,
            subscriptionCode: kEnterpriseSubscriptionCode,
        });
        await makeBookFromTemplate(page, "Basic Book");
        const frontCover = await findPageByCaption(page, "Front Cover");
        const titlePage = await findPageByCaption(page, "Title Page");
        const language1 = setup.languages[0];

        const { bookFolder, titles } =
            await test.step("a title typed on the standard front cover is kept", async () => {
                await goToPage(page, frontCover.id);
                const languages = [
                    ...new Set(
                        await getLanguagesShownInGroup(page, ".bookTitle"),
                    ),
                ];
                // Sanity check: the cover shows Language 1's title box, at least.
                expect(languages).toContain(language1);
                const titles: Record<string, string> = Object.fromEntries(
                    languages.map((language) => [
                        language,
                        titleIn(language, setupNumber),
                    ]),
                );
                for (const [language, title] of Object.entries(titles))
                    await typeInGroup(page, ".bookTitle", language, title);

                // Leaving the page saves it.
                await goToPage(page, titlePage.id);
                const bookFolder = await findBookFolder(
                    page,
                    titles[language1],
                );
                expect(
                    await readSavedTextBoxTexts(
                        page,
                        bookFolder,
                        frontCover.id,
                        ".bookTitle",
                    ),
                    "The saved front cover lost a title typed on it.",
                ).toMatchObject(titles);
                expect(
                    await readSavedTextBoxTexts(
                        page,
                        bookFolder,
                        titlePage.id,
                        "#titlePageTitleBlock",
                    ),
                    "The saved title page does not show the title typed on the cover.",
                ).toMatchObject(titles);
                return { bookFolder, titles };
            });

        for (const caption of kCustomCovers) {
            await test.step(`the ${caption} keeps what is on its custom layout`, async () => {
                const cover = await findPageByCaption(page, caption);
                const isFrontCover = caption === "Front Cover";
                await goToPage(page, cover.id);
                await choosePageLayout(page, "Custom");
                const elementsBefore = await getCanvasElementCount(page);
                // The custom layout is made from the standard one, so the front cover starts
                // with the title and the picture as elements. Bloom used to empty it on the save
                // that follows the switch, which left no canvas to drop anything on.
                if (isFrontCover)
                    expect(
                        elementsBefore,
                        "The front cover came out empty on switching to the custom layout.",
                    ).toBeGreaterThan(0);
                const bubble = await dragPaletteItemOntoCanvas(page, "speech");
                await selectCanvasElement(page, bubble);
                const bubbleText = `Bubble on the ${caption}`;
                await typeInCanvasElement(page, bubbleText);

                // THE ACTION UNDER TEST: leave the page, which saves it, and come back.
                await reloadPageBeingEdited(page);

                expect(
                    await getCanvasElementCount(page),
                    `The ${caption} lost elements when the page was left and shown again.`,
                ).toBe(elementsBefore + 1);
                expect(
                    (await readSavedBubbleSpecs(page, bookFolder, cover.id))
                        .length,
                    `The saved ${caption} does not have every element of its custom layout.`,
                ).toBe(elementsBefore + 1);
                const savedTexts = (
                    await readSavedCanvasTexts(
                        page,
                        bookFolder,
                        cover.id,
                        language1,
                    )
                ).map((saved) => saved.text);
                expect(savedTexts).toContain(bubbleText);
                // The custom layout is made from the standard one, so the front cover's title
                // goes with it.
                if (isFrontCover)
                    expect(
                        savedTexts,
                        "The custom front cover lost the title.",
                    ).toContain(titles[language1]);
            });
        }

        await test.step("switching the front cover back to standard keeps the title", async () => {
            await goToPage(page, frontCover.id);
            await choosePageLayout(page, "Standard");
            await goToPage(page, titlePage.id);
            expect(
                await readSavedTextBoxTexts(
                    page,
                    bookFolder,
                    frontCover.id,
                    ".bookTitle",
                ),
                "The front cover lost its title on going back to the standard layout.",
            ).toMatchObject(titles);
        });
    });
}
