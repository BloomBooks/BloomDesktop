// The Motion tool: its Preview, which plays the page's picture as it will move in a Motion Book,
// with the page's narration, in the page being edited (motionTool.tsx toggleMotionPreviewPlaying).

import type { Frame, Page } from "@playwright/test";
import { expect } from "../fixtures/bloomTest";
import { editablePageFrame } from "./bookMaking";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The Motion tool's Preview button; it carries the class "playing" while a preview plays. */
const kPreviewButton = "#motion-preview";
/**
 * The class of the copy of the picture that a Motion preview moves (shared.ts animateStyleName).
 * The preview hides the page and shows this copy instead, so the copy's text is what a person sees.
 */
const kAnimationPreview = "bloom-animationPreview";

/**
 * Wait until the Motion tool has set up motion for the picture on the page being edited: it saves
 * the picture's start and end rectangles (data-initialrect, data-finalrect) on its bloom-canvas
 * when it opens on a page with a picture. Its Preview moves the picture between them.
 */
export async function waitForMotionOnPage(page: Page): Promise<void> {
    await expect(
        editablePageFrame(page).locator(
            ".bloom-canvas[data-initialrect][data-finalrect]",
        ),
        "The Motion tool never set up motion for the picture on this page (data-initialrect and data-finalrect on its bloom-canvas). It has to be open, and the page has to have a picture.",
    ).toHaveCount(1, { timeout: slowed(30000) });
}

/** One thing that one of the toolbox's media elements did during a Motion preview. */
export interface IMotionPreviewEvent {
    /** "play" when a recording started, "ended" when it played to its end, "error" when it failed. */
    event: string;
    /** The id of the recording: Bloom plays audio/<id>.wav or audio/<id>.mp3. */
    id: string;
    /** The text that the Talking Book highlight covered in the page, at that moment. */
    highlighted: string;
    /**
     * Whether all of that highlight was in the copy of the picture that the preview moves, rather
     * than in the hidden page.
     */
    highlightInAnimation: boolean;
}

/**
 * Press the Motion tool's Preview, on a page where motion is set up (see waitForMotionOnPage), wait
 * until the preview has finished, and return what each recording did while it played, in order.
 *
 * The Motion tool plays the narration through the toolbox's audio element (audioRecording.ts
 * getMediaPlayer), and highlights each recording's text in the page as it plays it, so each event
 * is noted with what the page highlighted at that moment. A media element's events do not bubble,
 * so they are caught on their way down, before the tool's own handlers move the highlight on.
 */
