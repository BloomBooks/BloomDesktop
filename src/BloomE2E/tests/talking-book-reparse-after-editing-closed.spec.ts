// The Talking Book tool keeps a page's recordings when the text was edited while the tool was
// closed [Test Case ID 485]: a word of a recorded sentence is bolded and new sentences are added
// before, between and after the recorded ones; when the tool opens again and re-parses the text,
// each recorded sentence keeps its recording, "Listen to the whole page" plays them, and Next and
// Back step through every sentence of the box in order.
//
// The case's steps, and what this test does for each:
//
//  - "Enter and record a couple of sentences": two sentences in a Just Text page's box, recorded
//    the suite's way (below).
//  - "Close the Talking Book Tool": the toolbox is shut, so that the edits are made without the
//    tool re-parsing the text after each key.
//  - "Bold some word that is in a recorded sentence": "dog" in the second sentence, with the
//    selection toolbar's B button.
//  - "Add some new sentences at the beginning, middle and end": one sentence typed at each place.
//  - "Open the Talking Book Tool" and "Listen to the whole page": the toolbox is opened on the
//    Talking Book tool, and its Listen button is clicked once the tool highlights the box's first
//    sentence, as a person sees it do before they click. Listen clicked at the very instant that
//    the tool opens can stop at the unrecorded first sentence and play nothing (BL-17440), which
//    no person is quick enough to hit, so the test waits for the tool to settle first.
//  - "Verify that the previously recorded stuff is still there": each recorded sentence keeps the
//    id that names its recording, no new sentence takes one of those ids, and Listen plays the two
//    recordings in order (BL-17184 made the bolded sentence lose its recording to a new sentence).
//  - "Verify that clicking Next and Back selects the segments correctly": from the first sentence,
//    Next highlights each following sentence in turn and Back each earlier one.
//
// The case's note about deleting a word of a recorded sentence (its recording no longer plays, but
// the sentence is still highlighted) is a remark that the team lives with, not a step, so the test
// does not do it.
//
// Recording needs a microphone, which a test has not got (AUTOMATION-DEBT.md, "Recording audio
// needs a real microphone"). So the sentences are "recorded" with addNarrationToSentences: the mp3
// goes where Bloom's own recording of each sentence would go, under the id that the tool gave it.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    selectTextIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import {
    addNarrationToSentences,
    clickTalkingBookButton,
    getNarrationSentences,
    getRecordingEvents,
    putCursorBefore,
    startNotingRecordingEvents,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import {
    expandToolByHeader,
    hideToolbox,
    toolboxFrame,
} from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "talking-book-reparse-after-editing-closed",
        languages: ["en"],
    },
});

const L1 = "en";
const TEXT_GROUP = ".bloom-translationGroup";
const RECORDED_1 = "The cat sat on the mat.";
const RECORDED_2 = "The dog ran to the park.";
const BOLDED_WORD = "dog";
const NEW_FIRST = "A new first sentence.";
const NEW_MIDDLE = "A new middle sentence.";
const NEW_LAST = "A new last sentence.";
/** The box's sentences once the new ones are in, in order. */
const ALL_SENTENCES = [NEW_FIRST, RECORDED_1, NEW_MIDDLE, RECORDED_2, NEW_LAST];

