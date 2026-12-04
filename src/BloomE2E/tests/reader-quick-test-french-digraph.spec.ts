// A digraph in the French decodable reader of the manual test "Decodable Reader and Leveled
// Reader Quick Test" (Test Case ID 414). The pack's alphabet has the digraph "ch", which stage 11
// teaches, so at stage 1 (a b c d e f g h) the word "cha" reads as ch + a and is marked not
// decodable. Once "ch" is taken out of the alphabet, "cha" reads as c + h + a, all letters of
// stage 1, and is no longer marked.
//
// Its own file, because saving the reader settings costs the next test in the same file its shell
// document ("Saving the reader settings costs the next test in the file its shell document" in
// AUTOMATION-DEBT.md).

import { expect, test } from "../fixtures/bloomTest";
import { goToPage, typeInGroup } from "../helpers/bookMaking";
import {
    acceptReaderSetup,
    getAlphabetLetters,
    openDecodableStagesSetup,
    openReaderSetupTab,
    setAlphabetLetters,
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
    collectionSpec: { name: "french-digraph", languages: ["fr"] },
});

/** French DR's page 1, whose words "de" and "ce" are decodable at stage 1. */
const kPage1 = "cc00382e-8aad-4fd7-be6a-3eb1342034e8";

test('taking the digraph "ch" out of the alphabet makes "cha" decodable at stage 1 [Test Case ID 414]', async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "French Decodable Leveled",
        "French DR",
    );
    await waitForReaderToolToRestore(page, "decodableReader", book);
    await goToPage(page, kPage1);
    await setReaderPhase(page, "decodableReader", 1);

    await test.step('with "ch" in the alphabet, "cha" is marked not decodable at stage 1', async () => {
        await typeInGroup(page, ".bloom-translationGroup", "fr", "de\nce\ncha");
        await expectMarkedNotDecodable(
            page,
            ["cha"],
            'At stage 1, the Decodable Reader should mark "cha" (ch + a, and ch comes at stage 11), and nothing else on page 1.',
        );
    });

    await test.step('take "ch" out of the alphabet', async () => {
        await openDecodableStagesSetup(page);
        await openReaderSetupTab(page, "letters");
        const letters = (await getAlphabetLetters(page)).split(/\s+/);
        expect(
            letters,
            'The pack\'s alphabet should have the digraph "ch".',
        ).toContain("ch");
        await setAlphabetLetters(
            page,
            letters.filter((letter) => letter !== "ch").join(" "),
        );
        await acceptReaderSetup(page);
    });

    await test.step('without "ch" in the alphabet, "cha" is not marked at stage 1', async () => {
        await expectMarkedNotDecodable(
            page,
            [],
            'Once "ch" was out of the alphabet, the Decodable Reader should read "cha" as c + h + a, all letters of stage 1, and stop marking it.',
        );
    });
});
