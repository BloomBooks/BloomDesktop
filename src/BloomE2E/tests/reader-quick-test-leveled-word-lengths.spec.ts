// The first leveled reader of the manual test "Decodable Reader and Leveled Reader Quick Test"
// (Test Case ID 414), "LR1: Levels 1-3 Word Lengths" from the French Decodable Leveled pack. Each
// of its first three pages was written for the level of its page number (6, 8 and 10 letters a
// word at most), and its pictures show what the Leveled Reader marks and counts there. The
// figures below are the ones those pictures show. Pages 4 to 6 hold only a picture, so they count
// for nothing: duplicating page 3 changes the book's figures, and removing pages 4 to 6 does not.
//
// The pack's book is copied into the test's collection with the pack's reader settings, in place
// of installing the BloomPack and making a derivative (see helpers/readerToolsPacks.ts).

import { test } from "../fixtures/bloomTest";
import { goToPage } from "../helpers/bookMaking";
import {
    confirmRemovePageDialog,
    duplicatePageWithButton,
    openRemovePageDialog,
} from "../helpers/pageList";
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
    collectionSpec: { name: "french-leveled-word-lengths", languages: ["fr"] },
});

/** The book's pages with text, with what the picture on each shows at the level it was written for. */
const kTextPages = [
    {
        number: 1,
        id: "40a4800b-2133-4594-b08b-d129c90e5611",
        level: 1,
        tooLong: ["letters", "letters"],
        stats: {
            wordsThisPage: "17",
            longestSentenceThisPage: "17",
            longestWordThisPage: "7",
            sentencesThisPage: "1",
        },
    },
    {
        number: 2,
        id: "9db95ecd-db59-4dd6-95d0-504e4edaa789",
        level: 2,
        tooLong: ["victimize"],
        stats: {
            wordsThisPage: "39",
            longestSentenceThisPage: "22",
            longestWordThisPage: "9",
            sentencesThisPage: "2",
        },
    },
    {
        number: 3,
        id: "0ac4e8ad-102b-4d28-966a-ea93324c3ec2",
        level: 3,
        tooLong: ["wastebasket"],
        stats: {
            wordsThisPage: "24",
            longestSentenceThisPage: "24",
            longestWordThisPage: "11",
            sentencesThisPage: "1",
        },
    },
];

/** The pages that hold only a picture. */
const kPicturePages = [
    "a5aab5cf-dc97-4270-9910-d03fcb76749c",
    "54dfc730-5908-4d5f-8e35-4c5bf5fa960e",
    "99db5804-0986-437d-a75b-db38f6fb9fba",
];

/** The book's figures that page 3's picture shows ("A" in the manual test). */
const kBookStatsA: ILeveledReaderStats = {
    wordsInBook: "80",
    wordsPerPageInBook: "39",
    uniqueWordsInBook: "41",
    longestSentenceInBook: "24",
    averageWordsPerSentence: "20.0",
    averageWordsPerPage: "26.7",
    longestWordInBook: "11",
    averageLettersPerWord: "4.2",
    sentencesInBook: "4",
    averageSentencesPerPage: "1.3",
};

/**
 * The book's figures once page 3 is duplicated ("B" in the manual test): its 24 words and one
 * sentence count again, on a fourth page with text, and bring no new word. Counting "th" as one
 * letter, as this book's alphabet does, pages 1 to 3 have 65, 166 and 108 letters (339 in 80
 * words, the 4.2 of A), so the duplicate makes 447 letters in 104 words: 4.3.
 */
const kBookStatsB: ILeveledReaderStats = {
    wordsInBook: "104",
    wordsPerPageInBook: "39",
    uniqueWordsInBook: "41",
    longestSentenceInBook: "24",
    averageWordsPerSentence: "20.8",
    averageWordsPerPage: "26.0",
    longestWordInBook: "11",
    averageLettersPerWord: "4.3",
    sentencesInBook: "5",
    averageSentencesPerPage: "1.3",
};

test("LR1's pages mark and count their words as their pictures show, and picture-only pages count for nothing [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "French Decodable Leveled",
        "LR1  Levels 1-3Word Lengths",
    );
    await waitForReaderToolToRestore(page, "leveledReader", book);

    for (const { number, id, level, tooLong, stats } of kTextPages) {
        await test.step(`page ${number} at level ${level} marks and counts as its picture shows`, async () => {
            await goToPage(page, id);
            await setReaderPhase(page, "leveledReader", level);
            await expectReaderHighlight(
                page,
                "bloom-reader-word-too-long",
                tooLong,
                `At level ${level}, the Leveled Reader should mark ${tooLong.join(
                    ", ",
                )} on page ${number} as too long, and nothing else.`,
            );
            await expectLeveledReaderStats(
                page,
                { ...stats, ...kBookStatsA },
                `At level ${level} on page ${number}, the Leveled Reader's figures should be the ones that the page's picture shows.`,
            );
        });
    }

    await test.step("duplicating page 3 counts its words again", async () => {
        await duplicatePageWithButton(page);
        await expectLeveledReaderStats(
            page,
            kBookStatsB,
            "Once page 3 was duplicated, the book's figures should count its 24 words and one sentence twice, over four pages with text.",
        );
    });

    await test.step("removing the picture-only pages changes none of the book's figures", async () => {
        for (const id of kPicturePages) {
            await goToPage(page, id);
            await openRemovePageDialog(page);
            await confirmRemovePageDialog(page);
        }
        await expectLeveledReaderStats(
            page,
            kBookStatsB,
            "Removing pages 4 to 6, which hold only a picture, should not have changed the book's figures.",
        );
    });
});
