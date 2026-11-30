import { describe, expect, it } from "vitest";
import { getDistanceToClearPageNumber, IRect } from "./pageNumberDodge";

function rect(left: number, top: number, width: number, height: number): IRect {
    return { left, top, right: left + width, bottom: top + height };
}

describe("getDistanceToClearPageNumber", () => {
    const button = rect(30, 500, 20, 20);

    it("moves a covered box just past the page number's right edge", () => {
        // a page number from x=25 to 58 overlapping the button's lower half
        const pageNumber = rect(25, 510, 33, 33);
        expect(getDistanceToClearPageNumber(button, pageNumber, 2)).toBe(
            58 + 2 - 30,
        );
    });

    it("moves a box that only partly overlaps the page number's left edge", () => {
        const pageNumber = rect(45, 505, 10, 22);
        expect(getDistanceToClearPageNumber(button, pageNumber, 2)).toBe(
            55 + 2 - 30,
        );
    });

    it("does not move a box with the page number below it", () => {
        const pageNumber = rect(25, 520, 10, 22); // starts where the button ends
        expect(getDistanceToClearPageNumber(button, pageNumber, 2)).toBe(0);
    });

    it("does not move a box with the page number to its right", () => {
        const pageNumber = rect(60, 505, 10, 22);
        expect(getDistanceToClearPageNumber(button, pageNumber, 2)).toBe(0);
    });

    it("does not move a box when the page shows no number", () => {
        expect(getDistanceToClearPageNumber(button, undefined, 2)).toBe(0);
    });

    it("does not move a box for a page number with no size", () => {
        const pageNumber = rect(35, 505, 0, 0);
        expect(getDistanceToClearPageNumber(button, pageNumber, 2)).toBe(0);
    });
});
