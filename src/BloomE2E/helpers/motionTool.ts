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
