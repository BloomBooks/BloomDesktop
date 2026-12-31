import { describe, expect, it, vi } from "vitest";

// Where the player goes needs nothing of the other frames.
vi.mock("./workspaceFrames", () => ({}));
vi.mock("../toolbox/canvas/canvasElementPageBridge", () => ({}));
vi.mock("../workspaceRoot", () => ({}));

import { getPlaceOfPlayer } from "./bookPlayer";

describe("the place of the player in the Edit tab", () => {
    it("is that of a page that is in view", () => {
        expect(
            getPlaceOfPlayer({
                pageLeftGap: 120,
                pageRightGap: 140,
                pageTop: 10,
                pageHeight: 400,
            }),
        ).toEqual({ left: 120, right: 140, top: 10, height: 400 });
    });

    it("stays inside the pane when the page is wider than it, so that the author can reach all of the game", () => {
        expect(
            getPlaceOfPlayer({
                pageLeftGap: 27,
                pageRightGap: -90,
                pageTop: 10,
                pageHeight: 400,
            }),
        ).toEqual({ left: 27, right: 0, top: 10, height: 400 });
        // The same page, scrolled to its right end.
        expect(
            getPlaceOfPlayer({
                pageLeftGap: -90,
                pageRightGap: 27,
                pageTop: 10,
                pageHeight: 400,
            }),
        ).toEqual({ left: 0, right: 27, top: 10, height: 400 });
    });
});
