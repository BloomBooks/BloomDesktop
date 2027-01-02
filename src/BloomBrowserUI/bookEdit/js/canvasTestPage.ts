// A test page holding a bloom-canvas, for browser tests of canvas elements: Bloom's real
// stylesheets, real layout and comicaljs editing the canvas, as on Bloom's edit page. A test calls
// setUpCanvas, and its afterEach calls tearDownCanvas.
import { Comical } from "comicaljs";
import { kCanvasElementTestCss } from "./testPageCss";

export type Box = { left: number; top: number; width: number; height: number };

// The page the current test built, holding its own copy of the stylesheets.
let page: HTMLElement | undefined;

/**
 * A data-bubble attribute as Bubble.persistBubbleSpec writes it: JSON with backticks for quotes.
 * `order` makes the bubble a member of the family at its level.
 */
export function bubbleSpec(
    style: string,
    level: number,
    order?: number,
    tails: object[] = [],
): string {
    return JSON.stringify({
        version: "1.0",
        style,
        tails,
        level,
        order,
    }).replace(/"/g, "`");
}

/** A canvas element at `box` in the bloom-canvas, with the given data-bubble and content. */
export function canvasElement(
    id: string,
    box: Box,
    spec: string,
    contentHtml: string,
): string {
    return `<div id="${id}" class="bloom-canvas-element" data-bubble="${spec}"
        style="position: absolute; left: ${box.left}px; top: ${box.top}px;
        width: ${box.width}px; height: ${box.height}px;">${contentHtml}</div>`;
}

/**
 * Puts in the document a 400x300 page holding a bloom-canvas with the given canvas elements,
 * styled by Bloom's stylesheets, with comicaljs editing it. The canvas elements must come in the
 * order of their levels, as Bloom keeps them. Returns the page.
 */
export function setUpCanvas(canvasElementsHtml: string): HTMLElement {
    page = document.createElement("div");
    page.className = "bloom-page customPage";
    page.setAttribute(
        "style",
        "position: absolute; left: 0; top: 0; width: 400px; height: 300px;",
    );
    page.innerHTML = `<style>${kCanvasElementTestCss}</style>
        <div class="bloom-canvas" style="position: relative; width: 400px; height: 300px;">${canvasElementsHtml}</div>`;
    document.body.appendChild(page);
    Comical.startEditing([bloomCanvas()]);
    return page;
}

/** The bloom-canvas of the page that setUpCanvas built. */
export function bloomCanvas(): HTMLElement {
    return page!.getElementsByClassName("bloom-canvas")[0] as HTMLElement;
}

/** Stops comicaljs and takes away the page that setUpCanvas built, if there is one. */
export function tearDownCanvas(): void {
    if (page) {
        Comical.stopEditing();
        page.remove();
        page = undefined;
    }
}
