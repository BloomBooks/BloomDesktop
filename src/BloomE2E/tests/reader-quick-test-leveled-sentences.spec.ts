// The second leveled reader of the manual test "Decodable Reader and Leveled Reader Quick Test"
// (Test Case ID 414), "LR2: Level 4-6 Words in Sentences" from the French Decodable Leveled pack.
// Each of its three pages was written for one of levels 4 to 6 (5, 10 and 15 words a sentence at
// most), and its pictures show which sentence the Leveled Reader marks as too long there and the
// figures that it shows. The figures below are the ones those pictures show.
//
// The pack's book is copied into the test's collection with the pack's reader settings, in place
// of installing the BloomPack and making a derivative (see helpers/readerToolsPacks.ts).

import { test } from "../fixtures/bloomTest";
import { goToPage } from "../helpers/bookMaking";
import {
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    expectLeveledReaderStats,
    expectReaderHighlight,
    type ILeveledReaderStats,
    openReaderToolsPackBook,
} from "../helpers/readerToolsPacks";

test.use({
    collectionSpec: { name: "french-leveled-sentences", languages: ["fr"] },
});

const kBookStats: ILeveledReaderStats = {
    wordsInBook: "73",
    wordsPerPageInBook: "31",
    uniqueWordsInBook: "44",
    longestSentenceInBook: "16",
    averageWordsPerSentence: "9.1",
    averageWordsPerPage: "24.3",
    longestWordInBook: "11",
    averageLettersPerWord: "3.9",
    sentencesInBook: "8",
    averageSentencesPerPage: "2.7",
};

/** The book's pages, with what the pictures on each show at the level it was written for. */
const kPages = [
    {
        number: 1,
        id: "40a4800b-2133-4594-b08b-d129c90e5611",
        level: 4,
        tooLong: [] as string[],
        stats: {
            wordsThisPage: "15",
            longestSentenceThisPage: "5",
            longestWordThisPage: "9",
            sentencesThisPage: "3",
        },
    },
    {
        number: 2,
        id: "9db95ecd-db59-4dd6-95d0-504e4edaa789",
        level: 5,
        tooLong: ["But this one has a bunch of small words, too many."],
        stats: {
            wordsThisPage: "27",
            longestSentenceThisPage: "11",
            longestWordThisPage: "11",
            sentencesThisPage: "3",
        },
    },
    {
        number: 3,
        id: "0ac4e8ad-102b-4d28-966a-ea93324c3ec2",
        level: 6,
        tooLong: [
            "It takes sixteen words to make this one get highlighted and this one has that many.",
        ],
        stats: {
            wordsThisPage: "31",
            longestSentenceThisPage: "16",
            longestWordThisPage: "11",
            sentencesThisPage: "2",
        },
    },
];

test("LR2's pages mark their long sentences and count as their pictures show [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "French Decodable Leveled",
        "LR2  Level 4-6Words in Sentences",
    );
    await waitForReaderToolToRestore(page, "leveledReader", book);
    // The book opens at level 4, the level of its first page, and setReaderPhase waits for a
    // choice that Bloom saves, which only a move of the stepper makes. So start from level 1.
    await setReaderPhase(page, "leveledReader", 1);

    for (const { number, id, level, tooLong, stats } of kPages) {
        await test.step(`page ${number} at level ${level} marks and counts as its pictures show`, async () => {
            await goToPage(page, id);
            await setReaderPhase(page, "leveledReader", level);
            await expectReaderHighlight(
                page,
                "bloom-reader-sentence-too-long",
                tooLong,
                `At level ${level}, the Leveled Reader should mark exactly ${
                    tooLong.length ? `"${tooLong[0]}"` : "no sentence"
                } on page ${number} as too long.`,
            );
            await expectLeveledReaderStats(
                page,
                { ...stats, ...kBookStats },
                `At level ${level} on page ${number}, the Leveled Reader's figures should be the ones that the page's picture shows.`,
            );
        });
    }
});
