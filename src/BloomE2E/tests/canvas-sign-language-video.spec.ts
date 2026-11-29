// A sign language video on a canvas page: the Canvas tool's video item makes a video element, and
// the toolbar right below that element offers "Choose Video from your Computer..." and "Record
// yourself...", the second of which opens the Sign Language tool on that element (BL-9976). Notion
// test case "Sign Language Video on Canvas" (Test Case ID 336). The last describe reuses that video
// element to check that selecting it does not play its video, Notion test case "When editing a
// canvas, selecting a video should not play it" (Test Case ID 735, BL-14015).
//
// Choosing a file goes through Bloom's own file chooser with only the native picker answered by
// e2e/nextFileToChoose (see videos.ts); recording uses the fake camera.
//
// The tests are serial because each one starts from the page the one before it left behind.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    activeCanvasElement,
    canvasElement,
    dragCanvasElementBy,
    dragCanvasElementCorner,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    getCanvasElementCount,
    getCanvasElementPlacement,
    getRect,
    selectCanvasElement,
    waitForCanvasElementToolbar,
} from "../helpers/canvasElements";
import { editablePageFrame } from "../helpers/bookMaking";
import { bottom, right } from "../helpers/geometry";
import {
    markEditablePage,
    waitForEditablePageReload,
} from "../helpers/pageThumbnails";
import { realClick, realClickAt } from "../helpers/realClick";
import { saveScreenshotIfAsked } from "../helpers/screenshot";
import { expectExpandedTool } from "../helpers/toolbox";
import {
    chooseVideoFileFromCanvasMenu,
    getVideoFileName,
    getVideoSource,
    recordWithOpenSignLanguageTool,
    SHORT_VIDEO,
} from "../helpers/videos";

test.use({
    collectionSpec: { name: "canvas-sign-language-video", languages: ["en"] },
    // One test records a video with the Sign Language tool.
    fakeCamera: true,
});

test.describe.configure({ mode: "serial" });

// Set by the first test.
let bookFolder: string;
let canvasPage: IBookPage;
let otherPage: IBookPage;
let video: number;
// Set by the first test of Test Case ID 735.
let bubble: number;

/** The video box inside the video canvas element. */
const videoBox = (page: import("@playwright/test").Page) =>
    canvasElement(page, video).locator(".bloom-videoContainer");

/** One of the buttons on the toolbar below the selected canvas element, by its command. */
const toolbarButton = (
    page: import("@playwright/test").Page,
    command: string,
) =>
    editablePageFrame(page).locator(
        `#canvas-element-context-controls [data-testid="toolbar-${command}"]`,
    );

