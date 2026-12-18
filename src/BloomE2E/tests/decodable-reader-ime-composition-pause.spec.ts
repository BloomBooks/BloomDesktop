// Typing through a Windows input method that composes (Japanese, Chinese, Korean IMEs) with the
// Decodable Reader tool open (BL-17554). The IME sends a "Process" key (VK_PROCESSKEY) ahead of each
// change it makes to the composition, and the tool's markup pass runs half a second after any keyup
// (handlePageEditing in pageEditingMarkup.ts). That pass rewrites the paragraph while the
// composition is still open, so Chromium drops the composition: what it showed stays as ordinary
// text, and the next update starts a new word beside it. "cat" composed at a person's pace comes
// out as "ccacatcat".

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    acceptReaderSetup,
    changeSavedReaderSettings,
    openDecodableStagesSetup,
    openReaderSetupTab,
    selectStageLetter,
    setAlphabetLetters,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    commitInputMethodText,
    composeWithInputMethod,
    pressProcessKey,
} from "../helpers/keys";

test.use({
    collectionSpec: { name: "decodable-ime-composition", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const kLetters = ["a", "e", "r"];

test("a word composed through an IME at a person's pace comes out once with the Decodable Reader open", async ({
    page,
}) => {
    const book = await makeBookFromTemplate(page, "Decodable Reader");
    await addPage(page, "Basic Text & Image");

    await test.step("give the collection a stage with a few letters", async () => {
        await changeSavedReaderSettings(page, (settings) => {
            settings.letters = "";
            settings.moreWords = "";
            settings.useAllowedWords = 0;
            settings.stages = [{ name: "1", letters: "", sightWords: "" }];
        });
        await openDecodableStagesSetup(page);
        await openReaderSetupTab(page, "letters");
        await setAlphabetLetters(page, kLetters.join(" "));
        await openReaderSetupTab(page, "stages");
        for (const letter of kLetters) await selectStageLetter(page, letter);
        await acceptReaderSetup(page);
    });

    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await expandReaderTool(page, "decodableReader");
    await waitForReaderToolToRestore(page, "decodableReader", book);

    const box = await clickInGroup(page, GROUP, "en");

    await test.step("compose c, ca, cat with a person's pause before each key, then commit", async () => {
        for (const composing of ["c", "ca", "cat"]) {
            await pressProcessKey(page);
            await composeWithInputMethod(page, composing);
            // The fault needs a person's pause: longer than the half second after which the
            // tool's markup pass runs. No condition in the page marks the end of that pause.
            await page.waitForTimeout(1200);
        }
        await commitInputMethodText(page, "cat");
    });

    await expect(
        box,
        "The box should hold exactly the word that the input method committed.",
    ).toHaveText("cat");
});
