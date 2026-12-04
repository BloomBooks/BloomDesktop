import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { makeControlsBar } from "./AbovePageControls";

// The bar of controls is fixed across the top of the page frame, and the page scrolls under it.
// These check that what the browser scrolls into view on its own stops below the bar. They need
// real scrolling and real key presses, so this runs in the "browser" vitest project, not jsdom.

const kBarHeightPx = 45;
const kLineHeightPx = 20;
// How far down the document the text box starts, so there is room to scroll it under the bar.
const kBoxTopPx = 600;
// Scrolled this far, the box's first line is under the bar and its third line is clear of it, as a
// person might leave it with the mouse wheel.
const kFirstLineUnderBarScrollY = kBoxTopPx - 10;

let host: HTMLElement;
let box: HTMLElement;
let bar: HTMLElement;
let barStyles: Element;

beforeEach(() => {
    host = document.createElement("div");
    host.id = "controlsBarTestHost";
    // Bloom's edit page leaves #labelAndLayoutPane above the page, and the bar takes its height.
    host.innerHTML = `
        <div id="labelAndLayoutPane" style="height: ${kBarHeightPx}px; margin: 0;"></div>
        <div style="height: ${kBoxTopPx - kBarHeightPx}px;"></div>
        <div class="bloom-editable" contenteditable="true" style="width: 300px; margin: 0;
            padding: 0; font: 16px Arial; line-height: ${kLineHeightPx}px;">${lines(6)}</div>
        <div style="height: 3000px;"></div>`;
    document.body.style.margin = "0";
    document.body.appendChild(host);
    box = host.querySelector<HTMLElement>(".bloom-editable")!;
    bar = document.createElement("div");
    bar.classList.add("above-page-control-container");
    makeControlsBar(bar);
    // makeControlsBar adds the bar's rules to the end of the head.
    barStyles = document.head.lastElementChild!;
});

afterEach(() => {
    bar.remove();
    barStyles.remove();
    host.remove();
    document.documentElement.style.scrollPaddingTop = "";
    document.body.style.removeProperty("margin");
    document.body.style.removeProperty("--bloom-controls-bar-height");
    document.body.style.removeProperty("--bloom-controls-bar-background");
    window.scrollTo(0, 0);
});

// `count` lines of text as paragraphs.
function lines(count: number): string {
    return Array.from(
        { length: count },
        (_, i) => `<p style="margin: 0">Line ${i + 1}</p>`,
    ).join("");
}

// Where the given line of the text box (1 for the first) is in the window, from its text.
function lineTop(lineNumber: number): number {
    const range = document.createRange();
    range.selectNodeContents(box.children[lineNumber - 1]);
    return range.getBoundingClientRect().top;
}

// Put the caret at the start of the given line of the text box, without scrolling.
function putCaretAtLine(lineNumber: number): void {
    box.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStart(box.children[lineNumber - 1].firstChild!, 0);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
}

describe("the bar of controls across the top of the page frame", () => {
    it("does not leave the line the caret moves to under it", async () => {
        window.scrollTo(0, kFirstLineUnderBarScrollY);
        // Sanity check: the first line is under the bar, the third is clear of it.
        expect(lineTop(1)).toBeLessThan(kBarHeightPx);
        expect(lineTop(3)).toBeGreaterThanOrEqual(kBarHeightPx);
        putCaretAtLine(3);

        await userEvent.keyboard("{ArrowUp}{ArrowUp}");

        // Sanity check: the caret really did move to the first line.
        expect(window.getSelection()!.anchorNode).toBe(
            box.children[0].firstChild,
        );
        expect(lineTop(1)).toBeGreaterThanOrEqual(kBarHeightPx);
    });

    it("does not leave an element scrolled into view under it", () => {
        window.scrollTo(0, kBoxTopPx + 500);
        // Sanity check: the box is above the window.
        expect(box.getBoundingClientRect().bottom).toBeLessThan(0);

        box.scrollIntoView();

        expect(box.getBoundingClientRect().top).toBe(kBarHeightPx);
    });

    it("does not leave part of an element given the focus under it", () => {
        window.scrollTo(0, kFirstLineUnderBarScrollY);
        // Sanity check: the top of the box is under the bar, the rest below it.
        expect(box.getBoundingClientRect().top).toBeLessThan(kBarHeightPx);
        expect(box.getBoundingClientRect().bottom).toBeGreaterThan(
            kBarHeightPx,
        );

        box.focus();

        expect(box.getBoundingClientRect().top).toBeGreaterThanOrEqual(
            kBarHeightPx,
        );
    });

    it("does not leave the line being typed in under it", async () => {
        window.scrollTo(0, kFirstLineUnderBarScrollY);
        // Sanity check: the first line is under the bar.
        expect(lineTop(1)).toBeLessThan(kBarHeightPx);
        putCaretAtLine(1);

        await userEvent.keyboard("x");

        // Sanity check: the typing went into the first line.
        expect(box.children[0].textContent).toBe("xLine 1");
        expect(lineTop(1)).toBeGreaterThanOrEqual(kBarHeightPx);
    });
});