export async function playMotionPreview(
    page: Page,
): Promise<IMotionPreviewEvent[]> {
    const toolbox = toolboxFrame(page);
    await toolbox.evaluate((animationClass) => {
        const w = window as unknown as { e2eMotionPreview?: unknown[] };
        if (w.e2eMotionPreview) {
            w.e2eMotionPreview.length = 0;
            return;
        }
        const events: unknown[] = [];
        w.e2eMotionPreview = events;
        const readHighlight = () => {
            const pageFrame = parent.document.getElementById(
                "page",
            ) as HTMLIFrameElement;
            const pageWindow = pageFrame.contentWindow as
                | (Window & typeof globalThis)
                | null;
            const highlight = (
                pageWindow?.CSS as unknown as {
                    highlights?: Map<string, Iterable<AbstractRange>>;
                }
            )?.highlights?.get("bloom-audio-current");
            const ranges = highlight ? [...highlight] : [];
            const inAnimation = (node: Node) => {
                const element =
                    node.nodeType === Node.ELEMENT_NODE
                        ? (node as Element)
                        : node.parentElement;
                return !!element?.closest(`.${animationClass}`);
            };
            return {
                highlighted: ranges
                    .map((range) => {
                        const live = pageWindow!.document.createRange();
                        live.setStart(range.startContainer, range.startOffset);
                        live.setEnd(range.endContainer, range.endOffset);
                        return live.toString();
                    })
                    .join("")
                    .trim(),
                highlightInAnimation:
                    ranges.length > 0 &&
                    ranges.every(
                        (range) =>
                            inAnimation(range.startContainer) &&
                            inAnimation(range.endContainer),
                    ),
            };
        };
        for (const type of ["play", "ended", "error"])
            document.addEventListener(
                type,
                (e) => {
                    if (!(e.target instanceof HTMLMediaElement)) return;
                    const url = decodeURIComponent(
                        e.target.currentSrc || e.target.src || "",
                    );
                    const match =
                        /audio\/([^/?&]+)\.(?:wav|mp3)(?:[?&]|$)/.exec(url);
                    events.push({
                        event: type,
                        id: match ? match[1] : url,
                        ...readHighlight(),
                    });
                },
                true,
            );
    }, kAnimationPreview);

    const button = toolbox.locator(kPreviewButton);
    await button.waitFor({ state: "visible", timeout: slowed(30000) });
    await button.click();
    await expect(
        button,
        "The Motion tool's Preview never started playing.",
    ).toHaveClass(/\bplaying\b/, { timeout: slowed(30000) });
    // The tool stops the preview by itself a second after the page's narration would have ended
    // (calculateDuration), and takes "playing" off the button then.
    await expect(
        button,
        "The Motion tool's Preview never finished.",
    ).not.toHaveClass(/\bplaying\b/, { timeout: slowed(120000) });
    return toolbox.evaluate(
        () =>
            (window as unknown as { e2eMotionPreview: IMotionPreviewEvent[] })
                .e2eMotionPreview,
    );
}

/**
 * The selector of the copy of the picture that the Motion tool's Preview moves, in the page being
 * edited (motionTool.tsx toggleMotionPreviewPlaying puts it in a .bloom-animationPreview).
 */
export const kMotionToolMovingPicture = `.${kAnimationPreview} .bloom-canvas`;
/**
 * The selector of the copy of a page's picture that Bloom Player moves in a Motion Book (it puts the
 * copy in a .bloom-ui-animationWrapper, the first child of the page).
 */
export const kBloomPlayerMovingPicture =
    ".bloom-ui-animationWrapper .bloom-canvas";

/**
 * One thing noted by startNotingMotionTiming: the moving picture took a new place or size
 * ("move"), or a media element started a recording ("play"), played it to its end ("ended") or
 * failed to load it ("error").
 */
export interface IMotionTimingEvent {
    event: "move" | "play" | "ended" | "error";
    /**
     * When it happened, in milliseconds since 1970 (performance.timeOrigin + performance.now()), so
     * that times noted in different frames of Bloom can be compared.
     */
    at: number;
    /** The id of the .bloom-page that holds the moving picture; empty when none does. */
    pageId: string;
    /**
     * For "move", the picture's new CSS transform; for the others, the recording's id, which names
     * its file in audio/.
     */
    what: string;
    /**
     * For "move", the picture's end rectangle (its data-finalrect: left, top, width and height as
     * fractions of the picture), where the pan and zoom finishes.
     */
    finalRect?: string;
}

/**
 * Whether a "move" put the picture where its pan and zoom finishes: the place and size that
 * bloom-player's TransformBasedAnimator gives the picture at the end of its time, worked out from
 * the end rectangle as that class does. The animator stops on the last animation frame before its
 * time is up, where the ease has all but stopped, so 1% of the scale and half a percent of the
 * picture in each direction are allowed.
 */
export function isAtFinalPlace(move: IMotionTimingEvent): boolean {
    const rect = (move.finalRect ?? "").split(" ").map(parseFloat);
    const shown =
        /translate\((-?[\d.e-]+)%, (-?[\d.e-]+)%\) scale\(([\d.e-]+)\)/.exec(
            move.what,
        );
    if (rect.length !== 4 || rect.some((n) => isNaN(n) || n < 0) || !shown)
        return false;
    const [x, y, width, height] = rect;
    const scale = 1 / Math.min(width, height);
    const left = scale * 100 * (0.5 - (0.5 * width + x));
    const top = scale * 100 * (0.5 - (0.5 * height + y));
    const [shownLeft, shownTop, shownScale] = shown.slice(1).map(parseFloat);
    return (
        Math.abs(shownScale - scale) <= scale * 0.01 &&
        Math.abs(shownLeft - left) <= 0.5 &&
        Math.abs(shownTop - top) <= 0.5
    );
}

