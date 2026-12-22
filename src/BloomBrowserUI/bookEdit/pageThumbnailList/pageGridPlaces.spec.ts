import { describe, expect, it } from "vitest";
import { getGridPlace, getIndexAtGridPlace } from "./pageGridPlaces";

// Page 0 is the invisible page beside the front cover, and page 1 the front cover.
describe("the places of the pages in the page list", () => {
    it("puts the front cover at the right, and page after page from left to right", () => {
        expect(
            [0, 1, 2, 3, 4].map((index) => getGridPlace(index, false)),
        ).toEqual([
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
            { x: 1, y: 1 },
            { x: 0, y: 2 },
        ]);
    });

    it("puts the front cover of a right-to-left book at the left, and its pages from right to left", () => {
        expect(
            [0, 1, 2, 3, 4].map((index) => getGridPlace(index, true)),
        ).toEqual([
            { x: 1, y: 0 },
            { x: 0, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
            { x: 1, y: 2 },
        ]);
    });

    it.each([false, true])(
        "gives a page dropped on another's place that page's index (right to left: %s)",
        (isRightToLeft) => {
            const indexes = [0, 1, 2, 3, 4, 5, 6];
            expect(
                indexes.map((index) =>
                    getIndexAtGridPlace(
                        getGridPlace(index, isRightToLeft),
                        isRightToLeft,
                    ),
                ),
            ).toEqual(indexes);
        },
    );
});
