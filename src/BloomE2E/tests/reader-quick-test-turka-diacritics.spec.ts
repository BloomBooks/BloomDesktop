// The Turka decodable reader of the manual test "Decodable Reader and Leveled Reader Quick Test"
// (Test Case ID 414): "Stacked Diacritics and Vowel Length" from the Turka Decodable pack, whose
// stages add long vowels (2), nasal vowels (3), tones (4) and stacked tone marks on nasal vowels
// (5), all written with combining diacritics.
//
// - Pages 1 to 4 each say at their top: "At Stage n, the second row of words should all be
//   highlighted. At Stage n+1, they should not." ("row" there means column: each line of the page
//   is a pair of words, and the second word of each pair needs the stage after.)
// - Page 5's pictures show how many matching words the Set Up Stages dialog lists for stages 1 to
//   5: 211, 482, 805, 893 and 927.
// - On a new page, a word that matches stage n is not marked at stage n, and a word that first
//   matches at stage n+1 (one of its "New Decodable Words") is. The manual test copies such words
//   from the letter and word list report, which Bloom opens in an outside program; this test takes
//   them from the dialog's matching words at each stage, which is what the report lists.
//
// The pack's book is copied into the test's collection with the pack's reader settings and words,
// in place of installing the BloomPack and making a derivative (see helpers/readerToolsPacks.ts).

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    goToPage,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    cancelReaderSetup,
    getMatchingWords,
    openDecodableStagesSetup,
    openReaderSetupTab,
    selectStage,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    expectMarkedNotDecodable,
    openReaderToolsPackBook,
} from "../helpers/readerToolsPacks";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "turka-diacritics", languages: ["tuz"] },
});

/** Pages 1 to 4, with the stage that each one's first words are written for. */
const kPairPages = [
    { id: "7321a62b-506c-4b85-850d-cf1de7342c42", stage: 1 },
    { id: "4d15e740-a999-4eb1-bae6-d69c6e939904", stage: 2 },
    { id: "6bc5adf4-054a-406b-ad85-2978da58a80f", stage: 3 },
    { id: "821579a3-5d1d-4196-92e8-f5c3580166b6", stage: 4 },
];

/** The matching words that page 5's pictures show for stages 1 to 5. */
const kMatchingWordCounts = [211, 482, 805, 893, 927];

const kTextGroup = ".bloom-translationGroup:not(.bloom-imageDescription)";

test("Stacked Diacritics and Vowel Length marks each stage's new vowels and tones until their stage [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "Turka Decodable",
        "Stacked Diacritics and Vowel Length",
    );
    // This book opens with the toolbox closed.
    await expandReaderTool(page, "decodableReader");
    await waitForReaderToolToRestore(page, "decodableReader", book);

    for (const { id, stage } of kPairPages) {
        await test.step(`page ${stage}: the second word of each pair is marked at stage ${stage} and not at stage ${
            stage + 1
        }`, async () => {
            await goToPage(page, id);
            const pairs = await editablePageFrame(page)
                .locator(`${kTextGroup} .bloom-editable[lang="tuz"] p`)
                .evaluateAll((paragraphs) =>
                    paragraphs
                        .map((p) => (p.textContent ?? "").trim().split(/\s+/))
                        .filter((words) => words.length === 2),
                );
            expect(
                pairs.length,
                `Page ${stage} should hold pairs of words.`,
            ).toBeGreaterThan(1);
            await setReaderPhase(page, "decodableReader", stage);
            await expectMarkedNotDecodable(
                page,
                pairs.map((pair) => pair[1]),
                `At stage ${stage}, the Decodable Reader should mark the second word of each pair on page ${stage} (${pairs
                    .map((pair) => pair[1])
                    .join(", ")}), and no first word.`,
            );
            await setReaderPhase(page, "decodableReader", stage + 1);
            await expectMarkedNotDecodable(
                page,
                [],
                `At stage ${stage + 1}, the Decodable Reader should mark no word of page ${stage}.`,
            );
        });
    }

    const matching: string[][] = [];
    await test.step("Set Up Stages lists as many matching words for stages 1 to 5 as page 5's pictures show", async () => {
        await setReaderPhase(page, "decodableReader", 1);
        await openDecodableStagesSetup(page);
        await openReaderSetupTab(page, "stages");
        for (const [index, count] of kMatchingWordCounts.entries()) {
            await selectStage(page, index);
            await expect
                .poll(async () => (await getMatchingWords(page)).length, {
                    timeout: slowed(15000),
                    message: `Set Up Stages should list ${count} matching words for stage ${
                        index + 1
                    }.`,
                })
                .toBe(count);
            matching.push(await getMatchingWords(page));
        }
        await cancelReaderSetup(page);
    });

    await test.step("on a new page, a stage's words are not marked at it, and the next stage's new words are", async () => {
        await addPage(page, "Just Text");
        for (const stage of [1, 2, 3, 4]) {
            const known = matching[stage - 1][0];
            const next = matching[stage].find(
                (word) => !matching[stage - 1].includes(word),
            );
            expect(
                next,
                `Stage ${stage + 1} should have a matching word that stage ${stage} has not.`,
            ).toBeDefined();
            await setReaderPhase(page, "decodableReader", stage);
            await typeInGroup(page, kTextGroup, "tuz", `${known}\n${next}`);
            await expectMarkedNotDecodable(
                page,
                [next!],
                `At stage ${stage}, the Decodable Reader should mark "${next}", a new decodable word of stage ${
                    stage + 1
                }, and not "${known}", a matching word of stage ${stage}.`,
            );
        }
    });
});
