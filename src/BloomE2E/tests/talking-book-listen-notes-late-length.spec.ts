// Bloom notes the length of a whole-text-box recording that finished loading only after its page
// was left.
//
// The Talking Book tool learns a recording's length (data-duration, which the Motion tool and a
// published motion book time each page by) when its player loads the recording. When a person
// imports a recording and turns the page before the player has loaded it, the length arrives with
// no page to note it on. The nightly run of 2026-12-06 met this in
// paragraph-voice-motion-timing.spec.ts (BL-17361).
//
// - With no earlier recording, the text box has no length at all, and coming back to the page
//   finds it filled in: when Bloom saves the page that was left, it reads the length of each
//   recording that lacks one from the recording file (Book.AddMissingAudioDurations).
// - When the text box had an earlier, shorter recording, it keeps that recording's length on
//   coming back, since a length is there. The player still holds the new recording, so it does
//   not load it again; pressing Listen or Check must replace the old length with the new one's.
//
// A test leaves the page faster than a person, but not reliably before the player has loaded the
// recording, so the test holds the player's request for the recording until the page is left, and
// lets the player finish loading it while the other page shows.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPageAndGetId,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { holdNextRequest } from "../helpers/heldRequest";
import {
    clickTalkingBookButton,
    getTextBoxRecordingMode,
    getWholeBoxRecordedLength,
    importNarration,
    measureMp3Duration,
    openToolboxWithTalkingBook,
    playCurrentNarration,
    replaceNarrationByImport,
    sampleNarrationFile,
} from "../helpers/talkingBook";
import { toolboxFrame } from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "talking-book-listen-notes-late-length",
        languages: ["en"],
        // Whole-text-box recording, which Import Recording needs, needs a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The page's own text box: not a picture's description. */
const TEXT_GROUP =
    ".bloom-translationGroup:not(.bloom-canvas-element *):not(.bloom-imageDescription)";
/** How many copies of the sample recording the new recording is. */
const COPIES = 3;

/**
 * The two buttons that play a page's narration, Listen (the whole page) and Check (the text box),
 * each tried on a text box that had an earlier recording. Without a button, the text box had no
 * earlier recording, and coming back to the page is enough.
 */
const BUTTONS = [undefined, "Listen", "Check"] as const;

for (const button of BUTTONS) {
    const earlier = button !== undefined;
    const title = button
        ? `${button} notes a whole-text-box recording's length when the recording loaded after the page was left, in a text box that had a shorter recording`
        : "Coming back to the page notes a whole-text-box recording's length when the recording loaded after the page was left, in a text box with no earlier recording";
    test(title, async ({ bloomApp, step }) => {
        const page = bloomApp.page;
        const recording = test.info().outputPath("paragraph.mp3");
        fs.writeFileSync(
            recording,
            Buffer.concat(
                Array(COPIES).fill(fs.readFileSync(sampleNarrationFile)),
            ),
        );
        const recordedLength = () =>
            getWholeBoxRecordedLength(page, TEXT_GROUP, "en");

        let pageId = "";
        let coverId = "";
        let bookFolder = "";
        await step("Make a book with a page of text", async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            const [cover] = await getPages(page);
            coverId = cover.id;
            pageId = await addPageAndGetId(page, "Just Text");
            await goToPage(page, pageId);
            await typeInGroup(page, TEXT_GROUP, "en", "The bird sings.");
            await openToolboxWithTalkingBook(page);
        });

        let lengthBefore: number | null = null;
        if (earlier) {
            await step(
                "Import a one-sample recording and let Bloom note its length",
                async () => {
                    await importNarration(
                        page,
                        bookFolder,
                        TEXT_GROUP,
                        "en",
                        sampleNarrationFile,
                    );
                    await expect
                        .poll(recordedLength, {
                            timeout: slowed(30000),
                            message:
                                "Bloom should note the length of a recording that loads while its page shows.",
                        })
                        .not.toBeNull();
                    lengthBefore = await recordedLength();
                },
            );
        }

        await step(
            "Import a recording for the text box and leave the page before the player has loaded it",
            async () => {
                const load = await holdNextRequest(
                    page,
                    // "**" at the end: the query names the file by a URL, which has slashes in it.
                    "**/bloom/api/audio/wavFile**",
                );
                try {
                    await (
                        earlier ? replaceNarrationByImport : importNarration
                    )(page, bookFolder, TEXT_GROUP, "en", recording);
                    expect(
                        await getTextBoxRecordingMode(page, TEXT_GROUP, "en"),
                        "The text box should be recorded as a whole.",
                    ).toBe("TextBox");
                    await load.requested;
                    await goToPage(page, coverId);
                } finally {
                    await load.stop();
                }
                // The player lives in the toolbox (audioRecording.ts getMediaPlayer).
                await expect
                    .poll(
                        () =>
                            toolboxFrame(page)
                                .locator("#player")
                                .evaluate(
                                    (player: HTMLMediaElement) =>
                                        player.readyState >=
                                            HTMLMediaElement.HAVE_METADATA &&
                                        isFinite(player.duration),
                                ),
                        {
                            timeout: slowed(30000),
                            message:
                                "The player should finish loading the recording while the front cover shows.",
                        },
                    )
                    .toBe(true);
                await goToPage(page, pageId);
                if (earlier) {
                    // The player loaded the new recording while another page showed, and only
                    // a missing length is filled in when Bloom saves the page.
                    expect(
                        await recordedLength(),
                        "The text box should keep the earlier recording's length on coming back.",
                    ).toBe(lengthBefore);
                }
            },
        );

        await step(button ? `Press ${button}` : "Wait", async () => {
            // The recording is whole copies of the sample, so its length is that many times the
            // sample's, as the same browser measures it.
            const expected =
                COPIES * (await measureMp3Duration(page, sampleNarrationFile));
            if (button === "Listen")
                await clickTalkingBookButton(page, "Listen");
            else if (button === "Check") await playCurrentNarration(page);
            await expect
                .poll(
                    async () => {
                        const length = await recordedLength();
                        return length === null
                            ? null
                            : Math.abs(length - expected);
                    },
                    {
                        timeout: slowed(30000),
                        message: button
                            ? `Pressing ${button} should note the new recording's length, about ${expected} s.`
                            : `Coming back to the page should note the new recording's length, about ${expected} s.`,
                    },
                )
                .toBeLessThan(0.3);
        });
    });
}
