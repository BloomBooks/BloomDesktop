// The Adjust Timings dialog shows a segment for each sentence of a box recorded as a whole, spread
// over the whole of the box's recording, even when the length that the box notes for its recording
// (data-duration) is missing or wrong.
//
// The Talking Book tool notes a recording's length on its box only once its own player has loaded
// the recording, a moment after Import Recording. The dialog's first guess at the segments divides
// the noted length among them by the length of their text. A dialog that opens in that moment
// finds no length, or, after a recording replaced another, the earlier recording's length (BL-17556,
// seen in the nightly runs of epub-mixed-audio-playback.spec.ts and adjust-timings-file.spec.ts,
// where the dialog showed nothing but its buttons). A person is rarely that quick, so the test makes
// the moment last: after the import it takes the length off the box, or writes a longer one, and
// then opens the dialog.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickOkInAdjustTimings,
    getWholeBoxRecordedLength,
    importNarration,
    openAdjustTimingsDialog,
    openToolboxWithTalkingBook,
    readSegmentTimings,
} from "../helpers/talkingBook";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "adjust-timings-before-length-known",
        languages: ["en"],
        // Recording a whole text box and Import Recording both need a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kGroup = ".bloom-translationGroup";

/** The box's three sentences, typed as one paragraph; the dialog makes one segment of each. */
const kSentences = [
    "The king had a golden cup.",
    "One day it fell into the river.",
    "A fish swam away with it.",
];

/** How much longer than the real recording the earlier recording's length is. */
const kEarlierRecordingStretch = 3;

/**
 * How far past the recording's noted length the last segment may end: the tool notes the length
 * its player reports, and the dialog uses the length that WaveSurfer decodes.
 */
const kLengthTolerance = 0.2;

for (const lengthOnBox of ["missing", "an earlier recording's"] as const) {
    test(`Adjust Timings spreads a segment for each sentence over the recording when the box's noted length is ${lengthOnBox}`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        const page = bloomApp.page;

        await step(
            "Record a text box as a whole: By Whole Text Box, then Import Recording",
            async () => {
                const folder = await makeBookFromTemplate(page, "Basic Book");
                await addPage(page, "Just Text", 1);
                const [contentPage] = await getContentPages(page);
                await goToPage(page, contentPage.id);
                await typeInGroup(
                    page,
                    kGroup,
                    "en",
                    kSentences.join(" "),
                    0,
                    false,
                );
                await waitForSnapshotStreamIdle(page);
                await openToolboxWithTalkingBook(page);
                // Switches the tool to By Whole Text Box (in its Advanced section) before importing.
                await importNarration(page, folder, kGroup, "en");
            },
        );

        const recordedLength = await step(
            `Make the box's noted length ${lengthOnBox}, as before the tool's player loaded the recording`,
            async () => {
                // Wait for the tool to note the length first, so that it does not write it again
                // after the test changed it.
                let length: number | null = null;
                await expect
                    .poll(
                        async () =>
                            (length = await getWholeBoxRecordedLength(
                                page,
                                kGroup,
                                "en",
                            )),
                        {
                            timeout: slowed(30000),
                            message:
                                "test setup: the tool never noted the length of the imported recording",
                        },
                    )
                    .not.toBeNull();
                const earlierLength = String(
                    length! * kEarlierRecordingStretch,
                );
                const box = editablePageFrame(page)
                    .locator(kGroup)
                    .first()
                    .locator('.bloom-editable[lang="en"]');
                await box.evaluate(
                    (element, earlier) => {
                        if (earlier === null)
                            element.removeAttribute("data-duration");
                        else element.setAttribute("data-duration", earlier);
                    },
                    lengthOnBox === "missing" ? null : earlierLength,
                );
                return length!;
            },
        );
        if (recordedLength === undefined)
            throw new Error("The recording's length was not read.");

        await step(
            "Open Adjust Timings: OK waits for the recording, then it shows a segment for each sentence",
            async () => {
                // Hold back the dialog's load of the recording, so that the dialog stays in the
                // moment before it has fitted its first guesses to the recording.
                let releaseRecording = () => {};
                const recordingHeld = new Promise<void>(
                    (resolve) => (releaseRecording = resolve),
                );
                await page.route(/\/audio\/[^/?]+\.mp3$/, async (route) => {
                    await recordingHeld;
                    await route.continue();
                });
                // Resolves once the dialog shows a segment over the waveform; fails if it never does.
                const opened = openAdjustTimingsDialog(page);
                const ok = page
                    .getByRole("dialog")
                    .filter({ has: page.locator("#waveform") })
                    .getByTestId("dialog-ok");
                await expect(
                    ok,
                    "OK should wait until the dialog has fitted its first guesses to the recording",
                ).toBeDisabled({ timeout: slowed(30000) });
                releaseRecording();
                const dialog = await opened;
                await page.unroute(/\/audio\/[^/?]+\.mp3$/);
                await expect(
                    ok,
                    "OK should be enabled once the dialog shows the recording's segments",
                ).toBeEnabled({ timeout: slowed(10000) });
                await clickOkInAdjustTimings(dialog);
            },
        );

        await step(
            "OK splits the box into its sentences over the whole recording",
            async () => {
                const split = await readSegmentTimings(page, kGroup, "en");
                const log = JSON.stringify(split);
                expect(
                    split.segments.map((text) =>
                        text.replace(/\s+/g, " ").trim(),
                    ),
                    `the box should be split into its three sentences: ${log}`,
                ).toEqual(kSentences);
                const endTimes = split.endTimes.split(" ").map(Number);
                expect(endTimes.length, log).toBe(kSentences.length);
                endTimes.forEach((end, i) =>
                    expect(
                        end,
                        `each sentence should end after the one before: ${log}`,
                    ).toBeGreaterThan(i === 0 ? 0 : endTimes[i - 1]),
                );
                // Unscaled guesses would end at the nominal length of 1, or at the stale length.
                expect(
                    Math.abs(endTimes[endTimes.length - 1] - recordedLength),
                    `the last sentence should end with the recording, which is ${recordedLength} s long: ${log}`,
                ).toBeLessThan(kLengthTolerance);
            },
        );
    });
}
