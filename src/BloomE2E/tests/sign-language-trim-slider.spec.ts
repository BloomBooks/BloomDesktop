// The Sign Language tool's Trim slider keeps every step that the user moves it, even when the
// tool's answer about the selected video (signLanguage/getStats) arrives between two steps. The
// tool sets the trim from the video's src, and an answer that arrives later must not move the
// slider back to the trim that the video had when the tool asked (BL-17444).

import { expect, test } from "../fixtures/bloomTest";
import { addPage, makeBookFromTemplate } from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import { toolboxFrame } from "../helpers/toolbox";
import {
    chooseVideoFile,
    getVideoTrim,
    openSignLanguageToolOnVideoBox,
    openTrimSliderOnVideoBox,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "sign-language-trim-slider", languages: ["en"] },
});

test("a step of the Trim slider is kept when the video's details arrive after it", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Video Over Text");
    const videoBox = videoBoxes(page).first();
    await chooseVideoFile(page, videoBox, SHORT_VIDEO);
    const startHandle = await openTrimSliderOnVideoBox(page, videoBox);
    const expectVideoStart = (seconds: number, message: string) =>
        expect
            .poll(async () => (await getVideoTrim(videoBox))?.start, {
                timeout: slowed(15000),
                message,
            })
            .toBeCloseTo(seconds, 5);

    // Clicking the video box again makes the tool ask for the video's details again. Hold back
    // that request, so that its answer arrives only after the first step below.
    const held = await holdNextRequest(
        page,
        "**/bloom/api/signLanguage/getStats*",
    );
    try {
        await openSignLanguageToolOnVideoBox(page, videoBox);
        const request = await held.requested;

        await startHandle.press("ArrowRight");
        await expectVideoStart(
            0.1,
            "One step of the Trim slider's start handle did not trim the video's start to 0.1 seconds.",
        );

        // Let the request through, made when the video was still untrimmed, and let the tool
        // handle its answer before the next steps. The zero timeout in the toolbox frame waits
        // only for the tasks already queued there, which include the answer's callback.
        const answered = page.waitForEvent(
            "requestfinished",
            (finished) => finished === request,
        );
        await held.release();
        await answered;
        await toolboxFrame(page)
            .locator("body")
            .evaluate(
                () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
            );
    } finally {
        await held.stop();
    }

    await startHandle.press("ArrowRight");
    await startHandle.press("ArrowRight");
    await expectVideoStart(
        0.3,
        "Three steps of the Trim slider's start handle, with the video's details arriving after the first, did not trim the video's start to 0.3 seconds.",
    );
    await expect(
        startHandle,
        "The Trim slider's start handle should show where the video now starts.",
    ).toHaveAttribute("aria-valuenow", "0.3");
});
