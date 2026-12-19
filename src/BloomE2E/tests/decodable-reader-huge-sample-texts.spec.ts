// Leaving a page while the Decodable Reader tool is still reading a huge Sample Texts folder.
// Automates the manual test "Huge Decodable Sample Texts" (Test Case ID 678).
//
// The manual case installs a large French decodable-reader Bloom Pack, opens one of its books and
// clicks another page while the tool is still loading its sample words, and checks that no error
// box appears. Installing a Bloom Pack cannot run under --e2e ("installed collections folder
// private to an e2e Bloom"), so this test makes the collection's Sample Texts folder huge itself,
// which is what makes the pack's books slow to load.
//
// To be sure the page change lands while the words are still loading, however fast the machine,
// the test holds back Bloom's answer to the tool's request for one sample file until the new page
// is showing. The tool waits for every file before it builds its word lists, so it is still loading
// for as long as that one answer is held.

import { expect, test } from "../fixtures/bloomTest";
import { addPage, getContentPages, getPages } from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import { selectPage } from "../helpers/pageThumbnails";
import {
    getSavedReaderSettings,
    makeDecodableBookWithKnownStages,
    setSampleTexts,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    getDecodableStageWords,
    getReaderPhase,
    getReaderPhaseCount,
} from "../helpers/readerTools";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "reader-huge-sample-texts", languages: ["en"] },
});

/** How many sample text files, and how many words in each. About 2.5 MB of text in all. */
const kFileCount = 8;
const kWordsPerFile = 50000;

/** How long the tool may take to ask for, or to read, the huge sample texts, each time. */
const kLoadTimeout = slowed(90000);

/**
 * The test's own deadline. The steps below wait one after another: three waits of kLoadTimeout,
 * the Credits step's request wait and the poll that outlasts it by 15 s, and one wait of 30 s,
 * about seven minutes at most. The deadline is longer than that and the book-making before them,
 * so a step that gets stuck fails with its own message, not with a plain test timeout.
 */
const kTestTimeout = slowed(600000);

/**
 * One word for each sample text that only that file holds and that needs only stage 1's letters
 * (a, e, r): "rear", "reaar", "reaaar" and so on. They are made-up words, but the tool counts them
 * as decodable all the same. Stage 1 lists all of them only once the tool has read every file.
 */
const kFileMarkerWords = Array.from(
    { length: kFileCount },
    (_, f) => `re${"a".repeat(f + 1)}r`,
);

/**
 * A large, varied vocabulary: syllables of the letters that useKnownReaderStages teaches, and a few
 * that it never does, so that some words are decodable at each stage and some never are. A
 * fixed-seed generator (Park and Miller's, whose products stay well inside a double's exact
 * integers) makes it the same on every run.
 */
function makeHugeSampleTexts(): { [name: string]: string } {
    let seed = 678;
    const next = (n: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % n;
    };
    const consonants = ["r", "n", "t", "l", "s", "d", "m", "p", "ch", "g"];
    const vowels = ["a", "e", "i", "o"];
    const vocabulary: string[] = [];
    for (let i = 0; i < 30000; i++) {
        let word = "";
        const syllables = 2 + next(3);
        for (let s = 0; s < syllables; s++)
            word += consonants[next(consonants.length)] + vowels[next(4)];
        vocabulary.push(word);
    }
    const files: { [name: string]: string } = {};
    for (let f = 0; f < kFileCount; f++) {
        const words: string[] = [kFileMarkerWords[f]];
        for (let w = 0; w < kWordsPerFile; w++)
            words.push(vocabulary[next(vocabulary.length)]);
        // Sentences of ten words, so the text looks like text and not one endless line.
        const sentences: string[] = [];
        for (let i = 0; i < words.length; i += 10)
            sentences.push(words.slice(i, i + 10).join(" ") + ".");
        files[`story ${f + 1}.txt`] = sentences.join(" ");
    }
    return files;
}

