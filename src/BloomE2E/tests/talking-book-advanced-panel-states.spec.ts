// The Talking Book tool's Advanced section: whether each of its controls is enabled, and what its
// tooltip says, in each situation a person meets [Test Case ID 520]:
//
//  1. a text box with nothing recorded;
//  2. that box recorded By Sentence;
//  3. a box recorded By Whole Text Box;
//  4. that recording split into segments (Adjust Timings... and OK);
//  5. the cursor in an empty text box;
//  6. a page with no text at all.
//
// The rules the controls follow: Insert Segment Marker and both recording modes need the cursor in
// a box with something to record, and say so when they are disabled. A whole-text-box recording
// locks the box to that mode, and the disabled By Sentence radio says to Clear it first. Import
// Recording is offered only in whole-text-box mode. BL-12427 (Issues We'll Live With) asks whether
// Show Image Descriptions should be disabled on a page with no image, and Show Playback Order on a
// page with only one text box group, so this test does not check whether they are enabled there:
// Show Image Descriptions is checked on the page that has an image, and Show Playback Order only by
// its tooltip. Show Image Descriptions has no tooltip.
//
// Recording needs a microphone, so the recordings come the ways the suite allows
// (helpers/talkingBook.ts): By Sentence by putting the mp3 where a recording of each sentence would
// go, By Whole Text Box through the tool's real Import Recording button.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import type { Page } from "@playwright/test";
import { getUiString } from "../helpers/api";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { setBranding } from "../helpers/collectionSettings";
import {
    acceptProposedTimings,
    addNarration,
    expectAdvancedControlTooltip,
    getAdvancedControlsEnabled,
    getRecordingMode,
    importNarration,
    isCheckEnabled,
    openToolboxWithTalkingBook,
    type TalkingBookAdvancedControl,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "talking-book-advanced-panel-states",
        languages: ["en", "fr"],
    },
});

const group = ".bloom-translationGroup";
const sentences = ["The cat sat down.", "The dog ran away."];

/** What a control should show: enabled or not, and its tooltip. Either is not checked when undefined. */
type ControlExpectation = { enabled?: boolean; tip?: string };

/** The tooltips, in the UI language, by the l10n ids that talkingBookAdvancedSection.tsx uses. */
async function readTips(page: Page) {
    const tip = (id: string, english: string) =>
        getUiString(page, `EditTab.Toolbox.TalkingBookTool.${id}`, english);
    return {
        insertSegmentMarker:
            (await tip(
                "InsertSegmentMarkerTip",
                'Click this to insert a "|" character into the text at the current cursor position. This character tells Bloom to introduce a new segment for the purpose of highlighting the text during audio playback. You can also just type the "|" character using your keyboard.',
            )) +
            " " +
            (await tip(
                "InsertSegmentMarkerTipAddition",
                "Bloom will hide these when you publish.",
            )),
        needCursorInRecordableBox: await tip(
            "NeedCursorInRecordableThingDisabledTip",
            "First, put the cursor in a box which has something to record.",
        ),
        bySentence: await tip(
            "RecordingModeSentenceTip",
            "Record one sentence at a time. You can break up sentences using the `|` character.",
        ),
        clearFirst: await tip(
            "RecordingModeDisabledBecauseHasAudioTip",
            'If you want to change this mode, first use the "Clear" button to remove your recording.',
        ),
        byWholeTextBox: await tip(
            "RecordingModeTextBoxTip",
            "Record the whole text box in one take, or load in a recording.",
        ),
        importRecording: await tip(
            "ImportRecordingTip",
            "Import an mp3 recording of the whole text box.",
        ),
        importNeedsTextBoxMode: await tip(
            "ImportRecordingDisabledTip",
            "This is disabled because this box is not in `Record by Text Box` mode.",
        ),
        showPlaybackOrder: await tip(
            "ShowPlaybackOrderTip",
            "Control the order in which various boxes on the page are played back.",
        ),
    };
}

/**
 * Check every control of the Advanced section against `expected`: first wait for their enabled
 * states to match (the tool updates them a moment after the cursor or the page changes), then rest
 * the pointer on each control that has a tooltip and read it.
 */
async function expectAdvancedSection(
    page: Page,
    situation: string,
    expected: Record<TalkingBookAdvancedControl, ControlExpectation>,
): Promise<void> {
    const expectedEnabled = Object.fromEntries(
        Object.entries(expected)
            .filter(([, e]) => e.enabled !== undefined)
            .map(([control, e]) => [control, e.enabled]),
    );
    await expect
        .poll(() => getAdvancedControlsEnabled(page), {
            timeout: slowed(30000),
            message: `${situation}: the Advanced section's controls are not enabled and disabled as expected.`,
        })
        .toMatchObject(expectedEnabled);
    for (const [control, e] of Object.entries(expected)) {
        if (e.tip === undefined) continue;
        await expectAdvancedControlTooltip(
            page,
            control as TalkingBookAdvancedControl,
            e.tip,
            `${situation}: the "${control}" control's tooltip is wrong.`,
        );
    }
}

