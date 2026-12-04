// Sight words in the French decodable reader of the manual test "Decodable Reader and Leveled
// Reader Quick Test" (Test Case ID 414): words added as stage 1's sight words stop being marked
// not decodable at stage 1, although their letters come later, while the other words beside them
// stay marked.
//
// Its own file, because saving the reader settings costs the next test in the same file its shell
// document ("Saving the reader settings costs the next test in the file its shell document" in
// AUTOMATION-DEBT.md).

import { test } from "../fixtures/bloomTest";
import { goToPage } from "../helpers/bookMaking";
import {
    acceptReaderSetup,
    openDecodableStagesSetup,
    openReaderSetupTab,
    selectStage,
    setStageSightWords,
} from "../helpers/readerSetup";
import {
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    expectMarkedNotDecodable,
    openReaderToolsPackBook,
} from "../helpers/readerToolsPacks";

test.use({
    collectionSpec: { name: "french-sight-words", languages: ["fr"] },
});

/** French DR's page 2, whose words all need letters of stage 2 (i, l or m). */
const kPage2 = "21fb2ca5-086e-44a4-b4c8-cb15407d9559";
const kPage2Words = ["ciel", "clef", "calme", "difficile", "mille", "malade"];
const kSightWords = ["ciel", "calme", "mille"];

test("words added as a stage's sight words are no longer marked not decodable at that stage [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "French Decodable Leveled",
        "French DR",
    );
    await waitForReaderToolToRestore(page, "decodableReader", book);
    await goToPage(page, kPage2);
    await setReaderPhase(page, "decodableReader", 1);

    await test.step("at stage 1, every word of page 2 is marked not decodable", async () => {
        await expectMarkedNotDecodable(
            page,
            kPage2Words,
            "At stage 1, the Decodable Reader should mark every word of page 2, since each needs a letter of stage 2.",
        );
    });

    await test.step("make three of them stage 1's sight words", async () => {
        await openDecodableStagesSetup(page);
        await openReaderSetupTab(page, "stages");
        await selectStage(page, 0);
        await setStageSightWords(page, kSightWords.join(" "));
        await acceptReaderSetup(page);
    });

    await test.step("at stage 1, only the other three are still marked", async () => {
        await expectMarkedNotDecodable(
            page,
            kPage2Words.filter((word) => !kSightWords.includes(word)),
            "Once ciel, calme and mille were stage 1's sight words, the Decodable Reader should have stopped marking them, and gone on marking clef, difficile and malade.",
        );
    });
});
