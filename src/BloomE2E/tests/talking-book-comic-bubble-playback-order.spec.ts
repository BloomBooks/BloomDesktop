// Recorded speech bubbles follow the playback order someone sets: once the Talking Book tool's
// playback order buttons put a page's bubbles in an order other than the one they were added in,
// the tool's Next and Back step through the bubbles in that order, "Listen to the whole page" plays
// them in it, and so does the published book (BL-7883 added the order).
//
// Automates the manual test "Comic Bubble Playback Order" (Test Case ID 320), with the steps of its
// older form (bloom-test-cases TC414): "Add multiple comic bubbles and record these. 'Next' and
// 'Back' should work according to your assigned ordering, likewise playback."
//
// The three bubbles are added in the order Apple, Banana, Cherry, and the playback order buttons
// make that Cherry, Banana, Apple, so an order that ignored the buttons would show. Recording needs
// a microphone, which a test has not got: addNarration puts a recording under each id the Talking
// Book tool gave a sentence, where Bloom's own recording would go. The published book is played in
// the BloomPUB screen's preview, which runs Bloom Player, as Bloom Reader does.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { goToPreviewPage } from "../helpers/bloomPlayer";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    clickPlaybackOrderButton,
    getPlaybackOrderNumber,
    hidePlaybackOrderButtons,
    showPlaybackOrderButtons,
} from "../helpers/playbackOrder";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    addNarration,
    clickTalkingBookButton,
    getCurrentAudioSegmentText,
    getRecordingEvents,
    type IRecordingEvent,
    isTalkingBookButtonEnabled,
    startNotingRecordingEvents,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandToolByHeader,
    toolboxFrame,
} from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "talking-book-comic-bubble-playback-order",
        languages: ["en"],
        // Speech bubbles and publishing a talking book are done under a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

/** The picture box of an ordinary page, which the speech bubbles are put on. */
const PICTURE_BOX = ".bloom-canvas";

/** The bubbles, in the order they are added, each with where it goes on the picture. */
const BUBBLES = [
    { text: "Apple.", at: { xFraction: 0.2, yFraction: 0.25 } },
    { text: "Banana.", at: { xFraction: 0.5, yFraction: 0.7 } },
    { text: "Cherry.", at: { xFraction: 0.8, yFraction: 0.25 } },
] as const;
type BubbleText = (typeof BUBBLES)[number]["text"];

/** The text box group of the speech bubble that says `text`. */
function bubbleGroup(text: BubbleText): string {
    return `.bloom-canvas-element .bloom-translationGroup:has-text("${text}")`;
}

/** The playback order the test sets: the reverse of the order the bubbles were added in. */
const ASSIGNED_ORDER: BubbleText[] = ["Cherry.", "Banana.", "Apple."];