/**
 * Start noting, in `frame`'s document, when the picture that `movingPicture` selects takes each new
 * place and size, and when each recording starts and ends. Both the Motion tool and Bloom Player
 * move a picture by setting a new CSS transform on it each animation frame (bloom-player's
 * TransformBasedAnimator), so each change of that transform is one step of the pan and zoom. Called
 * again on the same frame, it empties the record. Read it with getMotionTiming.
 */
export async function startNotingMotionTiming(
    frame: Frame,
    movingPicture: string,
): Promise<void> {
    await frame.evaluate((selector) => {
        const w = window as unknown as { e2eMotionTiming?: unknown[] };
        if (w.e2eMotionTiming) {
            w.e2eMotionTiming.length = 0;
            return;
        }
        const events: unknown[] = [];
        w.e2eMotionTiming = events;
        const now = () => performance.timeOrigin + performance.now();
        const pageIdOf = (element: Element) =>
            element.closest(".bloom-page")?.id ?? "";
        const lastTransform = new WeakMap<Element, string>();
        new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                const element = mutation.target as HTMLElement;
                if (!element.matches?.(selector)) continue;
                const transform = element.style.transform;
                if (!transform || lastTransform.get(element) === transform)
                    continue;
                lastTransform.set(element, transform);
                events.push({
                    event: "move",
                    at: now(),
                    pageId: pageIdOf(element),
                    what: transform,
                    finalRect: element.getAttribute("data-finalrect") ?? "",
                });
            }
        }).observe(document, {
            attributes: true,
            attributeFilter: ["style"],
            subtree: true,
        });
        // A media element's events do not bubble, so they are caught on their way down.
        for (const type of ["play", "ended", "error"])
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target;
                    if (!(media instanceof HTMLMediaElement)) return;
                    // Bloom Player plays audio/<id>.mp3; the Talking Book tool asks Bloom for
                    // audio/<id>.wav through api/audio/wavFile?id=<that url>.
                    const url = decodeURIComponent(
                        media.currentSrc || media.src || "",
                    );
                    const match =
                        /audio\/([^/?&]+)\.(?:wav|mp3)(?:[?&]|$)/.exec(url);
                    events.push({
                        event: type,
                        at: now(),
                        pageId:
                            document.querySelector(
                                ".swiper-slide-active .bloom-page",
                            )?.id ?? "",
                        what: match ? match[1] : url,
                    });
                },
                true,
            );
    }, movingPicture);
}

/** What startNotingMotionTiming has noted in `frame` since it was last called there. */
export async function getMotionTiming(
    frame: Frame,
): Promise<IMotionTimingEvent[]> {
    return frame.evaluate(
        () =>
            (window as unknown as { e2eMotionTiming: IMotionTimingEvent[] })
                .e2eMotionTiming,
    );
}

/**
 * Check that a picture's pan and zoom lasted as long as its page's narration. `moves` are the
 * picture's "move" events, and `narration` the "play" and "ended" events of the page's recordings
 * (`recordingIds`), as startNotingMotionTiming notes them; `narrationSeconds` is what Bloom noted the
 * recordings add up to (their data-duration).
 *
 * The picture should move, without stopping on the way, for as long as the recordings last
 * together; still be moving when the last recording starts, so that it covers every sentence and
 * not only the first; stop by the time the last one ends; and stop at its end rectangle, so that a
 * pan and zoom too slow to finish, cut off when the narration ends, does not pass. The caller reads
 * `moves` once the motion has had time to finish (waitForMotionToFinish). The pan and zoom keeps its own time,
 * from when it starts: a gap while the next recording loads makes the narration end a little after
 * it (0.1 to 0.9 s on a fast machine), so the end of the motion is checked against the last
 * recording's start and end rather than for one moment. Half a second is allowed either way for the
 * animation frames' own timing. How long the recordings played, from each one's "play" to its
 * "ended", is given in the failure message but not checked: it includes any stall while a recording
 * loads.
 */
