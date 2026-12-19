// The Motion tool's Preview should move the picture for as long as the page's shown narration
// lasts. A book that was recorded in one language and later turned to another (here a Bislama
// book that still has its English recordings, as in BL-13051 and BL-13954) keeps the other
// language's recordings in boxes that the page hides. Bloom Player, and so a published BloomPUB
// or video, times the motion to the shown language only. The Motion tool's calculateDuration
// (motionTool.tsx) must count only the recordings that the narration plays: not the hidden
// box's recording, and not the copy of it that Bloom puts in the shown box's source bubble when
// the page loads, which is outside any text box and is not hidden.
//
// Recording needs a microphone, which a test has not got, and the hidden language's recording
// is what the test is about: the test gives the page a box in Language 2, hidden as Bloom hides
// a language that the book does not show, holding one recorded sentence with the length that
// the Talking Book tool would note for it (data-duration). It then leaves the page and comes
// back, so that the source bubble holds the copy. The shown language has no recording, so the
// Preview should move the picture for the Motion tool's default of 4 seconds.

import { expect, test } from "../fixtures/bloomTest";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    getMotionTiming,
    kMotionToolMovingPicture,
    playMotionPreview,
    startNotingMotionTiming,
    waitForMotionOnPage,
} from "../helpers/motionTool";
import { setPageSize } from "../helpers/pageSize";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-hidden-language-recordings",
        languages: ["en", "fr"],
        // The Motion tool needs a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
/** The text box of a "Basic Text & Image" page. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";
/** The hidden language's text box. */
const FRENCH_BOX = ".bloom-editable[lang='fr']";
/** The id of the hidden language's recording. */
const HIDDEN_RECORDING_ID = "i0b5e7a52-hidden-french";
/** How long the hidden language's recording lasts, in seconds. */
const HIDDEN_RECORDING_SECONDS = 12;
/** How long the Motion tool moves a picture on a page with no recording (calculateDuration). */
const NO_NARRATION_SECONDS = 4;
/** The longest a Preview timed to no narration may measure, allowing for the measurement's slack. */
const MAX_NO_NARRATION_SECONDS = NO_NARRATION_SECONDS + 1.5;

/** How long, in seconds, the picture moved in the Motion tool's last Preview. */
async function previewMotionSeconds(
    page: import("@playwright/test").Page,
): Promise<number> {
    await startNotingMotionTiming(
        editablePageFrame(page),
        kMotionToolMovingPicture,
    );
    await playMotionPreview(page);
    const moves = (await getMotionTiming(editablePageFrame(page))).filter(
        (e) => e.event === "move",
    );
    expect(
        moves.length,
        "the Motion tool's Preview should move the picture",
    ).toBeGreaterThan(1);
    return (moves[moves.length - 1].at - moves[0].at) / 1000;
}

test("the Motion tool's Preview times the pan and zoom to the shown language's narration, not to recordings in a language that the page hides (BL-13051)", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        `Make a Device 16x9 Portrait book with a "Basic Text & Image" page that has a picture and an English sentence, with the Motion tool turned on`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [first] = await getContentPages(page);
            await goToPage(page, first.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(
                page,
                TEXT_GROUP,
                "en",
                "The bird sat on a branch.",
            );
            await chooseImageFile(page, PICTURE);
            await enableToolForBook(page, bookFolder, "motion");
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
        },
    );

    const before = await step(
        "Preview the motion of the page, which has no recording, to see how long the picture moves",
        () => previewMotionSeconds(page),
    );
    if (before === undefined)
        throw new Error("The first Motion preview was not measured.");
    expect(
        before,
        `test setup: with no recording on the page, the picture should move for the Motion tool's default of ${NO_NARRATION_SECONDS} seconds`,
    ).toBeLessThan(MAX_NO_NARRATION_SECONDS);

    await step(
        `Give the page a hidden French box with a recorded sentence of ${HIDDEN_RECORDING_SECONDS} seconds, as a book that was once recorded in another language has`,
        async () => {
            const hidden = await editablePageFrame(page).evaluate(
                ({ groupSelector, frenchBox, recordingId, seconds }) => {
                    const group = document.querySelector(groupSelector)!;
                    let box = group.querySelector(
                        frenchBox,
                    ) as HTMLElement | null;
                    if (!box) {
                        const english = group.querySelector(
                            ".bloom-editable[lang='en']",
                        ) as HTMLElement;
                        box = english.cloneNode(false) as HTMLElement;
                        box.setAttribute("lang", "fr");
                        box.classList.remove(
                            "bloom-visibility-code-on",
                            "bloom-content1",
                        );
                        group.appendChild(box);
                    }
                    box.innerHTML = `<p><span class="audio-sentence" id="${recordingId}" data-duration="${seconds}">L'oiseau est sur une branche.</span></p>`;
                    return getComputedStyle(box).display;
                },
                {
                    groupSelector: TEXT_GROUP,
                    frenchBox: FRENCH_BOX,
                    recordingId: HIDDEN_RECORDING_ID,
                    seconds: HIDDEN_RECORDING_SECONDS,
                },
            );
            expect(hidden, "test setup: the French box should be hidden").toBe(
                "none",
            );
        },
    );

    await step(
        "Leave the page and come back to it, so that Bloom saves the French box and shows its text, recording and all, in the English box's source bubble",
        async () => {
            await reloadPageBeingEdited(page);
            await waitForMotionOnPage(page);
            const french = await editablePageFrame(page).evaluate(
                ({ frenchBox, recordingId }) => {
                    const recording = (where: string) =>
                        document.querySelector(`${where} #${recordingId}`);
                    const box = document.querySelector(frenchBox);
                    return {
                        boxDisplay: box
                            ? getComputedStyle(box).display
                            : "no box",
                        inBox: !!recording(frenchBox),
                        inSourceBubble: !!recording(".source-text"),
                    };
                },
                { frenchBox: FRENCH_BOX, recordingId: HIDDEN_RECORDING_ID },
            );
            expect(
                french,
                "test setup: Bloom should have kept the hidden French box and its recording, and copied the recording into the source bubble",
            ).toEqual({
                boxDisplay: "none",
                inBox: true,
                inSourceBubble: true,
            });
        },
    );

    const after = await step(
        "Preview the motion of the page again, and check that the picture still moves only as long as the shown language's narration",
        () => previewMotionSeconds(page),
    );
    if (after === undefined)
        throw new Error("The second Motion preview was not measured.");
    expect(
        after,
        `the Preview moved the picture for ${after.toFixed(1)} s, against ${before.toFixed(1)} s before the hidden French recording of ${HIDDEN_RECORDING_SECONDS} s was on the page: it should time the motion to the shown narration only`,
    ).toBeLessThan(MAX_NO_NARRATION_SECONDS);
});