test("Next, Back and playback follow the playback order set for a page's recorded speech bubbles [Test Case ID 320]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    // The publish screen's helpers find its controls by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a book whose "Just an Image" page has a picture with three speech bubbles, saying ${BUBBLES.map((b) => `"${b.text}"`).join(", ")}, and record each bubble`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just an Image");
            const [bubblePage] = await getContentPages(page);
            await goToPage(page, bubblePage.id);
            // A second page, to leave the bubbles' page and come back to it.
            await addPage(page, "Just an Image");
            const pages = await getContentPages(page);
            expect(
                pages.map((p) => p.id),
                "test setup: the bubbles' page should be the first of two content pages",
            ).toEqual([bubblePage.id, expect.any(String)]);
            await enableToolForBook(page, bookFolder, "canvas");
            await goToPage(page, bubblePage.id);
            await chooseImageFile(page, PICTURE);
            for (const bubble of BUBBLES) {
                const index = await dragPaletteItemOntoCanvas(
                    page,
                    "speech",
                    bubble.at,
                    PICTURE_BOX,
                );
                await selectCanvasElement(page, index);
                await typeInCanvasElement(page, bubble.text);
            }

            await expandToolByHeader(page, "talkingBook");
            const ids = {} as Record<BubbleText, string>;
            for (const { text } of BUBBLES) {
                const [id] = await waitForSentencesMarked(
                    page,
                    bubbleGroup(text),
                    L1,
                    [text],
                );
                ids[text] = id;
            }
            const narrated = await addNarration(page, bookFolder, L1);
            expect(
                [...narrated].sort(),
                "test setup: the page's recordings should be the three bubbles'",
            ).toEqual(Object.values(ids).sort());
            return {
                bubblePageId: bubblePage.id,
                otherPageId: pages[1].id,
                ids,
            };
        },
    );
    if (!book) throw new Error("The book was not made.");

    await step(
        'Turn on "Show playback order buttons", and check that the bubbles are numbered in the order they were added',
        async () => {
            await showPlaybackOrderButtons(page, BUBBLES.length);
            for (const [i, { text }] of BUBBLES.entries())
                expect(
                    await getPlaybackOrderNumber(page, bubbleGroup(text)),
                    `"${text}" was added ${i + 1}${["st", "nd", "rd"][i]}, so it should be number ${i + 1}`,
                ).toBe(i + 1);
        },
    );

    await step(
        'Click the + beside "Apple." twice and the - beside "Cherry." once, so that the order is Cherry, Banana, Apple, and turn the buttons off',
        async () => {
            await clickPlaybackOrderButton(
                page,
                bubbleGroup("Apple."),
                "later",
            );
            await clickPlaybackOrderButton(
                page,
                bubbleGroup("Apple."),
                "later",
            );
            await clickPlaybackOrderButton(
                page,
                bubbleGroup("Cherry."),
                "earlier",
            );
            for (const [i, text] of ASSIGNED_ORDER.entries())
                expect(
                    await getPlaybackOrderNumber(page, bubbleGroup(text)),
                    `after the clicks, "${text}" should be number ${i + 1}`,
                ).toBe(i + 1);
            await hidePlaybackOrderButtons(page);
        },
    );

    await step(
        "Leave the page and come back, and check that the Talking Book tool starts at the first bubble in the order, Cherry, with Back disabled",
        async () => {
            await goToPage(page, book.otherPageId);
            await goToPage(page, book.bubblePageId);
            await expandToolByHeader(page, "talkingBook");
            await expectCurrentBubble("Cherry.", "when the page opens");
            await expectButtonDisabled(
                "Back",
                "at the first bubble in the playback order, Back should be disabled",
            );
        },
    );

    await step(
        "Click Next twice, and check that it goes to Banana and then Apple, where Next is disabled",
        async () => {
            for (const text of ASSIGNED_ORDER.slice(1)) {
                await clickTalkingBookButton(page, "Next");
                await expectCurrentBubble(text, "after Next");
            }
            await expectButtonDisabled(
                "Next",
                "at the last bubble in the playback order, Next should be disabled",
            );
        },
    );

    await step(
        "Click Back twice, and check that it goes to Banana and then Cherry, where Back is disabled",
        async () => {
            for (const text of [...ASSIGNED_ORDER].reverse().slice(1)) {
                await clickTalkingBookButton(page, "Back");
                await expectCurrentBubble(text, "after Back");
            }
            await expectButtonDisabled(
                "Back",
                "back at the first bubble in the playback order, Back should be disabled",
            );
        },
    );

    /**
     * Check that the recordings that play in `frame`, from the moment `start` is called, are the
     * three bubbles' recordings, each started once and played to its end once, in the order
     * Cherry, Banana, Apple.
     */
    async function expectBubblesToPlayInAssignedOrder(
        frame: Frame,
        start: () => Promise<void>,
        what: string,
    ): Promise<void> {
        // Each recording starts, and plays to its end before the next one starts.
        const expected = ASSIGNED_ORDER.flatMap((text) => [
            `play ${text}`,
            `ended ${text}`,
        ]);
        const described = (events: IRecordingEvent[]) =>
            events.map(
                (e) =>
                    `${e.event} ${ASSIGNED_ORDER.find((text) => book!.ids[text] === e.id) ?? e.id}`,
            );
        await startNotingRecordingEvents(frame);
        await start();
        // Wait until three recordings have played to their end, so that a recording cut short,
        // one that overlaps another, or one started again before the last of them ends, shows in
        // the check below.
        await expect
            .poll(
                async () =>
                    (await getRecordingEvents(frame)).filter(
                        (e) => e.event === "ended",
                    ).length,
                {
                    timeout: slowed(60000),
                    message: `${what} never played three recordings to their end.`,
                },
            )
            .toBeGreaterThanOrEqual(ASSIGNED_ORDER.length);
        expect(
            described(await getRecordingEvents(frame)),
            `${what} should play each bubble's recording once, to its end, one after another in the playback order`,
        ).toEqual(expected);
    }

    await step(
        'Click "Listen to the whole page", and check that it plays the bubbles\' recordings in the order Cherry, Banana, Apple',
        async () => {
            await expectBubblesToPlayInAssignedOrder(
                toolboxFrame(page),
                () => clickTalkingBookButton(page, "Listen"),
                '"Listen to the whole page"',
            );
        },
    );

    await step(
        "Publish the book as a BloomPUB, turn its preview to the page, and check that Bloom Player plays the bubbles in the order Cherry, Banana, Apple",
        async () => {
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            await expectBubblesToPlayInAssignedOrder(
                player,
                () => goToPreviewPage(page, player, book.bubblePageId),
                "Bloom Player, turned to the page,",
            );
        },
    );

    /**
     * Check that the Talking Book tool's `which` button is disabled, waiting for it: the tool
     * updates its buttons a moment after it moves its current segment (audioRecording.ts
     * updateButtonStateAsync).
     */
    async function expectButtonDisabled(
        which: "Next" | "Back",
        message: string,
    ): Promise<void> {
        await expect
            .poll(() => isTalkingBookButtonEnabled(page, which), {
                timeout: slowed(30000),
                message,
            })
            .toBe(false);
    }

    /** Check that the Talking Book tool's current segment is the bubble that says `text`. */
    async function expectCurrentBubble(
        text: BubbleText,
        when: string,
    ): Promise<void> {
        await expect
            .poll(() => getCurrentAudioSegmentText(page), {
                timeout: slowed(30000),
                message: `${when}, the Talking Book tool's current segment should be "${text}"`,
            })
            .toBe(text);
    }
});
