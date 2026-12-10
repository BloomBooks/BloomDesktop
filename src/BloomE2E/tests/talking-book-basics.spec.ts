// The Talking Book tool's basics [Test Case ID 813]: which of its controls it offers on a page with
// empty text boxes, on a page of two text boxes recorded in different modes, and on a page with no
// text, and that "Listen to the whole page" plays the page's text boxes in order.
//
// The case's steps, and what this test does for each:
//
//  - Empty text boxes: on an "Image in Middle" page, whose two text boxes are empty, every control
//    of the tool but the microphone switcher is disabled.
//  - Two text boxes: box 1 is recorded By Sentence. With the cursor moved from box 1 to box 2 while
//    box 2 is still empty, Speak, Check and Clear are disabled, and moved back to box 1, they are
//    enabled again (BL-17425). Box 2 then gets a sentence and is
//    set to By Whole Text Box (the case sets the mode before typing, but with the cursor in an
//    empty box the radios change box 1's mode: BL-17221). Moving the cursor between the boxes, the
//    tool's buttons (those under Advanced included) and its highlight follow the box it is in.
//  - "Listen to the whole page" plays box 1's recording and then box 2's.
//  - A picture-only page: every control is disabled, Import Recording included; Speak is still
//    disabled after going to the other page and back; and once the picture has an image
//    description, the controls are offered for it.
//  - Back on the page of two text boxes, each box's recording still plays.
//
// Recording needs a microphone, which a test has not got (AUTOMATION-DEBT.md, "Recording audio
// needs a real microphone"). So box 1 is "recorded" the suite's way, addNarrationToSentences: the
// mp3 goes where Bloom's own recording of that sentence would go, under the id that the tool gave
// it. Box 2, recorded as a whole, gets its recording through the tool's Import Recording button,
// which is how Bloom puts a recording on a whole text box without a microphone. The steps that
// need the microphone stay with a person: recording with Speak and checking that the recording is
// not clipped and has no mouse clicks in it, re-recording, recording several paragraphs, and
// switching between microphones.

import { fileURLToPath } from "node:url";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { setBranding } from "../helpers/collectionSettings";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    addNarrationToSentences,
    clickTalkingBookButton,
    getNarrationSentences,
    getRecordingEvents,
    getRecordingMode,
    getTalkingBookControlStates,
    importNarration,
    playCurrentNarration,
    setRecordingMode,
    startNotingRecordingEvents,
    type TalkingBookControl,
    sampleNarrationFile,
} from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandToolByHeader,
    toolboxFrame,
} from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "talking-book-basics",
        languages: ["en"],
    },
});

const L1 = "en";
/** The page's own text boxes, not a picture's description. */
const TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;
const BOX_1 = 0;
const BOX_2 = 1;
const SENTENCE_1 = "The cat sat on the mat.";
const SENTENCE_2 = "The dog ran to the park.";
const DESCRIPTION = "A bird sits on a branch.";
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