test.describe("Sign Language video on a canvas page [Test Case ID 336]", () => {
    test("builds a book with a canvas page and a page to leave it for", async ({
        page,
    }) => {
        test.setTimeout(300000);
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text");
        await addPage(page, "Canvas");
        [otherPage, canvasPage] = await getContentPages(page);
        expect(
            canvasPage,
            "The book has no second content page.",
        ).toBeDefined();
        await goToPage(page, canvasPage.id);
        // A new canvas page holds one canvas element already: its background picture.
        expect(await getCanvasElementCount(page)).toBe(1);
    });

    test("dragging the video item onto the canvas makes an empty video element whose toolbar offers Choose and Record, and leaves the Canvas tool open", async ({
        page,
    }) => {
        video = await dragPaletteItemOntoCanvas(page, "video");
        await expect(
            videoBox(page),
            "The new canvas element holds no video box.",
        ).toHaveCount(1);
        await expect(
            videoBox(page),
            "A video element fresh from the palette should have no video yet.",
        ).toHaveClass(/bloom-noVideoSelected/);

        await selectCanvasElement(page, video);
        await waitForCanvasElementToolbar(page);
        await expect(toolbarButton(page, "chooseVideo")).toBeVisible();
        await expect(toolbarButton(page, "recordVideo")).toBeVisible();
        // Bloom no longer switches to the Sign Language tool when a video element is added or
        // selected; the toolbar's Record button is the way there.
        await expectExpandedTool(
            page,
            "canvas",
            "Adding or selecting a video element should leave the Canvas tool open.",
        );
        await saveScreenshotIfAsked(
            [activeCanvasElement(page), toolbarButton(page, "recordVideo")],
            "01-empty-video-element-and-toolbar",
        );
    });

    test("Choose Video from your Computer on the toolbar puts the chosen video in the element", async ({
        page,
    }) => {
        test.setTimeout(300000);
        await selectCanvasElement(page, video);
        await apiPost(
            page,
            "e2e/nextFileToChoose",
            Path.resolve(SHORT_VIDEO),
            "text/plain",
        );

        // THE ACTION UNDER TEST: the toolbar's Choose button.
        await realClick(toolbarButton(page, "chooseVideo"));

        await expect
            .poll(async () => getVideoSource(videoBox(page)), {
                timeout: 120000,
                message:
                    "Choosing a video from the toolbar never put a video in the element. Bloom " +
                    "re-encodes the file with ffmpeg, so this is slow, but not this slow.",
            })
            .not.toBe("");
        await expect(videoBox(page)).not.toHaveClass(/bloom-noVideoSelected/, {
            timeout: 30000,
        });
        const fileName = await getVideoFileName(videoBox(page));
        expect(
            fs.existsSync(Path.join(bookFolder, "video", fileName)),
            `The element shows ${fileName}, but the book's video folder has no such file.`,
        ).toBe(true);
    });

    test("Record yourself on the toolbar opens the Sign Language tool on the element, and a recording replaces its video", async ({
        page,
    }) => {
        test.setTimeout(300000);
        await selectCanvasElement(page, video);
        const chosen = await getVideoFileName(videoBox(page));
        expect(chosen, "test setup: the element should hold a video").not.toBe(
            "",
        );

        // THE ACTION UNDER TEST: the toolbar's Record button.
        await realClick(toolbarButton(page, "recordVideo"));
        await expectExpandedTool(
            page,
            "signLanguage",
            "The toolbar's Record yourself button did not open the Sign Language tool.",
        );

        await recordWithOpenSignLanguageTool(page, videoBox(page));
        // Compare file names, not sources: a source can differ only in the timestamp Bloom adds to
        // make the browser load a video afresh. Bloom gives every recording a new file name.
        const fileName = await getVideoFileName(videoBox(page));
        expect(
            fileName,
            "The recording did not replace the chosen video.",
        ).not.toBe(chosen);
        expect(
            fs.existsSync(Path.join(bookFolder, "video", fileName)),
            `The element shows ${fileName}, but the book's video folder has no such file.`,
        ).toBe(true);
    });

    test("moving and resizing the video element keeps its video, and both stay after leaving the page", async ({
        page,
    }) => {
        test.setTimeout(300000);
        await selectCanvasElement(page, video);
        const source = await getVideoSource(videoBox(page));
        const fileName = await getVideoFileName(videoBox(page));
        expect(
            fileName,
            "test setup: the element should hold a video",
        ).not.toBe("");
        const placementBefore = await getCanvasElementPlacement(
            canvasElement(page, video),
        );

        // THE ACTIONS UNDER TEST: drag the element, then drag a corner to make it bigger.
        await dragCanvasElementBy(page, -60, -40);
        await dragCanvasElementCorner(page, "se", 50, 50);

        const placement = await getCanvasElementPlacement(
            canvasElement(page, video),
        );
        expect(
            placement.left,
            "Dragging the element left did not move it left.",
        ).toBeLessThan(placementBefore.left);
        expect(
            placement.top,
            "Dragging the element up did not move it up.",
        ).toBeLessThan(placementBefore.top);
        expect(
            placement.width,
            "Dragging the bottom-right corner out did not widen the element.",
        ).toBeGreaterThan(placementBefore.width);
        expect(
            placement.height,
            "Dragging the bottom-right corner out did not make the element taller.",
        ).toBeGreaterThan(placementBefore.height);
        expect(
            await getVideoSource(videoBox(page)),
            "Moving or resizing the element changed its video.",
        ).toBe(source);

        // Leaving the page saves it; coming back reads it from what was saved.
        await goToPage(page, otherPage.id);
        await goToPage(page, canvasPage.id);
        expect(await getCanvasElementCount(page)).toBe(2);
        await expect(videoBox(page)).not.toHaveClass(/bloom-noVideoSelected/);
        // Compare file names: the src of a video just recorded carries a timestamp, to make the
        // browser load it afresh, that Bloom does not save.
        expect(
            await getVideoFileName(videoBox(page)),
            "The element lost its video when the page was saved and opened again.",
        ).toBe(fileName);
        expect(
            fs.existsSync(Path.join(bookFolder, "video", fileName)),
            `After the page was saved and opened again, the element shows ${fileName}, but the book's video folder has no such file.`,
        ).toBe(true);
        expect(
            await getCanvasElementPlacement(canvasElement(page, video)),
            "The element's place or size changed when the page was saved and opened again.",
        ).toEqual(placement);
    });
});

/** What startCountingVideoPlays keeps on the editable page's window. */
interface IPlayCounts {
    tc735Plays: number;
    tc735PlaysStarted: number;
    // Why the last play() that failed did not start playback, or "".
    tc735PlayError: string;
}

/**
 * Start counting the calls to play() on any video or audio element of the page being edited, and
 * how many of them actually started playback. A call is counted inside the call itself, so the
 * count is current as soon as the click that made the call has been handled; the `play` event, by
 * contrast, is queued and could still be waiting.
 */
async function startCountingVideoPlays(
    page: import("@playwright/test").Page,
): Promise<void> {
    await editablePageFrame(page).evaluate(() => {
        const w = window as unknown as IPlayCounts;
        w.tc735Plays = 0;
        w.tc735PlaysStarted = 0;
        w.tc735PlayError = "";
        const proto = HTMLMediaElement.prototype;
        const play = proto.play;
        proto.play = function (this: HTMLMediaElement) {
            w.tc735Plays++;
            const result = play.call(this);
            result.then(
                () => {
                    w.tc735PlaysStarted++;
                },
                (error: unknown) => {
                    w.tc735PlayError = String(error);
                },
            );
            return result;
        };
    });
}