test("recordings survive bolding a word and adding sentences while the Talking Book tool was closed, and Next and Back step through every sentence [Test Case ID 485]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const book = await step(
        "Make a book with a Just Text page of two sentences, and record both with the Talking Book tool open",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text");
            await addPage(page, "Just Text");
            const [textPage, otherPage] = await getContentPages(page);
            await goToPage(page, textPage.id);
            await typeInGroup(
                page,
                TEXT_GROUP,
                L1,
                `${RECORDED_1} ${RECORDED_2}`,
            );
            await expandToolByHeader(page, "talkingBook");
            const ids = await waitForSentencesMarked(page, TEXT_GROUP, L1, [
                RECORDED_1,
                RECORDED_2,
            ]);
            await addNarrationToSentences(page, bookFolder, ids);
            // The tool learns of a recording that it did not make itself when it loads the page.
            await goToPage(page, otherPage.id);
            await goToPage(page, textPage.id);
            expect(
                await waitForSentencesMarked(page, TEXT_GROUP, L1, [
                    RECORDED_1,
                    RECORDED_2,
                ]),
                "test setup: going to another page and back should not change the recorded sentences' ids",
            ).toEqual(ids);
            // The tool's player tried to load the first sentence's recording before the file was
            // there, and keeps that failed load while the sentence stays current; Listen then
            // skips the sentence. A recording made with Speak loads the new file in its place. So
            // the cursor is moved to the second sentence and back, as after a person's recording,
            // which makes the player load each sentence's file as it is now.
            await expectHighlighted(
                page,
                RECORDED_1,
                "on coming back to the page",
            );
            await clickTalkingBookButton(page, "Next");
            await expectHighlighted(page, RECORDED_2, "after Next");
            await clickTalkingBookButton(page, "Back");
            await expectHighlighted(page, RECORDED_1, "after Back");
            return { recorded1Id: ids[0], recorded2Id: ids[1] };
        },
    );
    if (!book) throw new Error("The book was not made.");

    await step(
        "Close the Talking Book tool by shutting the toolbox",
        async () => {
            await hideToolbox(page);
        },
    );

    await step(
        `Bold "${BOLDED_WORD}" in the second recorded sentence`,
        async () => {
            const box = groupTextBox(page, TEXT_GROUP, L1);
            await selectTextIn(page, box, BOLDED_WORD);
            expect(
                await toggleSelectionFormatting(page, "bold"),
                `the B button should have turned bold on for "${BOLDED_WORD}"`,
            ).toBe(true);
            await expect(
                box.locator("strong, b"),
                `"${BOLDED_WORD}" should now be bold in the box`,
            ).toHaveText(BOLDED_WORD, { timeout: slowed(15000) });
        },
    );

    await step(
        "Add a new sentence at the beginning, one between the recorded sentences, and one at the end",
        async () => {
            const box = await putCursorBefore(page, TEXT_GROUP, L1, "The cat");
            await page.keyboard.type(`${NEW_FIRST} `);
            await putCursorBefore(page, TEXT_GROUP, L1, "The dog");
            await page.keyboard.type(`${NEW_MIDDLE} `);
            await box.press("Control+End");
            await page.keyboard.type(` ${NEW_LAST}`);
            await expect(
                box,
                "the box should read the new sentences around the recorded ones",
            ).toHaveText(ALL_SENTENCES.join(" "), {
                timeout: slowed(15000),
                useInnerText: true,
            });
        },
    );

    await step(
        "Open the Talking Book tool, and check that each recorded sentence keeps its recording",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            const ids = await waitForSentencesMarked(
                page,
                TEXT_GROUP,
                L1,
                ALL_SENTENCES,
            );
            const byText = Object.fromEntries(
                ALL_SENTENCES.map((text, i) => [text, ids[i]]),
            );
            expect(
                byText[RECORDED_1],
                "the first recorded sentence should still have the id that names its recording",
            ).toBe(book.recorded1Id);
            expect(
                byText[RECORDED_2],
                `the recorded sentence in which "${BOLDED_WORD}" was bolded should still have the id that names its recording`,
            ).toBe(book.recorded2Id);
            for (const text of [NEW_FIRST, NEW_MIDDLE, NEW_LAST])
                expect(
                    [book.recorded1Id, book.recorded2Id],
                    `the new sentence "${text}" should not have taken a recorded sentence's id`,
                ).not.toContain(byText[text]);
            expect(
                await editablePageFrame(page)
                    .locator(
                        `.audio-sentence[id="${book.recorded2Id}"] strong, .audio-sentence[id="${book.recorded2Id}"] b`,
                    )
                    .allTextContents(),
                `the recorded sentence should still show "${BOLDED_WORD}" in bold`,
            ).toEqual([BOLDED_WORD]);
        },
    );

    await step(
        "Listen to the whole page plays both recordings, in order",
        async () => {
            // The tool has settled on the page once it highlights the first sentence; a person
            // clicks Listen after seeing that (BL-17440 is what a click before it can hit).
            await expectHighlighted(
                page,
                NEW_FIRST,
                "once the Talking Book tool opened on the page",
            );
            const frame = toolboxFrame(page);
            await startNotingRecordingEvents(frame);
            await clickTalkingBookButton(page, "Listen");
            await expect
                .poll(
                    async () =>
                        (await getRecordingEvents(frame))
                            .filter((e) => e.event === "ended")
                            .map((e) => e.id),
                    {
                        timeout: slowed(60000),
                        message:
                            "Listen to the whole page did not play the first recorded sentence's recording and then the second's.",
                    },
                )
                .toEqual([book.recorded1Id, book.recorded2Id]);
        },
    );

    await step(
        "Next and Back select each sentence of the box in turn",
        async () => {
            await putCursorBefore(page, TEXT_GROUP, L1, NEW_FIRST);
            await expectHighlighted(
                page,
                NEW_FIRST,
                "with the cursor in the first sentence",
            );
            for (let i = 1; i < ALL_SENTENCES.length; i++) {
                await clickTalkingBookButton(page, "Next");
                await expectHighlighted(
                    page,
                    ALL_SENTENCES[i],
                    `after clicking Next ${i} time(s) from the first sentence`,
                );
            }
            for (let i = ALL_SENTENCES.length - 2; i >= 0; i--) {
                await clickTalkingBookButton(page, "Back");
                await expectHighlighted(
                    page,
                    ALL_SENTENCES[i],
                    `after clicking Back ${ALL_SENTENCES.length - 1 - i} time(s) from the last sentence`,
                );
            }
        },
    );

    // Every sentence the tool marked on the page is one of the box's, so nothing else got a
    // recording's id either.
    expect(
        (await getNarrationSentences(page)).map((s) => s.text.trim()),
        "the page should have exactly the box's five sentences marked for recording",
    ).toEqual(ALL_SENTENCES);
});

/** Wait until the Talking Book tool highlights `text` as the current sentence. */
async function expectHighlighted(
    page: Page,
    text: string,
    when: string,
): Promise<void> {
    await expect
        .poll(() => highlightedText(page), {
            timeout: slowed(30000),
            message: `The Talking Book tool did not highlight "${text}" ${when}.`,
        })
        .toBe(text);
}

/**
 * The text that the Talking Book tool highlights as current, or "" when it highlights nothing.
 * Unlike getCurrentAudioSegmentText, does not wait for a highlight.
 */
async function highlightedText(page: Page): Promise<string> {
    return editablePageFrame(page).evaluate(() => {
        const highlight = (
            CSS as unknown as {
                highlights?: Map<string, Iterable<AbstractRange>>;
            }
        ).highlights?.get("bloom-audio-current");
        if (!highlight) return "";
        return [...highlight]
            .map((range) => {
                const live = document.createRange();
                live.setStart(range.startContainer, range.startOffset);
                live.setEnd(range.endContainer, range.endOffset);
                return live.toString();
            })
            .join("")
            .trim();
    });
}