test("the Talking Book tool offers the controls that fit each text box and page, and Listen plays the page in order [Test Case ID 813]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    // "By Whole Text Box" and Import Recording are Pro-tier features (FeatureRegistry's
    // WholeTextBoxAudio); see import-recording.spec.ts for why branding is how a test gets them.
    await setBranding(page, "Sample-Pro");

    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Image in Middle");
    await addPage(page, "Just an Image");
    await setContentLanguages(page, [L1]);
    // The Image Description tool is how a person puts a description on a picture.
    await enableToolForBook(page, bookFolder, "imageDescription");
    const [twoBoxPage, picturePage] = await getContentPages(page);
    await goToPage(page, twoBoxPage.id);
    expect(
        await editablePageFrame(page).locator(TEXT_GROUP).count(),
        'test setup: an "Image in Middle" page should have two text boxes',
    ).toBe(2);

    await step(
        "With the text boxes empty, every control but the microphone switcher is disabled",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await expectEveryControlDisabled(
                page,
                "on a page whose text boxes are empty",
            );
        },
    );

    let sentence1Id = "";
    await step(
        "Type a sentence in box 1, by sentence, and wait until it is highlighted",
        async () => {
            await typeInGroup(page, TEXT_GROUP, L1, SENTENCE_1, BOX_1);
            await expect
                .poll(() => highlightedText(page), {
                    timeout: slowed(30000),
                    message:
                        "The tool did not highlight box 1's sentence once it was typed.",
                })
                .toBe(SENTENCE_1);
            // By Sentence is the mode of a new collection, so there is nothing to choose; the
            // radios show no mode until the page has text.
            expect(
                await getRecordingMode(page),
                "Box 1 should be recorded By Sentence.",
            ).toBe("By Sentence");
            sentence1Id = await idOfSentence(page, SENTENCE_1);
        },
    );

    await step("Record box 1", async () => {
        // See the comment at the top of the file.
        await addNarrationToSentences(page, bookFolder, [sentence1Id]);
        // The tool learns of a recording that it did not make itself when it loads the page.
        await goToPage(page, picturePage.id);
        await goToPage(page, twoBoxPage.id);
    });

    await step(
        "Moving from recorded box 1 to empty box 2 and back, the buttons follow the box",
        async () => {
            // An empty box never becomes the tool's current box, so the tool keeps box 1's
            // highlight or drops it; this step does not judge the highlight in box 2. The moves
            // come within a few seconds of the page opening, as a person's often do: in that
            // time the tool puts a highlight that it lost back on the page's first sentence.
            await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
            await expectRecordedBox1(page);
            await clickInGroup(page, TEXT_GROUP, L1, BOX_2);
            await expectControls(
                page,
                { Speak: false, Check: false, Clear: false },
                "with the cursor in box 2, which has no text",
            );
            await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
            await expectRecordedBox1(
                page,
                "after the cursor visited the empty box 2",
            );
        },
    );

    await step(
        "Type a sentence in box 2 and set it to By Whole Text Box",
        async () => {
            await typeInGroup(page, TEXT_GROUP, L1, SENTENCE_2, BOX_2);
            await clickInGroup(page, TEXT_GROUP, L1, BOX_2);
            await expect
                .poll(() => highlightedText(page), {
                    timeout: slowed(30000),
                    message:
                        "The tool did not move its highlight to box 2 once box 2 had text and the cursor was in it.",
                })
                .toBe(SENTENCE_2);
            await setRecordingMode(page, "By Whole Text Box");
            await expect
                .poll(() => textBoxRecordingMode(page, BOX_2), {
                    timeout: slowed(30000),
                    message:
                        "Choosing By Whole Text Box with the cursor in box 2 did not set box 2's recording mode.",
                })
                .toBe("TextBox");
            expect(
                await textBoxRecordingMode(page, BOX_1),
                "Choosing By Whole Text Box with the cursor in box 2 changed box 1's recording mode.",
            ).toBe("Sentence");
        },
    );

    await step(
        "Moving between recorded box 1 and unrecorded box 2, the buttons and the highlight follow the box",
        async () => {
            for (let round = 0; round < 2; round++) {
                await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
                await expectRecordedBox1(page, `round ${round + 1}`);
                await clickInGroup(page, TEXT_GROUP, L1, BOX_2);
                await expectUnrecordedBox2(page, `round ${round + 1}`);
            }
        },
    );

    let box2Id = "";
    await step(
        "Record box 2, and Listen to the whole page plays box 1 and then box 2",
        async () => {
            // Recording box 2 as a whole: the tool's own Import Recording button puts the
            // recording on the box as Speak would, with the box's id naming it.
            await importNarration(
                page,
                bookFolder,
                TEXT_GROUP,
                L1,
                sampleNarrationFile,
                BOX_2,
            );
            box2Id = await wholeBoxRecordingId(page, BOX_2);
            await expectControls(
                page,
                { Check: true, Clear: true, "Adjust Timings": true },
                "with the cursor in box 2, which now has a whole-text-box recording",
            );
            // The tool asks whether the page has a recording when the cursor moves.
            await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
            await expectRecordedBox1(page);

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
                            "Listen to the whole page did not play box 1's recording and then box 2's.",
                    },
                )
                .toEqual([sentence1Id, box2Id]);
        },
    );

    await step(
        "On a picture-only page, every control is disabled, Import Recording included",
        async () => {
            await goToPage(page, picturePage.id);
            expect(
                await editablePageFrame(page)
                    .locator(`${TEXT_GROUP} .bloom-editable:visible`)
                    .count(),
                'test setup: a "Just an Image" page should have no text box',
            ).toBe(0);
            await expectEveryControlDisabled(page, "on a picture-only page");
        },
    );

    await step(
        "Going to the other page and back, Speak is still disabled on the picture-only page",
        async () => {
            await goToPage(page, twoBoxPage.id);
            await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
            await expectControls(
                page,
                { Speak: true },
                "back on the page of two text boxes",
            );
            await goToPage(page, picturePage.id);
            await expectEveryControlDisabled(
                page,
                "on the picture-only page, after going to the other page and back",
            );
        },
    );

    await step(
        "Give the picture an image description, and the controls are offered for it",
        async () => {
            await chooseImageFile(page, PICTURE);
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);
            await expandToolByHeader(page, "talkingBook");
            await clickInGroup(page, kImageDescriptionGroup, L1);
            await expectControls(
                page,
                {
                    Speak: true,
                    "Insert Segment Marker": true,
                    "By Sentence": true,
                    "By Whole Text Box": true,
                },
                "with the cursor in the picture's image description",
            );
            await expect
                .poll(() => highlightedText(page), {
                    timeout: slowed(30000),
                    message:
                        "The tool did not highlight the image description's text.",
                })
                .toBe(DESCRIPTION);
        },
    );

    await step(
        "Back on the page of two text boxes, each box's recording still plays",
        async () => {
            await goToPage(page, twoBoxPage.id);
            await clickInGroup(page, TEXT_GROUP, L1, BOX_1);
            expect(
                (await playCurrentNarration(page)).map((p) => p.file),
                "Check in box 1 should play box 1's recording.",
            ).toEqual([sentence1Id]);
            await clickInGroup(page, TEXT_GROUP, L1, BOX_2);
            expect(
                (await playCurrentNarration(page)).map((p) => p.file),
                "Check in box 2 should play box 2's recording.",
            ).toEqual([box2Id]);
        },
    );
});

