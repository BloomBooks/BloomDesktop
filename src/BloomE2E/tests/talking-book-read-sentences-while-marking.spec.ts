// The suite's helper getNarrationSentences reads the language of each sentence that the Talking
// Book tool marked, even while the tool marks the page again.
//
// The tool marks a page's sentences when it opens on the page, and it may mark them again a moment
// later, replacing the box's spans with new ones that have the same ids and text. A read that
// finds the spans before such a rewrite and looks at them after it sees spans that are no longer in
// the page, with no box around them and so no language. Here the box is rewritten the way the tool
// rewrites it, as often as the page can, while the helper reads the sentences again and again.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    getNarrationSentences,
    openToolboxWithTalkingBook,
    waitForSentencesMarked,
} from "../helpers/talkingBook";

test.use({
    collectionSpec: {
        name: "talking-book-read-sentences-while-marking",
        languages: ["en"],
    },
});

const kGroup = ".bloom-translationGroup";
const kSentences = ["The dog ran home.", "It saw a cat.", "Then it slept."];

test("the sentences keep their language while the Talking Book tool marks the box again", async ({
    page,
    step,
}) => {
    await step(
        "Make a page of three sentences and open the Talking Book tool",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await goToPage(page, await addPageAndGetId(page, "Just Text"));
            await typeInGroup(page, kGroup, "en", kSentences.join(" "));
            await openToolboxWithTalkingBook(page);
            await waitForSentencesMarked(page, kGroup, "en", kSentences);
        },
    );

    await step(
        "Read the sentences while the box is rewritten again and again",
        async () => {
            // Replace the box's content with a copy of itself, as the tool does when it marks the box
            // again (getActionToMakeAudioSentenceElementsLeaf sets the box's html), in every task
            // the page runs until the reads are done.
            await editablePageFrame(page).evaluate((group) => {
                const box = document.querySelector<HTMLElement>(
                    `${group} .bloom-editable[lang="en"]`,
                )!;
                let rewrites = 0;
                const timer = setInterval(() => {
                    box.innerHTML = box.innerHTML;
                    rewrites++;
                }, 0);
                // Stops the rewriting and says how many rewrites there were.
                (
                    window as unknown as { e2eStopRewriting: () => number }
                ).e2eStopRewriting = () => {
                    clearInterval(timer);
                    return rewrites;
                };
            }, kGroup);
            const reads: string[][] = [];
            let rewrites = 0;
            try {
                for (let i = 0; i < 50; i++)
                    reads.push(
                        (await getNarrationSentences(page)).map(
                            (s) => `${s.languageTag}: ${s.text.trim()}`,
                        ),
                    );
            } finally {
                rewrites = await editablePageFrame(page).evaluate(() =>
                    (
                        window as unknown as { e2eStopRewriting: () => number }
                    ).e2eStopRewriting(),
                );
            }
            expect(
                rewrites,
                "the box should have been rewritten many times while the helper read it",
            ).toBeGreaterThan(reads.length);
            const expected = kSentences.map((s) => `en: ${s}`);
            expect(
                reads.filter(
                    (read) => JSON.stringify(read) !== JSON.stringify(expected),
                ),
                "every read should find each sentence in its English box",
            ).toEqual([]);
        },
    );
});
