// Where the letters of a text box are drawn, line by line, and what could cut them off.
//
// The box that the browser gives a run of text is as tall as the font lets any letter be, which for
// Andika is well above and below the letters of most words. A descender cut off by a box that is a
// little too short (BL-7929: the "g" of "going" and the "y" of "baby" clipped in a speech bubble)
// can lie inside that run's box and still be out of sight. So this works out the ink of each line
// from the font's own measurements of that line's letters, as getPreviewChoices does for an answer
// button, and finds every element around the text that clips what overflows it.
//
// It reads a box in the Edit tab's page and a box in Bloom Player's preview the same way, so a test
// can compare the line breaks of the two.

import type { Locator } from "@playwright/test";
import type { IRect } from "./geometry";

/** One line of a text box, as the reader sees it. */
export interface IInkLine {
    /** The words of the line, joined by single spaces. */
    text: string;
    /** Where the line's letters are drawn: from the top of its tallest letter to the bottom of its lowest descender. */
    ink: IRect;
    /** How far the line's letters fall below its baseline, in the page's pixels; more than 0 when it has a descender. */
    descent: number;
}

/** Where the letters of a text box are drawn, and what is around them. */
export interface ITextInk {
    lines: IInkLine[];
    /**
     * The part of the page in which the box's text can show: where every element around the text
     * whose overflow is not visible overlaps. The page's whole width and height when none clips.
     */
    clip: IRect;
    /** The elements whose overflow sets `clip`, innermost first, as tag and classes. */
    clippedBy: string[];
    /** The canvas element (speech bubble, text block) that holds the box. */
    bubble: IRect;
    /** How wide the box's text may run before it wraps, in the page's pixels. */
    contentWidth: number;
}

/**
 * Where the letters of `box`, a `.bloom-editable` inside a canvas element, are drawn, line by line,
 * and what could clip them. Waits for the document's fonts first, since a line measured in a
 * fallback font would break and fall differently.
 */
export async function getTextInk(box: Locator): Promise<ITextInk> {
    return box.evaluate(async (element) => {
        const doc = element.ownerDocument;
        await doc.fonts.ready;
        const toRect = (r: DOMRect) => ({
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        });

        // Every word of the box, with the box the browser gives it. Bloom lets a word that is
        // wider than its box wrap anywhere (overflow-wrap), and the range of such a word has a
        // rect on each line. Then each piece of the word counts as a word of its own, so that
        // each line's letters are measured and the split shows in the line's text.
        const words: { word: string; rect: DOMRect; node: Text }[] = [];
        const rangeOf = (text: Text, start: number, end: number) => {
            const range = doc.createRange();
            range.setStart(text, start);
            range.setEnd(text, end);
            return range;
        };
        const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node as Text;
            for (const match of text.data.matchAll(/\S+/g)) {
                const start = match.index!;
                const rects = Array.from(
                    rangeOf(
                        text,
                        start,
                        start + match[0].length,
                    ).getClientRects(),
                ).filter((r) => r.width > 0);
                if (rects.length === 1) {
                    words.push({ word: match[0], rect: rects[0], node: text });
                    continue;
                }
                // Split the word where its letters move down to the next line.
                let pieceStart = start;
                let pieceRect: DOMRect | undefined;
                for (let i = start; i < start + match[0].length; i++) {
                    const letter = rangeOf(
                        text,
                        i,
                        i + 1,
                    ).getBoundingClientRect();
                    if (
                        pieceRect &&
                        letter.top >= pieceRect.top + pieceRect.height / 2
                    ) {
                        words.push({
                            word: text.data.slice(pieceStart, i),
                            rect: pieceRect,
                            node: text,
                        });
                        pieceStart = i;
                        pieceRect = undefined;
                    }
                    pieceRect = pieceRect
                        ? new DOMRect(
                              pieceRect.left,
                              Math.min(pieceRect.top, letter.top),
                              letter.right - pieceRect.left,
                              Math.max(pieceRect.height, letter.height),
                          )
                        : letter;
                }
                if (pieceRect)
                    words.push({
                        word: text.data.slice(
                            pieceStart,
                            start + match[0].length,
                        ),
                        rect: pieceRect,
                        node: text,
                    });
            }
        }

        // A word starts a new line when it sits lower than the line so far by more than half a
        // line.
        const lineGroups: (typeof words)[] = [];
        for (const word of words) {
            const current = lineGroups[lineGroups.length - 1];
            if (
                current &&
                word.rect.top < current[0].rect.top + current[0].rect.height / 2
            )
                current.push(word);
            else lineGroups.push([word]);
        }

        const measurer = doc.createElement("canvas").getContext("2d")!;
        const lines = lineGroups.map((group) => {
            const text = group.map((w) => w.word).join(" ");
            const left = Math.min(...group.map((w) => w.rect.left));
            const right = Math.max(...group.map((w) => w.rect.right));
            const top = Math.min(...group.map((w) => w.rect.top));
            const height = Math.max(...group.map((w) => w.rect.height));
            const style = getComputedStyle(group[0].node.parentElement!);
            measurer.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const metrics = measurer.measureText(text);
            // The font's measurements are in its own pixels, and the page may be drawn at a
            // scale (Bloom's zoom, Bloom Player's fit to the window), so they are scaled by how
            // tall the browser drew the run.
            const scale =
                height /
                (metrics.fontBoundingBoxAscent +
                    metrics.fontBoundingBoxDescent);
            const baseline = top + metrics.fontBoundingBoxAscent * scale;
            return {
                text,
                ink: {
                    x: left,
                    y: baseline - metrics.actualBoundingBoxAscent * scale,
                    width: right - left,
                    height:
                        (metrics.actualBoundingBoxAscent +
                            metrics.actualBoundingBoxDescent) *
                        scale,
                },
                descent: metrics.actualBoundingBoxDescent * scale,
            };
        });

        const view = doc.defaultView!;
        let clip = {
            left: 0,
            top: 0,
            right: view.innerWidth,
            bottom: view.innerHeight,
        };
        const clippedBy: string[] = [];
        for (
            let around: Element | null = element;
            around && around !== doc.documentElement;
            around = around.parentElement
        ) {
            const style = getComputedStyle(around);
            if (style.overflowX === "visible" && style.overflowY === "visible")
                continue;
            const r = around.getBoundingClientRect();
            clip = {
                left: Math.max(clip.left, r.left),
                top: Math.max(clip.top, r.top),
                right: Math.min(clip.right, r.right),
                bottom: Math.min(clip.bottom, r.bottom),
            };
            clippedBy.push(
                `${around.tagName.toLowerCase()}.${Array.from(around.classList).join(".")}`,
            );
        }

        const bubble = element.closest(".bloom-canvas-element");
        if (!bubble)
            throw new Error("The text box is not in a canvas element.");
        const boxStyle = getComputedStyle(element);
        const boxScale =
            element.getBoundingClientRect().width /
            (element as HTMLElement).offsetWidth;
        return {
            lines,
            clip: {
                x: clip.left,
                y: clip.top,
                width: clip.right - clip.left,
                height: clip.bottom - clip.top,
            },
            clippedBy,
            bubble: toRect(bubble.getBoundingClientRect()),
            contentWidth:
                (element.clientWidth -
                    parseFloat(boxStyle.paddingLeft) -
                    parseFloat(boxStyle.paddingRight)) *
                boxScale,
        };
    });
}