const EVERY_CONTROL: TalkingBookControl[] = [
    "Speak",
    "Check",
    "Next",
    "Back",
    "Clear",
    "Listen",
    "Insert Segment Marker",
    "By Sentence",
    "By Whole Text Box",
    "Import Recording",
];

/**
 * Wait until every control of the Talking Book tool but the microphone switcher is disabled. The
 * tool can show them enabled for a moment after a page opens, before it has looked at the page.
 */
async function expectEveryControlDisabled(
    page: Page,
    where: string,
): Promise<void> {
    await expectControls(
        page,
        Object.fromEntries(EVERY_CONTROL.map((c) => [c, false])),
        where,
    );
}

/**
 * Wait until each control in `expected` is enabled or disabled as it says. Adjust Timings, which the
 * tool shows only in whole-text-box mode, counts as disabled when the tool does not show it.
 */
async function expectControls(
    page: Page,
    expected: Partial<Record<TalkingBookControl, boolean>>,
    where: string,
): Promise<void> {
    await expect
        .poll(
            async () => {
                const states = await getTalkingBookControlStates(page);
                return Object.fromEntries(
                    Object.keys(expected).map((c) => [
                        c,
                        states[c as TalkingBookControl] ?? false,
                    ]),
                );
            },
            {
                timeout: slowed(30000),
                message: `The Talking Book tool's controls were not as expected ${where}.`,
            },
        )
        .toEqual(expected);
}

/** With the cursor in box 1, recorded By Sentence: the tool's controls and highlight are box 1's. */
async function expectRecordedBox1(page: Page, when = ""): Promise<void> {
    const where = `with the cursor in box 1, which is recorded By Sentence ${when}`;
    await expectControls(
        page,
        {
            Speak: true,
            Check: true,
            Clear: true,
            "Adjust Timings": false,
            Listen: true,
            "By Sentence": true,
            "Import Recording": false,
        },
        where,
    );
    expect(
        await getRecordingMode(page),
        `The tool should show box 1's mode, By Sentence, ${where}.`,
    ).toBe("By Sentence");
    await expect
        .poll(() => highlightedText(page), {
            timeout: slowed(30000),
            message: `The tool did not highlight box 1's sentence ${where}.`,
        })
        .toBe(SENTENCE_1);
}

/** With the cursor in box 2, By Whole Text Box with text and no recording. */
async function expectUnrecordedBox2(page: Page, when = ""): Promise<void> {
    const where = `with the cursor in box 2, which is set to By Whole Text Box and has text but no recording ${when}`;
    await expectControls(
        page,
        {
            Speak: true,
            Check: false,
            Clear: false,
            "Adjust Timings": false,
            "By Sentence": true,
            "Import Recording": true,
        },
        where,
    );
    expect(
        await getRecordingMode(page),
        `The tool should show box 2's mode, By Whole Text Box, ${where}.`,
    ).toBe("By Whole Text Box");
    await expect
        .poll(() => highlightedText(page), {
            timeout: slowed(30000),
            message: `The tool did not highlight box 2's text ${where}.`,
        })
        .toBe(SENTENCE_2);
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

/** The id that the tool gave the recordable sentence or text box whose text is `text`. */
async function idOfSentence(page: Page, text: string): Promise<string> {
    let id = "";
    await expect
        .poll(
            async () => {
                const found = (await getNarrationSentences(page)).find(
                    (s) => s.text.trim() === text,
                );
                id = found?.id ?? "";
                return id;
            },
            {
                timeout: slowed(30000),
                message: `The tool never marked "${text}" for recording.`,
            },
        )
        .not.toBe("");
    return id;
}

/** The recording mode that Bloom stored on the `index`th text box of the page. */
async function textBoxRecordingMode(
    page: Page,
    index: number,
): Promise<string | null> {
    return editablePageFrame(page)
        .locator(TEXT_GROUP)
        .nth(index)
        .locator(`.bloom-editable[lang="${L1}"]`)
        .getAttribute("data-audiorecordingmode");
}

/**
 * The id of the whole-text-box recording that the `index`th text box of the page holds: Import
 * Recording marks the box itself as the recording, and its id names the recording's file.
 */
async function wholeBoxRecordingId(page: Page, index: number): Promise<string> {
    const box = editablePageFrame(page)
        .locator(TEXT_GROUP)
        .nth(index)
        .locator(`.bloom-editable[lang="${L1}"]`);
    await expect(
        box,
        "Import Recording did not mark the text box as one whole-text-box recording.",
    ).toHaveClass(/\baudio-sentence\b/, { timeout: slowed(15000) });
    return (await box.getAttribute("id")) ?? "";
}
