// The Motion tool: its Preview, which plays the page's picture as it will move in a Motion Book,
// with the page's narration, in the page being edited (motionTool.tsx toggleMotionPreviewPlaying).

import type { Page } from "@playwright/test";
import { expect } from "../fixtures/bloomTest";
import { editablePageFrame } from "./bookMaking";
import { toolboxFrame } from "./toolbox";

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
    ).toHaveCount(1, { timeout: 30000 });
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
    await button.waitFor({ state: "visible", timeout: 30000 });
    await button.click();
    await expect(
        button,
        "The Motion tool's Preview never started playing.",
    ).toHaveClass(/\bplaying\b/, { timeout: 30000 });
    // The tool stops the preview by itself a second after the page's narration would have ended
    // (calculateDuration), and takes "playing" off the button then.
    await expect(
        button,
        "The Motion tool's Preview never finished.",
    ).not.toHaveClass(/\bplaying\b/, { timeout: 120000 });
    return toolbox.evaluate(
        () =>
            (window as unknown as { e2eMotionPreview: IMotionPreviewEvent[] })
                .e2eMotionPreview,
    );
}