test("the Advanced section's buttons and tooltips fit each situation [Test Case ID 520]", async ({
    page,
}) => {
    test.setTimeout(slowed(400000));

    // "By Whole Text Box" and Import Recording are Pro-tier features (FeatureRegistry's
    // WholeTextBoxAudio); without them, those two would be disabled for a reason this case is not
    // about.
    await setBranding(page, "Sample-Pro");

    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", 2);
    await addPage(page, "Just an Image", 1);
    // Two languages, so each text page has a second box to leave empty.
    await setContentLanguages(page, ["en", "fr"]);
    const [sentencePage, wholeBoxPage, noTextPage] =
        await getContentPages(page);
    const tips = await readTips(page);

    // The same in every situation; BL-12427 leaves open whether they should be enabled (see the top
    // of this file).
    const switches = {
        "Show Playback Order": { tip: tips.showPlaybackOrder },
        "Show Image Descriptions": {},
    };
    // The Advanced section with the cursor in a box that has text, and in sentence mode.
    const textInSentenceMode: Record<
        TalkingBookAdvancedControl,
        ControlExpectation
    > = {
        "Insert Segment Marker": {
            enabled: true,
            tip: tips.insertSegmentMarker,
        },
        "By Sentence": { enabled: true, tip: tips.bySentence },
        "By Whole Text Box": { enabled: true, tip: tips.byWholeTextBox },
        "Import Recording": {
            enabled: false,
            tip: tips.importNeedsTextBoxMode,
        },
        ...switches,
    };
    // Nothing to record where the cursor is, or on the whole page.
    const nothingToRecord: Record<
        TalkingBookAdvancedControl,
        ControlExpectation
    > = {
        "Insert Segment Marker": {
            enabled: false,
            tip: tips.needCursorInRecordableBox,
        },
        "By Sentence": { enabled: false, tip: tips.needCursorInRecordableBox },
        "By Whole Text Box": {
            enabled: false,
            tip: tips.needCursorInRecordableBox,
        },
        "Import Recording": {
            enabled: false,
            tip: tips.needCursorInRecordableBox,
        },
        ...switches,
    };

    await goToPage(page, sentencePage.id);
    await typeInGroup(page, group, "en", sentences.join(" "));
    await openToolboxWithTalkingBook(page);
    await waitForSentencesMarked(page, group, "en", sentences);
    await clickInGroup(page, group, "en");

    await test.step("with nothing recorded, every control fits a box ready to record by sentence", async () => {
        expect(
            await isCheckEnabled(page),
            "The box already has a recording.",
        ).toBe(false);
        expect(await getRecordingMode(page)).toBe("By Sentence");
        await expectAdvancedSection(
            page,
            "Nothing recorded",
            textInSentenceMode,
        );
    });

    await test.step("after recording by sentence, nothing changes: sentence recordings lock no mode", async () => {
        // The tool learns of a recording when it loads the page, so leave the Edit tab and come
        // back to the page.
        await addNarration(page, bookFolder, "en");
        await switchTab(page, "collection");
        await switchTab(page, "edit");
        await goToPage(page, sentencePage.id);
        await openToolboxWithTalkingBook(page);
        await clickInGroup(page, group, "en");
        await expect
            .poll(() => isCheckEnabled(page), {
                timeout: slowed(30000),
                message:
                    "The tool never enabled Check for the recorded sentence, so it does not know about the recording.",
            })
            .toBe(true);
        expect(await getRecordingMode(page)).toBe("By Sentence");
        await expectAdvancedSection(
            page,
            "Recorded By Sentence",
            textInSentenceMode,
        );
    });

    const wholeBoxRecorded: Record<
        TalkingBookAdvancedControl,
        ControlExpectation
    > = {
        ...textInSentenceMode,
        "By Sentence": { enabled: false, tip: tips.clearFirst },
        "Import Recording": { enabled: true, tip: tips.importRecording },
    };

    await test.step("after recording By Whole Text Box, By Sentence is locked and Import Recording offered", async () => {
        await goToPage(page, wholeBoxPage.id);
        await typeInGroup(page, group, "en", sentences.join(" "));
        await waitForSentencesMarked(page, group, "en", sentences);
        // importNarration chooses By Whole Text Box first, as a person would.
        await importNarration(page, bookFolder, group, "en");
        await expect
            .poll(() => isCheckEnabled(page), {
                timeout: slowed(30000),
                message:
                    "The tool never enabled Check after the import, so it does not know the box has a recording.",
            })
            .toBe(true);
        expect(await getRecordingMode(page)).toBe("By Whole Text Box");
        await expectAdvancedSection(
            page,
            "Recorded By Whole Text Box",
            wholeBoxRecorded,
        );
    });

    await test.step("after splitting that recording, the box is still locked to whole-text-box mode", async () => {
        await acceptProposedTimings(page);
        expect(await getRecordingMode(page)).toBe("By Whole Text Box");
        await expectAdvancedSection(
            page,
            "Whole-text-box recording split",
            wholeBoxRecorded,
        );
    });

    await test.step("with the cursor in an empty text box, the controls that need something to record are disabled", async () => {
        await clickInGroup(page, group, "fr");
        await expectAdvancedSection(
            page,
            "Cursor in an empty text box",
            nothingToRecord,
        );
    });

    await test.step("on a page with no text, the controls that need something to record are disabled", async () => {
        // Bloom keeps the mode of the page before (whole-text-box), which is what a person
        // coming from that page sees.
        await goToPage(page, noTextPage.id);
        await expectAdvancedSection(page, "Page with no text", {
            ...nothingToRecord,
            // This page has an image to describe.
            "Show Image Descriptions": { enabled: true },
        });
    });
});
