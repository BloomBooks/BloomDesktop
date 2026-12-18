// Typing by composition, as a Keyman keyboard or another input method does, in a Decodable Reader
// book, where the tool marks the words that are not decodable while the person types. Automates
// the last step of the manual case "Keyman Tests" (Test Case ID 292): "Test Keyman typing while in
// Decodable Reader (where Bloom is busy messing with the html while you type)".
//
// An input method sends no key events for the letters, so the tool has to check the text when a
// composition ends (the compositionend handler in pageEditingMarkup.ts, BL-5440). The test composes
// each word through the browser's input method commands, with no key pressed, the way an input
// method gives text to the page, and checks that the box holds exactly the words committed, that
// the caret stays at their end, and that the tool marks them.
//
// On master this test fails about half the time (BL-17554): the tool's markup pass rewrites the
// paragraph while a composition is open, and Chromium then drops the composition, so the box ends
// up with the word's first letters twice ("cacat"). The pass that hits it here is the one the tool
// runs when it has loaded the sample texts, a moment after the page opens.
//
// Typing through Keyman itself is left for a person, since the browser's debugging port cannot type
// through Windows' input methods.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getCaretOffset,
    getContentPages,
    goToPage,
} from "../helpers/bookMaking";
import { commitInputMethodText, composeWithInputMethod } from "../helpers/keys";
import { makeDecodableBookWithKnownStages } from "../helpers/readerSetup";
import {
    expandReaderTool,
    getWordsMarkedNotDecodable,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "keyman-composition-decodable",
        languages: ["en"],
    },
});

const GROUP = ".bloom-translationGroup";
const LANG = "en";

/**
 * One word as an input method gives it: what the composition shows after each key the person
 * presses, then the word that it commits. A keyboard such as Keyman's turns "'" followed by "a"
 * into "á", so a composition can change letters it already showed.
 */
interface IComposedWord {
    shown: string[];
    word: string;
}

/**
 * The words typed, none of them with a key press. "cat" has letters that no stage teaches and
 * "áre" a letter that is not in the alphabet, so the tool marks both as not decodable at any
 * stage; "rare" uses only a, r and e, which the first stage teaches.
 */
const COMPOSED: IComposedWord[] = [
    { shown: ["c", "ca", "cat"], word: "cat" },
    { shown: ["r", "ra", "rar", "rare"], word: "rare" },
    { shown: ["'", "á", "ár", "áre"], word: "áre" },
];

/** Which of the words up to `count` the tool should mark as not decodable, sorted. */
function notDecodableAmongFirst(count: number): string[] {
    return COMPOSED.slice(0, count)
        .map((composed) => composed.word)
        .filter((word) => word !== "rare")
        .sort();
}

/** Give one word to the box as an input method does, and check what the box shows meanwhile. */
async function composeWord(
    page: Page,
    box: Locator,
    typedBefore: string,
    composed: IComposedWord,
): Promise<void> {
    for (const shown of composed.shown) {
        await composeWithInputMethod(page, shown);
        await expect(
            box,
            `While composing, the box should show "${shown}" after what was typed before.`,
        ).toHaveText(typedBefore + shown);
    }
    await commitInputMethodText(page, composed.word);
}

test("typing by composition, as Keyman does, in a Decodable Reader book keeps the text as typed and marks it [Test Case ID 292]", async ({
    page,
}) => {
    const book = await makeDecodableBookWithKnownStages(page);
    await addPage(page, "Just Text");
    await goToPage(page, (await getContentPages(page))[0].id);
    await expandReaderTool(page, "decodableReader");
    await waitForReaderToolToRestore(page, "decodableReader", book);

    const scriptErrors = watchForScriptErrors(page);
    try {
        const box = await clickInGroup(page, GROUP, LANG);
        let typed = "";
        for (const [index, composed] of COMPOSED.entries()) {
            await test.step(`compose "${composed.word}"`, async () => {
                if (typed) {
                    // The space between words, given by the input method as well.
                    await commitInputMethodText(page, " ");
                    typed += " ";
                }
                await composeWord(page, box, typed, composed);
                typed += composed.word;
                await expect(
                    box,
                    `Committing "${composed.word}" should leave exactly what was typed.`,
                ).toHaveText(typed);
                // The tool checks the text when the composition ends, though no key was pressed.
                await expect
                    .poll(() => getWordsMarkedNotDecodable(page), {
                        timeout: slowed(15000),
                        message:
                            `After "${composed.word}" was committed, the tool should mark ` +
                            `${notDecodableAmongFirst(index + 1).join(" and ")} as not decodable.`,
                    })
                    .toEqual(notDecodableAmongFirst(index + 1));
                expect(
                    await getCaretOffset(box),
                    `After the tool marked the text, the caret should still be at the end of "${typed}".`,
                ).toBe(typed.length);
            });
        }
        expect(
            scriptErrors.errors(),
            "Typing by composition in a Decodable Reader book should raise no script errors.",
        ).toEqual([]);
    } finally {
        scriptErrors.stop();
    }
});