export function expectMotionToSpanNarration(
    moves: IMotionTimingEvent[],
    narration: IMotionTimingEvent[],
    recordingIds: string[],
    narrationSeconds: number,
    what: string,
): void {
    const tolerance = 0.5;
    const seconds = (ms: number) => Math.round(ms) / 1000;
    const spans = recordingIds.map((id) => {
        const play = narration.find((e) => e.event === "play" && e.what === id);
        const ended = narration.find(
            (e) =>
                e.event === "ended" && e.what === id && e.at >= (play?.at ?? 0),
        );
        return { id, play: play?.at, ended: ended?.at };
    });
    expect(
        spans
            .filter((s) => s.play === undefined || s.ended === undefined)
            .map((s) => s.id),
        `each of the page's recordings should play to its end in ${what}`,
    ).toEqual([]);
    expect(
        moves.length,
        `the picture should move, step by step, in ${what}`,
    ).toBeGreaterThan(20);
    const playedFor = seconds(
        spans.reduce((sum, s) => sum + (s.ended! - s.play!), 0),
    );
    const movedFor = seconds(moves[moves.length - 1].at - moves[0].at);
    const longestStop = Math.max(
        ...moves.slice(1).map((m, i) => seconds(m.at - moves[i].at)),
    );
    const lastMove = moves[moves.length - 1].at;
    const lastPlay = Math.max(...spans.map((s) => s.play!));
    const lastEnded = Math.max(...spans.map((s) => s.ended!));
    expect(
        {
            movedAsLongAsTheRecordingsLast:
                Math.abs(movedFor - narrationSeconds) <= tolerance,
            neverStoppedOnTheWay: longestStop <= tolerance,
            stillMovingWhenTheLastRecordingStarted: lastMove > lastPlay,
            stoppedByTheEndOfTheLastRecording:
                lastMove <= lastEnded + tolerance * 1000,
            finishedAtItsEndRectangle: isAtFinalPlace(moves[moves.length - 1]),
        },
        `in ${what}, the pan and zoom should last as long as the page's recordings together (Bloom noted ${narrationSeconds} s; they played for ${playedFor} s), and finish at its end rectangle (${moves[moves.length - 1].finalRect}): it moved for ${movedFor} s, stopped for at most ${longestStop} s on the way, stopped moving ${seconds(lastMove - lastPlay)} s after the last recording started and ${seconds(lastMove - lastEnded)} s after it ended, and stopped at ${moves[moves.length - 1].what}`,
    ).toEqual({
        movedAsLongAsTheRecordingsLast: true,
        neverStoppedOnTheWay: true,
        stillMovingWhenTheLastRecordingStarted: true,
        stoppedByTheEndOfTheLastRecording: true,
        finishedAtItsEndRectangle: true,
    });
}

/**
 * Wait until the picture on the page `pageId`, noted by startNotingMotionTiming in `frame`, has
 * reached its end rectangle (isAtFinalPlace), so that what is noted holds the whole pan and zoom.
 * Bloom Player finishes reading a page with no regard to its picture, which keeps moving on its own
 * time.
 */
export async function waitForMotionToFinish(
    frame: Frame,
    pageId: string,
): Promise<void> {
    await expect
        .poll(
            async () => {
                const moves = (await getMotionTiming(frame)).filter(
                    (e) => e.event === "move" && e.pageId === pageId,
                );
                return (
                    moves.length > 0 && isAtFinalPlace(moves[moves.length - 1])
                );
            },
            {
                timeout: slowed(30000),
                message: `The picture on page ${pageId} never reached the end rectangle of its pan and zoom.`,
            },
        )
        .toBe(true);
}