/**
 * How many times play() has been called since startCountingVideoPlays, and whether the video
 * element's video is paused now.
 */
async function getVideoPlayState(
    page: import("@playwright/test").Page,
): Promise<{ plays: number; paused: boolean }> {
    return {
        plays: await editablePageFrame(page).evaluate(
            () => (window as unknown as IPlayCounts).tc735Plays,
        ),
        paused: await videoBox(page)
            .locator("video")
            .evaluate((v) => (v as HTMLVideoElement).paused),
    };
}

test.describe("Selecting a video on a canvas does not play it [Test Case ID 735]", () => {
    test("choosing a video from the computer and adding a speech bubble leaves the video element and the bubble side by side", async ({
        page,
    }) => {
        test.setTimeout(300000);
        await selectCanvasElement(page, video);
        const before = await getVideoFileName(videoBox(page));
        expect(
            before,
            "test setup: the element should hold the video the tests above left in it",
        ).not.toBe("");

        // Step 2 of the case: set the element's video with "Choose Video from your Computer...".
        // Bloom shows the new video, then saves the page and reloads it, so wait out the reload
        // before anything else goes on the page.
        await markEditablePage(page);
        await chooseVideoFileFromCanvasMenu(page, videoBox(page), SHORT_VIDEO);
        // The new video's file name, or "" until the element shows a video other than `before`.
        const newVideo = async () => {
            const name = await getVideoFileName(videoBox(page));
            return name === before ? "" : name;
        };
        // Keep the name the poll saw: asking again could catch the page mid-reload, with no video.
        let chosen = "";
        await expect
            .poll(
                async () => {
                    chosen = await newVideo();
                    return chosen;
                },
                {
                    timeout: 120000,
                    message:
                        "Choosing a video from the computer never replaced the element's video. " +
                        "Bloom re-encodes the file with ffmpeg, so this is slow, but not this slow.",
                },
            )
            .not.toBe("");
        await waitForEditablePageReload(page, canvasPage.id);
        expect(
            await getVideoFileName(videoBox(page)),
            "The page Bloom reloaded after choosing a video does not show the chosen video.",
        ).toBe(chosen);

        // Step 3: drag a speech bubble onto the canvas, well away from the video element.
        bubble = await dragPaletteItemOntoCanvas(page, "speech", {
            xFraction: 0.8,
            yFraction: 0.85,
        });
        const videoRect = await getRect(
            canvasElement(page, video),
            "the video element",
        );
        const bubbleRect = await getRect(
            canvasElement(page, bubble),
            "the speech bubble",
        );
        expect(
            bubbleRect.x >= right(videoRect) ||
                bubbleRect.y >= bottom(videoRect),
            `test setup: the speech bubble ${JSON.stringify(bubbleRect)} overlaps the video element ${JSON.stringify(videoRect)}, so a click on one could land on the other.`,
        ).toBe(true);
    });

    test("selecting the video element, after the speech bubble, does not play its video; its Play button does", async ({
        page,
    }) => {
        test.setTimeout(120000);
        await startCountingVideoPlays(page);
        expect(
            await getVideoPlayState(page),
            "test setup: the video should not be playing yet",
        ).toEqual({ plays: 0, paused: true });

        // Step 4: select the video element. BL-14015 played the video when it was selected after
        // another element, so alternate between the two, twice. A person selects the element by
        // clicking on the video, away from the Play button that shows in its middle on hover: a
        // click on that button is meant to play it, as the end of this test checks.
        for (let round = 1; round <= 2; round++) {
            await selectCanvasElement(page, bubble);
            const box = await getRect(
                canvasElement(page, video),
                "the video element",
            );
            // THE ACTION UNDER TEST
            await realClickAt(
                page,
                box.x + box.width / 4,
                box.y + box.height / 4,
            );
            await expectCanvasElementSelected(
                canvasElement(page, video),
                `Clicking the video element (round ${round}) did not select it.`,
            );
            await waitForCanvasElementToolbar(page);
            // Verify that it does not start playing.
            expect(
                await getVideoPlayState(page),
                `Selecting the video element (round ${round}) played its video.`,
            ).toEqual({ plays: 0, paused: true });
        }

        // The check above would pass just as well if a play went uncounted, so show that a play is
        // counted: the Play button in the middle of the video, which shows while the mouse is over
        // it, plays the video.
        const playButton = videoBox(page).locator(".bloom-videoPlayIcon");
        const box = await getRect(videoBox(page), "the video box");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await realClick(playButton);
        await expect
            .poll(
                () =>
                    editablePageFrame(page).evaluate(() => {
                        const w = window as unknown as IPlayCounts;
                        return {
                            plays: w.tc735Plays,
                            started: w.tc735PlaysStarted,
                            error: w.tc735PlayError,
                        };
                    }),
                {
                    timeout: 15000,
                    message:
                        "Clicking the video's Play button never played it, so this test cannot " +
                        "tell whether selecting the element plays it.",
                },
            )
            .toEqual({ plays: 1, started: 1, error: "" });
    });
});
