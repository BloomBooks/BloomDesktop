// Translating a shell book into one, two and three languages. Automates the manual test
// "Translate In Multiple Languages" (Test Case ID 131), whose card asks whether a shell can be
// translated with one, two and three languages, and if so to test it.
//
// The test makes a book from "The Moon and the Cap" in the Sample Shells that Bloom installs, whose
// pages have English, Spanish, French and Tibetan text, in a collection whose three languages
// (Tok Pisin, German and Swahili) the shell has no text in. It shows the book in one language, and
// translates the first page; in two, and translates the second; in three, and translates the third.
// On each page it checks that the text box offers an empty box for each language the book shows,
// and that the box's source bubble offers the shell's own text to translate from. At the end it
// reads the saved book: each page holds the translation typed into each of its languages, beside
// the shell's own text, which the translation left as it was.

import { expect, test } from "../fixtures/bloomTest";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    expectLanguagesShownInGroup,
    getContentPages,
    goToPage,
    makeBookFromSourceBook,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    getShownBoxes,
    getSourceBubble,
    getSourceBubbleText,
} from "../helpers/sourceBubbles";
import { slowed } from "../fixtures/slowMode";

// L1, L2 and L3 of the collection, in that order. The shell has no text in any of them.
const L1 = "tpi";
const L2 = "de";
const L3 = "sw";
const LANGUAGES = [L1, L2, L3];

test.use({
    collectionSpec: { name: "translate-shell-languages", languages: LANGUAGES },
});

const kShell = "The Moon and the Cap";
/** The text box of each of the shell's content pages; each page has one, below its picture. */
const GROUP = ".bloom-translationGroup.bloom-trailingElement";

/**
 * What the test types on the page it translates with `count` languages shown, by language. Each
 * text names its page and language, so a translation saved on the wrong page or in the wrong box
 * cannot pass for the right one.
 */
function translations(count: number): Record<string, string> {
    return Object.fromEntries(
        LANGUAGES.slice(0, count).map((language) => [
            language,
            `Page ${count} in ${language}, translated with ${count} language${count > 1 ? "s" : ""}`,
        ]),
    );
}

/** `text` with all its white space taken out. */
function withoutSpaces(text: string): string {
    return text.replace(/\s+/g, "");
}

/** The languages that have text in `texts`, sorted. */
function languagesWithText(texts: Record<string, string>): string[] {
    return Object.keys(texts)
        .filter((language) => texts[language] !== "")
        .sort();
}

test("a shell can be translated with one, two and three languages, each beside the shell's own text [Test Case ID 131]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const bookFolder = await step(
        `Make a book from the shell "${kShell}"`,
        () => makeBookFromSourceBook(page, "Sample Shells", kShell),
    );
    if (!bookFolder) throw new Error("The book was never made.");
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "The shell should have at least four content pages: three to translate, and one to leave the last of them for.",
    ).toBeGreaterThanOrEqual(4);

    // The shell's own text on each of the three pages, as the new book saved it before any
    // translation, by language.
    const shellTexts: Record<string, string>[] = [];
    for (let index = 0; index < 3; index++) {
        const texts = await readSavedTextBoxTexts(
            page,
            bookFolder,
            contentPages[index].id,
            GROUP,
        );
        expect(
            texts.en,
            `Sanity check: content page ${index + 1} of the shell should have English text to translate from. It has ${JSON.stringify(texts)}.`,
        ).toBeTruthy();
        for (const language of LANGUAGES)
            expect(
                texts[language] ?? "",
                `Sanity check: the shell should have no ${language} text on content page ${index + 1}.`,
            ).toBe("");
        shellTexts.push(texts);
    }

    for (const count of [1, 2, 3]) {
        const shown = LANGUAGES.slice(0, count);
        const contentPage = contentPages[count - 1];
        await step(
            `Show ${count} language${count > 1 ? "s" : ""} and translate content page ${count}`,
            async () => {
                await goToPage(page, contentPage.id);
                await setContentLanguages(page, shown);
                await expectLanguagesShownInGroup(
                    page,
                    GROUP,
                    shown,
                    `With the book in ${shown.join(", ")}, the text box should show a box for each of those languages and no other.`,
                );
                expect(
                    (await getShownBoxes(page, GROUP)).filter(
                        (box) => box.text !== "",
                    ),
                    "Before the translation, each box the page shows should be empty.",
                ).toEqual([]);

                const bubble = await getSourceBubble(page, GROUP, L1);
                expect(
                    bubble.shown,
                    "The text box should show a source bubble to translate from.",
                ).toBe(true);
                const shellLanguages = languagesWithText(shellTexts[count - 1]);
                expect(
                    bubble.texts.map((text) => text.lang).sort(),
                    "The source bubble should offer each language the shell has text in on this page.",
                ).toEqual(shellLanguages);
                // The bubble runs a box's paragraphs together, while the saved file has white
                // space between them, so the words are compared without their spacing.
                for (const language of shellLanguages)
                    expect(
                        withoutSpaces(
                            await getSourceBubbleText(page, GROUP, language),
                        ),
                        `The source bubble's ${language} should be the shell's ${language} text.`,
                    ).toBe(withoutSpaces(shellTexts[count - 1][language]));

                const typed = translations(count);
                for (const language of shown)
                    await typeInGroup(page, GROUP, language, typed[language]);
            },
        );
    }

    await step("Leave the last page, which saves it", () =>
        goToPage(page, contentPages[3].id),
    );

    await step(
        "Each page saved its translations beside the shell's own text",
        async () => {
            for (const count of [1, 2, 3]) {
                const saved = await readSavedTextBoxTexts(
                    page,
                    bookFolder,
                    contentPages[count - 1].id,
                    GROUP,
                );
                const expected: Record<string, string> = {
                    ...Object.fromEntries(
                        languagesWithText(shellTexts[count - 1]).map(
                            (language) => [
                                language,
                                shellTexts[count - 1][language],
                            ],
                        ),
                    ),
                    ...translations(count),
                };
                expect(
                    Object.fromEntries(
                        languagesWithText(saved).map((language) => [
                            language,
                            saved[language],
                        ]),
                    ),
                    `Content page ${count}, translated with ${count} language${count > 1 ? "s" : ""}, should hold its translations and the shell's text, and nothing else.`,
                ).toEqual(expected);
            }
        },
    );
});
