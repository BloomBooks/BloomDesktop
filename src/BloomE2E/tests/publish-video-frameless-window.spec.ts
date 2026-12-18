// Recording a video whose size is exactly the size of the monitor: Bloom records in a window with
// no frame that covers the monitor, and right-clicking that window closes it, which stops the
// recording.
//
// Automates the manual test "Record Frameless Video Window" (Test Case ID 228). The case asks the
// tester to record a video whose dimensions match their monitor, or to set the monitor to match.
// The test does the second: it gives the monitor that Bloom's main window is on a width of 1280
// pixels (1280x720 when the monitor offers it), the width of a Facebook video of a landscape book.
// A framed window that large would not fit there, so Bloom records in a frameless one
// (RecordVideoWindow.GetDataForFormat sets useFullScreen). The monitor gets its own mode back when
// the test ends.
//
// What the test checks of each of the case's "Verify" lines:
// - "the recording window is frameless": the window that Bloom records in has neither a title bar
//   nor a sizing border, read from its window style, and it is exactly the size of the video.
// - "the recording window can be closed by right-clicking on it": a right-click with the real
//   mouse in the middle of the window closes it, and Bloom then has no recording to play.
//
// Changing the monitor's mode moves the windows on it, and the right-click moves the pointer, so
// this runs where it cannot disturb a person: on CI, or with BLOOM_E2E_DONT_DISTURB=0.

import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { getUiString } from "../helpers/api";
import {
    audioVideoScreenButton,
    getAudioVideoSettings,
    setAudioVideoSettings,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getMonitorOfWindow,
    restoreDisplayMode,
    setDisplayMode,
} from "../helpers/displayMode";
import {
    findRecordingWindow,
    getWindowFrame,
    rightClickWindow,
} from "../helpers/recordingWindow";
import { setPageSize } from "../helpers/pageSize";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { findBloomMainWindow } from "../helpers/windowStacking";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-frameless-window",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Frameless Window Book";
const L1 = "en";
/** The size of a Facebook video of a landscape book (RecordVideoWindow.GetDataForFormat). */
const VIDEO_WIDTH = 1280;
const VIDEO_HEIGHT = 720;
/**
 * The seconds that the recording stays on each page, which has no narration. Long enough that
 * the recording is still going when the test has looked at its window and right-clicks it.
 */
const PAGE_TURN_DELAY = 20;

test("a video recorded at the monitor's own size records in a frameless window that a right-click closes [Test Case ID 228]", async ({
    bloomApp,
    step,
}) => {
    test.skip(
        launchWithDontDisturb(),
        "The test changes the monitor's resolution and moves the pointer; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
    );
    test.setTimeout(slowed(600000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        `Make a Device 16x9 Landscape book titled "${BOOK_TITLE}" with two pages of text`,
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", L1, BOOK_TITLE);
            await addPage(page, "Just Text", 2);
            const contentPages = await getContentPages(page);
            await goToPage(page, contentPages[0].id);
            await setPageSize(page, "Device16x9Landscape");
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                "The bird sings.",
            );
            await goToPage(page, contentPages[1].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                "The bird flies.",
            );
            // Leave the last page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
        },
    );

    // Bloom measures the monitor once, the first time it works out a video's size, which it does
    // when the Audio or Video screen opens. So the monitor gets its new mode before that.
    const monitor = await getMonitorOfWindow(
        await findBloomMainWindow(bloomApp.bloomPid),
    );
    // A monitor exactly as wide as the video leaves no room for a window's frame beside it.
    const mode = [
        `${VIDEO_WIDTH}x${VIDEO_HEIGHT}`,
        ...monitor.modes.filter((m) => {
            const [w, h] = m.split("x").map(Number);
            return w === VIDEO_WIDTH && h > VIDEO_HEIGHT;
        }),
    ].find((m) => monitor.modes.includes(m));
    expect(
        mode,
        `The monitor ${monitor.device} offers no mode ${VIDEO_WIDTH} pixels wide and at least ${VIDEO_HEIGHT} high; it offers ${monitor.modes.join(", ")}`,
    ).toBeTruthy();
    const [modeWidth, modeHeight] = mode!.split("x").map(Number);
    const changed =
        monitor.width !== modeWidth || monitor.height !== modeHeight;
    if (changed) await setDisplayMode(monitor.device, modeWidth, modeHeight);
    try {
        await step(
            `With the monitor at ${mode}, choose Facebook and preview the book`,
            async () => {
                // The pages have no narration, so each lasts PAGE_TURN_DELAY seconds. Set up
                // through the API, since the format menu and the slider are not what the case
                // tests.
                await setAudioVideoSettings(page, {
                    format: "facebook",
                    pageTurnDelay: PAGE_TURN_DELAY,
                    motion: false,
                    pageRange: [],
                });
                expect((await getAudioVideoSettings(page)).format).toBe(
                    "facebook",
                );
                await showAudioVideoPreview(page);
            },
        );

        const recordingTitle = await getUiString(
            page,
            "PublishTab.RecordVideo.RecordingInProgress",
            "Recording in Progress...",
        );
        const recordingWindow = await step(
            "Press Record; Bloom records in a window with no frame, the size of the video",
            async () => {
                const record = await audioVideoScreenButton(
                    page,
                    "PublishTab.RecordVideo.Record",
                    "Record",
                );
                await expect(record, "Record is not enabled").toBeEnabled({
                    timeout: slowed(60000),
                });
                await record.click();
                let hwnd = 0;
                await expect
                    .poll(
                        async () =>
                            (hwnd = await findRecordingWindow(
                                bloomApp.bloomPid,
                                recordingTitle,
                            )),
                        {
                            timeout: slowed(60000),
                            message: `Bloom showed no window titled "${recordingTitle}" after Record was pressed`,
                        },
                    )
                    .not.toBe(0);
                const frame = await getWindowFrame(hwnd);
                expect(
                    frame,
                    `The recording window should have no frame and be ${VIDEO_WIDTH}x${VIDEO_HEIGHT}, with the monitor at ${mode}`,
                ).toMatchObject({
                    hasTitleBar: false,
                    hasSizingBorder: false,
                    width: VIDEO_WIDTH,
                    height: VIDEO_HEIGHT,
                });
                return hwnd;
            },
        );
        if (!recordingWindow)
            throw new Error("Bloom did not show its recording window.");

        await step(
            "Right-click the recording window; it closes, and Bloom has no recording to play",
            async () => {
                await rightClickWindow(recordingWindow);
                await expect
                    .poll(
                        () =>
                            findRecordingWindow(
                                bloomApp.bloomPid,
                                recordingTitle,
                            ),
                        {
                            timeout: slowed(15000),
                            message:
                                "The recording window did not close when it was right-clicked",
                        },
                    )
                    .toBe(0);
                await expect(
                    await audioVideoScreenButton(
                        page,
                        "PublishTab.RecordVideo.Play",
                        "Play Recording",
                    ),
                    "Closing the recording window should stop the recording, leaving nothing to play",
                ).toBeDisabled();
            },
        );
    } finally {
        if (changed) await restoreDisplayMode(monitor.device);
    }
});
