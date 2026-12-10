import { describe, expect, it } from "vitest";
import { getDistanceToClearPageNumber, IRect } from "./pageNumberDodge";

function rect(left: number, top: number, width: number, height: number): IRect {
    return { left, top, right: left + width, bottom: top + height };
}

describe("getDistanceToClearPageNumber", () => {
    const button = rect(30, 500, 20, 20);
    // By default the text box's right edge is far from everything here.
    const distanceFor = (pageNumber: IRect | undefined, rightLimit = 1000) =>
        getDistanceToClearPageNumber(button, pageNumber, 2, rightLimit);

    it("moves a covered box just past the page number's right edge", () => {
        // a page number from x=25 to 58 overlapping the button's lower half
        expect(distanceFor(rect(25, 510, 33, 33))).toBe(58 + 2 - 30);
    });

    it("moves a box that only partly overlaps the page number's left edge", () => {
        expect(distanceFor(rect(45, 505, 10, 22))).toBe(55 + 2 - 30);
    });

    it("does not move a box with the page number below it", () => {
        // starts where the button ends
        expect(distanceFor(rect(25, 520, 10, 22))).toBe(0);
    });

    it("does not move a box with the page number to its right", () => {
        expect(distanceFor(rect(60, 505, 10, 22))).toBe(0);
    });

    it("does not move a box when the page shows no number", () => {
        expect(distanceFor(undefined)).toBe(0);
    });

    it("does not move a box for a page number with no size", () => {
        expect(distanceFor(rect(35, 505, 0, 0))).toBe(0);
    });

    it("does not move a box out past the right limit, where it would be clipped", () => {
        // A narrow text box ending at x=80, with the number at its right: clearing the number
        // would put the box at x=82..102, outside the text box.
        const pageNumber = rect(45, 505, 35, 22);
        expect(
            distanceFor(pageNumber),
            "sanity check: with room, the box would move",
        ).toBe(80 + 2 - 30);
        expect(distanceFor(pageNumber, 80)).toBe(0);
    });
});