/**
 * When the first of a page's recordings (`recordingIds`, in reading order) started, and when the
 * last one ended, from the "play" and "ended" events that startNotingMotionTiming noted.
 */
export function narrationSpan(
    narration: IMotionTimingEvent[],
    recordingIds: string[],
): { start: number; end: number } {
    const start = narration.find(
        (e) => e.event === "play" && e.what === recordingIds[0],
    );
    const end = [...narration]
        .reverse()
        .find(
            (e) =>
                e.event === "ended" &&
                e.what === recordingIds[recordingIds.length - 1],
        );
    if (!start || !end)
        throw new Error(
            "The page's narration never started or never ended; the motion check should have said so.",
        );
    return { start: start.at, end: end.at };
}

/** Where a page's pan and zoom starts and ends, as the Motion tool saves them on its bloom-canvas. */
export interface IMotionRectangles {
    /** data-initialrect: left, top, width and height, as fractions of the picture. */
    start: string | null;
    /** data-finalrect, likewise. */
    end: string | null;
}

/** The rectangles that the page being edited has for its picture's motion. */
export async function getMotionRectangles(
    page: Page,
): Promise<IMotionRectangles> {
    return editablePageFrame(page)
        .locator(".bloom-canvas")
        .first()
        .evaluate((canvas) => ({
            start: canvas.getAttribute("data-initialrect"),
            end: canvas.getAttribute("data-finalrect"),
        }));
}

/**
 * Drag one of the Motion tool's rectangles on the page being edited by its numbered corner: "start"
 * is rectangle 1 and "end" is rectangle 2. `xFraction` and `yFraction` say how far, as fractions of
 * the picture's width and height. Waits until the tool has saved the rectangle's new place.
 */
export async function dragMotionRectangle(
    page: Page,
    which: "start" | "end",
    xFraction: number,
    yFraction: number,
): Promise<void> {
    const frame = editablePageFrame(page);
    const handle = frame.locator(
        `#${which === "start" ? "animationStart" : "animationEnd"} .bloom-dragHandleAnimation`,
    );
    await handle.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
    const box = await handle.boundingBox();
    const canvas = await frame.locator(".bloom-canvas").first().boundingBox();
    if (!box || !canvas)
        throw new Error(
            `The Motion tool's ${which} rectangle or its picture has no on-screen box.`,
        );
    const before = (await getMotionRectangles(page))[which];
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(
        x + canvas.width * xFraction,
        y + canvas.height * yFraction,
        { steps: 10 },
    );
    await page.mouse.up();
    await expect
        .poll(async () => (await getMotionRectangles(page))[which], {
            timeout: slowed(10000),
            message: `Dragging the Motion tool's ${which} rectangle never changed where the motion ${which}s.`,
        })
        .not.toBe(before);
}

// The two rectangles as the page shows them, the gestures that move and resize them, and what the
// Motion tool's Preview and the BloomPUB preview show of the picture, frame by frame, while they
// pan and zoom. A rectangle and a motion are both described as a region of the picture's canvas, in
// fractions of the canvas's width and height, which is also how Bloom saves them
// (data-initialrect and data-finalrect: "left top width height"). So a test can compare what it
// sees on the screen with what Bloom saved, and with what a preview showed, whatever the zoom.