test("clicking another page while the Decodable Reader is still loading huge sample texts shows no error [Test Case ID 678]", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(kTestTimeout);
    await makeDecodableBookWithKnownStages(page);
    // sanity check: the marker words above are chosen around the first stage's letters.
    // useKnownReaderStages sets them; if it changes, this is what to update.
    expect(
        (await getSavedReaderSettings(page)).stages[0].letters
            .split(" ")
            .sort(),
    ).toEqual(["a", "e", "r"]);
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    const creditsPage = (await getPages(page)).find((p) =>
        /credits/i.test(p.caption),
    );
    expect(
        creditsPage,
        "The book has no page captioned Credits to click while the words load.",
    ).toBeDefined();
    await selectPage(page, textPage.id);

    await test.step("fill the Sample Texts folder with huge texts, and let the tool read them once", async () => {
        setSampleTexts(bloomApp.collectionDir, makeHugeSampleTexts());
        await expandReaderTool(page, "decodableReader");
        // The tool notices the change to the folder and reads it all again. Wait for that, so that
        // the load the test interrupts below is the one that opening the book starts.
        await expect
            .poll(async () => getDecodableStageWords(page), {
                timeout: kLoadTimeout,
                message:
                    "The Decodable Reader never listed the stage 1 word of every one of the huge sample texts.",
            })
            .toEqual(expect.arrayContaining(kFileMarkerWords));
    });

    const scriptErrors = watchForScriptErrors(page);
    const held = await holdNextRequest(
        page,
        "**/bloom/api/readers/io/sampleFileContents*",
    );
    try {
        await test.step("open the book for editing again, which starts reading the sample texts", async () => {
            await switchTab(page, "collection");
            await switchTab(page, "edit");
            await Promise.race([
                held.requested,
                new Promise((_, reject) =>
                    setTimeout(
                        () =>
                            reject(
                                new Error(
                                    "Opening the book in the Edit tab never made the Decodable Reader ask for a sample text.",
                                ),
                            ),
                        kLoadTimeout,
                    ),
                ),
            ]);
        });

        await test.step("the tool shows its stage stepper while it is still loading", async () => {
            await expandReaderTool(page, "decodableReader");
            await expect
                .poll(
                    async () => getReaderPhaseCount(page, "decodableReader"),
                    {
                        timeout: slowed(30000),
                        message:
                            "The Decodable Reader should say 'Stage 1 of 4': the collection has four stages.",
                    },
                )
                .toBe(4);
            expect(await getReaderPhase(page, "decodableReader")).toBe(1);
        });

        await test.step("click the Credits page before the words have loaded", async () => {
            await selectPage(page, creditsPage!.id);
        });

        await test.step("the words finish loading while the Credits page is showing", async () => {
            // The last thing the tool does when it has built its word lists and marked up the
            // page is to send Bloom the language data it built. Nothing can have finished yet,
            // since one sample file is still held.
            let finished = false;
            let waitFailure: Error | undefined;
            page.waitForRequest(
                (request) =>
                    request.url().includes("/readers/io/synphonyLanguageData"),
                { timeout: kLoadTimeout },
            )
                .then(() => {
                    finished = true;
                })
                .catch((error: Error) => {
                    // The page closed or crashed, or the wait timed out.
                    waitFailure = error;
                });
            await held.release();
            // A script error on the way means the tool will never get to that step, and a page
            // that closed will never send it, so stop waiting at the first of either and report
            // it, rather than time out. This poll outlasts the request's own wait, so that when
            // the request never comes, the wait's failure is what gets reported.
            await expect
                .poll(
                    () =>
                        finished ||
                        waitFailure !== undefined ||
                        scriptErrors.errors().length > 0,
                    {
                        timeout: kLoadTimeout + slowed(15000),
                        message:
                            "On the Credits page, the Decodable Reader never finished loading the huge sample texts.",
                    },
                )
                .toBe(true);
            if (waitFailure)
                throw new Error(
                    `Waiting on the Credits page for the Decodable Reader to finish failed: ${waitFailure.message}`,
                );
            expect(
                scriptErrors.errors(),
                "Bloom reported script errors while the huge sample texts finished loading on the Credits page.",
            ).toEqual([]);
        });
    } finally {
        await held.stop();
    }

    await test.step("back on a text page, the tool lists the words of every sample text", async () => {
        await selectPage(page, textPage.id);
        await expandReaderTool(page, "decodableReader");
        await expect
            .poll(async () => getDecodableStageWords(page), {
                timeout: kLoadTimeout,
                message:
                    "After the page change, the Decodable Reader never listed the stage 1 word of every one of the huge sample texts.",
            })
            .toEqual(expect.arrayContaining(kFileMarkerWords));
    });

    // A "Bloom had a problem" dialog fails the test through the fixture; an uncaught script error
    // shows only a toast, so the test watches for those itself.
    scriptErrors.stop();
    expect(
        scriptErrors.errors(),
        "Bloom reported script errors while the huge sample texts were loading.",
    ).toEqual([]);
});
