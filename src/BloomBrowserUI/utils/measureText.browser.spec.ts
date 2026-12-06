import { afterEach, describe, it, expect } from "vitest";
import { MeasureText } from "./measureText";

// These need real layout and the canvas that MeasureText draws on, so they run in the
// "browser" vitest project, not jsdom. They assume Arial is installed.

let box: HTMLElement | undefined;

afterEach(() => {
    box?.remove();
    box = undefined;
});

// A box whose text wraps onto two lines: the first ends with a "g" near its end, and the
// last line ("this is short") has no letters that reach below the baseline.
function makeTwoLineBox(): HTMLElement {
    const element = document.createElement("div");
    element.style.fontFamily = "Arial";
    element.style.fontSize = "32px";
    element.style.lineHeight = "1";
    element.style.width = "560px";
    element.textContent =
        "this is a long line with a g near the end this is short";
    document.body.appendChild(element);
    return element;
}

// The text on the box's last line, as the browser broke the lines.
function lastLineOf(element: HTMLElement): string {
    const text = element.firstChild as Text;
    const range = document.createRange();
    let lastTop = -Infinity;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.height && rect.top > lastTop + 1) {
            lastTop = rect.top;
            start = i;
        }
    }
    return text.data.substring(start);
}

describe("MeasureText.getDescentMeasurementsOfBox", () => {
    // BL-14025: the descent is measured on the end of the box's whole text drawn as one line
    // as wide as the box, so a descender near the end of the second-last line is counted as
    // if it were on the last line.
    it("measures only the descenders of the text on the box's last line", () => {
        box = makeTwoLineBox();
        const lastLine = lastLineOf(box);
        expect(
            lastLine,
            "The text should wrap so the last line has no descenders, or this tests nothing.",
        ).not.toMatch(/[gjpqy]/);
        expect(
            box.getBoundingClientRect().height,
            "The text should wrap onto exactly two lines.",
        ).toBeCloseTo(64, 0);

        const lastLineAlone = MeasureText.getDescentMeasurements({
            ...MeasureText.getDescentMeasurementInputsOfBox(box),
            text: lastLine,
        });
        const wholeBox = MeasureText.getDescentMeasurementsOfBox(box);

        expect(wholeBox.actualDescent).toBe(lastLineAlone.actualDescent);
    });
});
