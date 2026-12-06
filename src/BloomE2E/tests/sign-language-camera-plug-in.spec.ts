// When no camera is plugged in, the Sign Language tool says "No camera found" and keeps asking
// for one, once a second. A camera plugged in after Bloom started is then noticed within a few
// seconds, and the tool's monitor shows what it sees.
//
// Test Case ID 590, "Camera Detected After Plug-In". A test cannot plug a camera in, so the
// toolbox's document is made to find none (helpers/camera.ts, unplugCamera) until the test
// "plugs in" the camera that Chromium makes up for this Bloom. Bloom's own code, the retry and
// the monitor, runs unchanged.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    getCameraUse,
    getRefusedCameraRequests,
    plugInCamera,
    unplugCamera,
    watchCameraRequests,
} from "../helpers/camera";
import { showToolbox, toolboxFrame } from "../helpers/toolbox";
import { openSignLanguageToolOnVideoBox, videoBoxes } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "sign-language-camera-plug-in", languages: ["en"] },
    fakeCamera: true,
});

/**
 * What the Sign Language tool's monitor is showing: whether it is fed a live camera stream, and
 * whether it has a picture from it.
 */
async function readMonitor(
    page: Page,
): Promise<{ liveStream: boolean; showsPicture: boolean }> {
    return toolboxFrame(page)
        .locator("#videoMonitor")
        .evaluate((video: HTMLVideoElement) => {
            const stream = video.srcObject as MediaStream | null;
            return {
                liveStream:
                    !!stream &&
                    stream
                        .getVideoTracks()
                        .some((t) => t.readyState === "live"),
                // HAVE_CURRENT_DATA: the element has a frame of the camera's picture to show.
                showsPicture: video.videoWidth > 0 && video.readyState >= 2,
            };
        });
}

test("a camera plugged in after Bloom started is noticed and shown [Test Case ID 590]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    const before = new Set((await getContentPages(page)).map((p) => p.id));
    await addPage(page, "Video Over Text");
    const added = (await getContentPages(page)).filter(
        (p) => !before.has(p.id),
    );
    expect(added, 'test setup: adding a "Video Over Text" page').toHaveLength(
        1,
    );
    await goToPage(page, added[0].id);
    await waitForEditablePage(page);

    await showToolbox(page);
    await watchCameraRequests(page);
    await unplugCamera(page);
    await openSignLanguageToolOnVideoBox(page, videoBoxes(page).first());

    const toolbox = toolboxFrame(page);
    const noCamera = toolbox.getByText("No camera found", { exact: true });
    await expect(
        noCamera,
        "With no camera plugged in, the Sign Language tool did not say so.",
    ).toBeVisible({ timeout: slowed(30000) });
    // Bloom keeps looking for a camera: it asks again after the first refusal.
    await expect
        .poll(() => getRefusedCameraRequests(page), {
            timeout: slowed(10000),
            message:
                "The Sign Language tool asked for a camera once and never again, so it could not notice one plugged in later.",
        })
        .toBeGreaterThanOrEqual(2);
    expect(
        (await getCameraUse(page)).streamsHandedOut,
        "test setup: the toolbox got a camera stream while the camera was unplugged",
    ).toBe(0);

    await plugInCamera(page);

    // "In a few seconds": Bloom asks once a second, so ten seconds is plenty.
    await expect
        .poll(() => readMonitor(page), {
            timeout: slowed(10000),
            message:
                "Within a few seconds of the camera being plugged in, the Sign Language tool's monitor did not show what it sees.",
        })
        .toEqual({ liveStream: true, showsPicture: true });
    await expect(
        noCamera,
        'The Sign Language tool still says "No camera found" while showing the camera.',
    ).toBeHidden();
});
