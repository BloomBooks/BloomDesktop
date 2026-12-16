// A script that is hard to read at the tools' usual size, such as Arabic, can be given a larger
// "Font size when displayed in tools" in Collection Settings > Languages > More. The Decodable
// Reader tool and its Set Up Stages dialog then show the language's letters and words at that
// size, and still have room for them without scroll bars.
// Automates the manual test "Arabic Script Font Sizing" (Test Case ID 433).
//
// Whether everything fits depends on the size of the window and of the letters, so this test sets
// both: a full HD window, and 18pt, where the tools' own size is 10pt. At larger sizes, or in a
// smaller window, the whole Arabic alphabet cannot fit and the lists are meant to scroll;
// decodable-reader-setup-tool-font-size.spec.ts checks the dialog's scrolling at 26pt.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    chooseCollectionSettingsListChoiceByValue,
    closeCollectionSettingsLanguageMore,
    openCollectionSettings,
    openCollectionSettingsLanguageMore,
    saveCollectionSettings,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import {
    cancelReaderSetup,
    changeSavedReaderSettings,
    enableDecodableReaderTool,
    openDecodableStagesSetup,
    readStagesTabView,
    selectStage,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    getDecodableStageLists,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { resizeWindow } from "../helpers/windowSize";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kToolFontSize = 18;
/** The size of the language's letters in the tool while the setting is Auto. */
const kAutoToolFontSize = 10;

/** The 28 letters of the Arabic alphabet, as six stages teach them. */
const kStages = [
    "ا ب م",
    "د ر س ن",
    "ل ي و ت",
    "ك ه ف ق ع",
    "ح ج خ ش ص ط",
    "ث ذ ز ض ظ غ",
];
/** Each word can be read from one of the first five stages on. */
const kSampleWords = "باب سمر درس بنت ولد بيت كلب قلم شمس";
/** How many of kSampleWords can be read at each stage. */
const kWordsAtStage = [1, 3, 6, 8, 9, 9];

test.use({
    collectionSpec: {
        name: "arabic-tool-font-size",
        languages: ["ar", "en"],
        rightToLeftLanguages: ["ar"],
    },
});

test("a larger tool font size shows every stage's Arabic letters larger, without scroll bars [Test Case ID 433]", async ({
    page,
}) => {
    await resizeWindow(page, { width: 1920, height: 1080 });
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await enableDecodableReaderTool(page);
    await changeSavedReaderSettings(page, (settings) => {
        settings.letters = kStages.join(" ");
        settings.moreWords = kSampleWords;
        settings.useAllowedWords = 0; // letters, not allowed-word lists
        settings.stages = kStages.map((letters, index) => ({
            name: String(index + 1),
            letters,
            sightWords: "",
        }));
    });
    // Opening the setup dialog makes the toolbox read the stages just saved.
    await openDecodableStagesSetup(page);
    await cancelReaderSetup(page);
    await expect
        .poll(
            async () => (await getDecodableStageLists(page)).letters.fontSizes,
            { message: "The tool should start at its own size." },
        )
        .toEqual([kAutoToolFontSize]);

    await switchTab(page, "collection");
    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Languages");
    await openCollectionSettingsLanguageMore(page, "Written Language 1");
    await chooseCollectionSettingsListChoiceByValue(
        page,
        "Font size when displayed in tools",
        String(kToolFontSize),
    );
    await closeCollectionSettingsLanguageMore(page);
    await saveCollectionSettings(page);

    await selectBook(page, bookFolder);
    await switchTab(page, "edit");
    await expandReaderTool(page, "decodableReader");
    await waitForReaderToolToRestore(page, "decodableReader", bookFolder);
    for (let stage = 1; stage <= kStages.length; stage++) {
        await setReaderPhase(page, "decodableReader", stage);
        const lettersSoFar = kStages.slice(0, stage).join(" ").split(" ");
        // Polled: the panel lays its lists out again a moment after the stage changes.
        await expect
            .poll(
                async () => {
                    const { letters, words } =
                        await getDecodableStageLists(page);
                    return {
                        letters: [...letters.items].sort(),
                        letterSizes: letters.fontSizes,
                        lettersNeedScrollBar: letters.needsScrollBar,
                        wordCount: words.items.length,
                        wordSizes: words.fontSizes,
                        wordsNeedScrollBar: words.needsScrollBar,
                    };
                },
                {
                    timeout: slowed(15000),
                    message: `The tool should show all of stage ${stage} at ${kToolFontSize}pt without scroll bars.`,
                },
            )
            .toEqual({
                letters: lettersSoFar.sort(),
                letterSizes: [kToolFontSize],
                lettersNeedScrollBar: false,
                wordCount: kWordsAtStage[stage - 1],
                wordSizes: [kToolFontSize],
                wordsNeedScrollBar: false,
            });
    }

    await openDecodableStagesSetup(page);
    for (let index = 0; index < kStages.length; index++) {
        await selectStage(page, index);
        await expect
            .poll(() => readStagesTabView(page), {
                message: `The setup dialog should show every letter and stage whole, at ${kToolFontSize}pt, with stage ${index + 1} selected.`,
            })
            .toEqual({
                letterFontSizes: [kToolFontSize],
                hiddenLetters: [],
                hiddenStages: [],
            });
    }
    await cancelReaderSetup(page);
});
