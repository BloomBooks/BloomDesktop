// Holding Ctrl+Shift+Space in a text box shows the invisible characters in it: each one is drawn as
// a symbol in Bloom's SymChar font, and a bubble names each kind. Letting go puts the characters
// back, so the text itself never changes.
// Automates the manual test "Show Invisible Characters" (Test Case ID 382).

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    pasteTextInGroup,
} from "../helpers/bookMaking";
import {
    getShownInvisibleNames,
    getShownInvisibles,
    holdShowInvisibles,
    isShowInvisiblesFontLoaded,
    releaseShowInvisibles,
} from "../helpers/showInvisibles";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "show-invisibles", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";
const WORD_JOINER = "\u2060";
const ZERO_WIDTH_NON_JOINER = "\u200C";
/** What the case pastes, word for word, invisible characters included. */
const TEXT = `word joiner: x${WORD_JOINER}x zero width nonjoiner: x${ZERO_WIDTH_NON_JOINER}xc`;
/** The invisible characters in TEXT, in order, as Show Invisibles shows them. */
const EXPECTED_INVISIBLES = [
    { name: "Word Joiner", symbol: "\uE078" },
    { name: "Zero Width Non-Joiner", symbol: "\uE079" },
];
/** TEXT as the box shows it while the keys are held. */
const SHOWN_TEXT = "word joiner: x\uE078x zero width nonjoiner: x\uE079xc";

test("holding Ctrl+Shift+Space shows the invisible characters in a text box [Test Case ID 382]", async ({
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

    let box: Locator;
    await step(
        "Paste text with a word joiner and a zero width non-joiner",
        async () => {
            box = await pasteTextInGroup(page, GROUP, L1, TEXT);
            expect(
                await getShownInvisibles(box),
                "before the keys are held, the box should show no symbols",
            ).toEqual([]);
        },
    );

    await step("Hold down Ctrl+Shift+Space", async () => {
        await holdShowInvisibles(page, box);
        // The bubbles close two seconds after they open, so read them before anything else.
        await expect
            .poll(() => getShownInvisibleNames(page), {
                message:
                    "a bubble should name each kind of invisible character",
                timeout: slowed(1500),
            })
            .toEqual(
                expect.arrayContaining(EXPECTED_INVISIBLES.map((i) => i.name)),
            );
        const shown = await getShownInvisibles(box);
        expect(
            shown.map(({ name, symbol }) => ({ name, symbol })),
            "each invisible character should show as its own symbol",
        ).toEqual(EXPECTED_INVISIBLES);
        for (const invisible of shown) {
            expect(
                invisible.fontFamily,
                `the symbol for the ${invisible.name} should be drawn in the SymChar font`,
            ).toContain("SymChar");
        }
        expect(
            await isShowInvisiblesFontLoaded(page),
            "the SymChar font should be loaded, or the symbols are drawn without their glyphs",
        ).toBe(true);
        await expect(
            box,
            "the box should show the symbols where the invisible characters were",
        ).toHaveText(SHOWN_TEXT, { useInnerText: true });
    });

    await step("Let go of the keys", async () => {
        await releaseShowInvisibles(page, box);
        await expect(
            box,
            "the box should hold the invisible characters again, as they were pasted",
        ).toHaveText(TEXT, { useInnerText: true });
    });
});
