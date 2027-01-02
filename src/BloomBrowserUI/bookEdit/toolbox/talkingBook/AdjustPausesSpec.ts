import { describe, expect, it } from "vitest";
import { scaleSegmentsToDuration } from "./AdjustPauses";

describe("scaleSegmentsToDuration", () => {
    it("stretches guesses made against a nominal length of 1 to the decoded recording's length", () => {
        const guesses = [
            { start: 0, end: 0.25, text: "One." },
            { start: 0.25, end: 1, text: "Two three four." },
        ];
        expect(scaleSegmentsToDuration(guesses, 8)).toEqual([
            { start: 0, end: 2, text: "One." },
            { start: 2, end: 8, text: "Two three four." },
        ]);
    });

    it("shrinks guesses made against the length of an earlier, longer recording", () => {
        const guesses = [
            { start: 0, end: 3, text: "One." },
            { start: 3, end: 6, text: "Two." },
        ];
        expect(scaleSegmentsToDuration(guesses, 4)).toEqual([
            { start: 0, end: 2, text: "One." },
            { start: 2, end: 4, text: "Two." },
        ]);
    });

    it("returns no segments when it is given none", () => {
        expect(scaleSegmentsToDuration([], 4)).toEqual([]);
    });
});
