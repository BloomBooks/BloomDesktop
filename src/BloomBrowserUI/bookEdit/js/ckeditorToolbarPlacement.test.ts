import { describe, expect, it } from "vitest";
import {
    kGapBelowSelection,
    selectionToolbarTop,
} from "./ckeditorToolbarPlacement";

describe("selectionToolbarTop", () => {
    const barHeight = 42;
    const windowHeight = 573;
    // A box that runs on past the bottom of the window, as a page's main text box does.
    const tallBox = (top: number) => ({ top, bottom: top + 700 });
    const selectionBottom = (bottom: number) => () => bottom;

    it("leaves the toolbar where CKEditor put it when it is above the box", () => {
        // CKEditor put it above the box, with its bottom at the box's top.
        expect(
            selectionToolbarTop(
                58,
                barHeight,
                tallBox(100),
                selectionBottom(130),
                windowHeight,
            ),
        ).toBe(undefined);
    });

    it("moves a toolbar that is not above the box to just above the box when that is in view", () => {
        // CKEditor pinned it to the top of the window, over the box.
        expect(
            selectionToolbarTop(
                100,
                barHeight,
                tallBox(100),
                selectionBottom(130),
                windowHeight,
            ),
        ).toBe(100 - barHeight);
        // Just fits: the box's top is the toolbar's height below the top of the window.
        expect(
            selectionToolbarTop(
                42,
                barHeight,
                tallBox(42),
                selectionBottom(70),
                windowHeight,
            ),
        ).toBe(0);
        // CKEditor put it below a short box.
        expect(
            selectionToolbarTop(
                164,
                barHeight,
                { top: 100, bottom: 160 },
                selectionBottom(130),
                windowHeight,
            ),
        ).toBe(100 - barHeight);
    });

    it("puts a pinned toolbar below the selected text when just above the box is out of view", () => {
        // The page is scrolled so that the box starts at the top of the window, and CKEditor
        // pinned the toolbar there, over its first line.
        expect(
            selectionToolbarTop(
                0,
                barHeight,
                tallBox(0),
                selectionBottom(25),
                windowHeight,
            ),
        ).toBe(25 + kGapBelowSelection);
        // Only part of the room above the box is in view.
        expect(
            selectionToolbarTop(
                20,
                barHeight,
                tallBox(20),
                selectionBottom(44),
                windowHeight,
            ),
        ).toBe(44 + kGapBelowSelection);
    });

    it("leaves a toolbar that CKEditor put below the box there when just above the box is out of view", () => {
        // A short box at the top of the window: below it, the toolbar covers none of its text.
        expect(
            selectionToolbarTop(
                64,
                barHeight,
                { top: 0, bottom: 60 },
                selectionBottom(25),
                windowHeight,
            ),
        ).toBe(undefined);
    });

    it("leaves a pinned toolbar where it is when neither above the box nor below the selection is in view", () => {
        // The selection runs on below the bottom of the window.
        expect(
            selectionToolbarTop(
                0,
                barHeight,
                tallBox(0),
                selectionBottom(700),
                windowHeight,
            ),
        ).toBe(undefined);
        // The toolbar would only partly fit below the selection.
        expect(
            selectionToolbarTop(
                0,
                barHeight,
                tallBox(0),
                selectionBottom(
                    windowHeight - barHeight - kGapBelowSelection + 1,
                ),
                windowHeight,
            ),
        ).toBe(undefined);
    });

    it("reads the selection only when the toolbar cannot go above the box", () => {
        const neverRead = () => {
            throw new Error("the selection should not have been read");
        };
        expect(
            selectionToolbarTop(
                100,
                barHeight,
                tallBox(100),
                neverRead,
                windowHeight,
            ),
        ).toBe(100 - barHeight);
    });
});