/** A region of the picture's canvas, in fractions of the canvas's width and height. */
export interface IMotionRegion {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** Rectangle "1", where the motion starts, and rectangle "2", where it ends. */
export type MotionRectangle = "start" | "end";

const kRectangleIds: Record<MotionRectangle, string> = {
    start: "animationStart",
    end: "animationEnd",
};

const kSavedAttributes: Record<MotionRectangle, string> = {
    start: "data-initialrect",
    end: "data-finalrect",
};

/** How far apart two fractions of the canvas may be and still count as the same edge. */
export const kRegionTolerance = 0.02;

/** The two rectangles as the page shows them, and the two Bloom has saved on the canvas. */
export interface IShownMotionRectangles {
    shown: Record<MotionRectangle, IMotionRegion>;
    saved: Record<MotionRectangle, IMotionRegion | undefined>;
    /** The canvas's width divided by its height. */
    canvasAspectRatio: number;
}

/**
 * Read where the Motion tool's two rectangles are on the picture of the page being edited, and
 * what Bloom has saved for them. Throws when the tool is not showing its rectangles.
 */
export async function getShownMotionRectangles(
    page: Page,
): Promise<IShownMotionRectangles> {
    return editablePageFrame(page).evaluate(
        ({ ids, attributes }) => {
            const canvas = document.querySelector(
                ".bloom-canvas",
            ) as HTMLElement;
            const canvasBox = canvas.getBoundingClientRect();
            const shown = (id: string) => {
                const rect = document.getElementById(id);
                if (!rect)
                    throw new Error(
                        `The page has no #${id}, so the Motion tool is not showing its rectangles.`,
                    );
                const box = rect.getBoundingClientRect();
                return {
                    left: (box.left - canvasBox.left) / canvasBox.width,
                    top: (box.top - canvasBox.top) / canvasBox.height,
                    width: box.width / canvasBox.width,
                    height: box.height / canvasBox.height,
                };
            };
            const saved = (attribute: string) => {
                const value = canvas.getAttribute(attribute);
                if (!value) return undefined;
                const [left, top, width, height] = value
                    .split(" ")
                    .map(parseFloat);
                return { left, top, width, height };
            };
            return {
                shown: { start: shown(ids.start), end: shown(ids.end) },
                saved: {
                    start: saved(attributes.start),
                    end: saved(attributes.end),
                },
                canvasAspectRatio: canvasBox.width / canvasBox.height,
            };
        },
        { ids: kRectangleIds, attributes: kSavedAttributes },
    );
}

/** Wait until the Motion tool shows both of its rectangles on the page's picture. */
export async function waitForMotionRectangles(page: Page): Promise<void> {
    const frame = editablePageFrame(page);
    for (const id of Object.values(kRectangleIds))
        await frame
            .locator(`#${id}`)
            .waitFor({ state: "visible", timeout: slowed(30000) });
}

/** One gesture on a rectangle: drag its "1" or "2" label to move it, or its corner to resize it. */
export type MotionGesture = "move" | "resize";

/**
 * Move a rectangle by dragging its numbered label, or resize it by dragging its bottom right
 * corner, by `dx`, `dy` pixels of the screen, the way a person does. Waits until Bloom has saved
 * the rectangle's new place (the tool saves when the drag ends), and returns the rectangles before
 * and after.
 */
export async function moveOrResizeMotionRectangle(
    page: Page,
    rectangle: MotionRectangle,
    gesture: MotionGesture,
    dx: number,
    dy: number,
): Promise<{ before: IShownMotionRectangles; after: IShownMotionRectangles }> {
    const frame = editablePageFrame(page);
    const id = kRectangleIds[rectangle];
    // Both rectangles have a corner handle with the id "resizeHandle", so it is found by its class
    // inside the rectangle.
    const handle = frame.locator(
        gesture === "move"
            ? `#${id} > .bloom-dragHandleAnimation`
            : `#${id} > .ui-resizable-se`,
    );
    await handle.waitFor({ state: "visible", timeout: slowed(30000) });
    await handle.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
    const before = await getShownMotionRectangles(page);
    const box = await handle.boundingBox({ timeout: slowed(30000) });
    if (!box)
        throw new Error(
            `The ${gesture} handle of the ${rectangle} rectangle has no box on the screen.`,
        );
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    await page.mouse.up();
    await expect
        .poll(
            async () => {
                const saved = (await getShownMotionRectangles(page)).saved[
                    rectangle
                ];
                const old = before.saved[rectangle];
                if (!saved || !old) return 0;
                return (
                    Math.abs(saved.left - old.left) +
                    Math.abs(saved.top - old.top) +
                    Math.abs(saved.width - old.width) +
                    Math.abs(saved.height - old.height)
                );
            },
            {
                timeout: slowed(30000),
                message:
                    `Dragging the ${rectangle} rectangle's ${gesture} handle by ${dx},${dy} ` +
                    `did not change what Bloom saved for it.`,
            },
        )
        .toBeGreaterThan(kRegionTolerance);
    return { before, after: await getShownMotionRectangles(page) };
}

/** What a preview showed of the picture while it played: the region in view, frame by frame. */
export interface IMotionRecording {
    /** The region of the canvas in view in each frame that the motion moved, in order. */
    regions: IMotionRegion[];
}

// The in-page recorder. It runs in the document that plays the motion, and on every animation
// frame reads which part of the animated copy of the canvas shows through the window in front of
// it. That is what the reader sees, however the player moves and scales the copy to get there.
// It keeps only frames in which the copy has a transform, which is when the motion has started,
// and stops once the window is gone or the copy has stood still for a while after moving.
interface IRecorderWindow {
    __motionRecording?: {
        regions: IMotionRegion[];
        done: boolean;
    };
}

/**
 * Start recording what the motion in `frame` shows, before whatever starts it. `windowSelector`
 * finds the element that frames the motion (the player's overflow-hidden wrapper); the animated
 * copy of the canvas is its first child. Call waitForMotionRecording afterwards for the result.
 */
export async function startMotionRecording(
    frame: Frame,
    windowSelector: string,
): Promise<void> {
    await frame.evaluate((selector) => {
        const recording = { regions: [] as IMotionRegion[], done: false };
        (window as unknown as IRecorderWindow).__motionRecording = recording;
        let seen = false;
        let lastTransform = "";
        let stillFrames = 0;
        // Frames with no change after the motion has moved, before the recording ends. The motion
        // eases out, so its last frames change little but still change; a still stretch this long
        // only comes once it has stopped.
        const kStillFramesToEnd = 20;
        const sample = () => {
            const view = document.querySelector(selector) as HTMLElement | null;
            const copy = view?.firstElementChild as HTMLElement | null;
            if (!view || !copy) {
                if (seen) {
                    recording.done = true;
                    return;
                }
                requestAnimationFrame(sample);
                return;
            }
            const transform = copy.style.transform;
            if (transform) {
                seen = true;
                if (transform === lastTransform) {
                    stillFrames++;
                    if (stillFrames >= kStillFramesToEnd) {
                        recording.done = true;
                        return;
                    }
                } else {
                    stillFrames = 0;
                    lastTransform = transform;
                    const viewBox = view.getBoundingClientRect();
                    const copyBox = copy.getBoundingClientRect();
                    recording.regions.push({
                        left: (viewBox.left - copyBox.left) / copyBox.width,
                        top: (viewBox.top - copyBox.top) / copyBox.height,
                        width: viewBox.width / copyBox.width,
                        height: viewBox.height / copyBox.height,
                    });
                }
            }
            requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    }, windowSelector);
}

/**
 * Wait until bloom-player has taken in a turn of the device to landscape: it then gives every page
 * a page-size class ending in "Landscape", and it animates only a page that has one. A page shown
 * before that is shown upright, with no motion, even once the device has turned.
 */
export async function waitForPlayerToTurnSideways(
    player: Frame,
): Promise<void> {
    await expect
        .poll(
            async () =>
                player.evaluate(() => {
                    const pages = Array.from(
                        document.querySelectorAll(".bloom-page"),
                    );
                    return (
                        pages.length > 0 &&
                        pages.every((p) => /Landscape\b/.test(p.className))
                    );
                }),
            {
                timeout: slowed(30000),
                message:
                    "bloom-player never laid its pages out sideways after the device turned.",
            },
        )
        .toBe(true);
}

/** Wait until the recording startMotionRecording began has ended, and return it. */
export async function waitForMotionRecording(
    frame: Frame,
    what: string,
): Promise<IMotionRecording> {
    await expect
        .poll(
            async () =>
                frame.evaluate(
                    () =>
                        !!(window as unknown as IRecorderWindow)
                            .__motionRecording?.done,
                ),
            {
                timeout: slowed(60000),
                message: `${what} never played a motion that came to rest.`,
            },
        )
        .toBe(true);
    return frame.evaluate(() => ({
        regions: (window as unknown as IRecorderWindow).__motionRecording!
            .regions,
    }));
}

/** Describe a region for a failure message. */
export function describeRegion(region: IMotionRegion): string {
    const f = (n: number) => n.toFixed(3);
    return `left ${f(region.left)}, top ${f(region.top)}, width ${f(region.width)}, height ${f(region.height)}`;
}

/** Expect two regions to be the same, edge for edge, within kRegionTolerance (or `tolerance`). */
export function expectSameRegion(
    actual: IMotionRegion,
    expected: IMotionRegion,
    what: string,
    tolerance = kRegionTolerance,
): void {
    const off = Math.max(
        Math.abs(actual.left - expected.left),
        Math.abs(actual.top - expected.top),
        Math.abs(actual.width - expected.width),
        Math.abs(actual.height - expected.height),
    );
    expect(
        off,
        `${what}: expected ${describeRegion(expected)}, got ${describeRegion(actual)}.`,
    ).toBeLessThanOrEqual(tolerance);
}

/**
 * Expect a recorded motion to have started on `from` and ended on `to`, passing through regions
 * between them on the way: what the reader sees pans and zooms from rectangle 1 to rectangle 2.
 */
export function expectMotionFromTo(
    recording: IMotionRecording,
    from: IMotionRegion,
    to: IMotionRegion,
    what: string,
): void {
    const regions = recording.regions;
    // A four-second motion is hundreds of frames; a handful would mean it jumped rather than moved.
    expect(
        regions.length,
        `${what} showed only ${regions.length} different frames, so it did not move smoothly.`,
    ).toBeGreaterThan(10);
    // The first frame we see can come a frame after the motion started, when it has moved a
    // little already; it eases in, so very little.
    expectSameRegion(regions[0], from, `${what}, its first frame`, 0.03);
    expectSameRegion(
        regions[regions.length - 1],
        to,
        `${what}, its last frame`,
        0.03,
    );
    // Every frame in between lies between the two, edge for edge, and each edge goes one way, not
    // back and forth: it never falls back from the furthest it has got towards rectangle 2 by
    // more than kRegionTolerance, which leaves room for the jitter of BL-12494.
    const edges: (keyof IMotionRegion)[] = ["left", "top", "width", "height"];
    for (const edge of edges) {
        const direction = Math.sign(to[edge] - from[edge]);
        let furthest = regions[0][edge];
        for (const [index, region] of regions.entries()) {
            const low = Math.min(from[edge], to[edge]) - 0.03;
            const high = Math.max(from[edge], to[edge]) + 0.03;
            expect(
                region[edge] >= low && region[edge] <= high,
                `${what}, frame ${index}: its ${edge} ${region[edge].toFixed(3)} is not between ` +
                    `rectangle 1's and rectangle 2's (${from[edge].toFixed(3)}, ${to[edge].toFixed(3)}).`,
            ).toBe(true);
            if (direction === 0) continue;
            if ((region[edge] - furthest) * direction > 0)
                furthest = region[edge];
            expect(
                (furthest - region[edge]) * direction,
                `${what}, frame ${index}: its ${edge} ${region[edge].toFixed(3)} went back from ` +
                    `${furthest.toFixed(3)}, away from rectangle 2's (${to[edge].toFixed(3)}).`,
            ).toBeLessThanOrEqual(kRegionTolerance);
        }
    }
}
