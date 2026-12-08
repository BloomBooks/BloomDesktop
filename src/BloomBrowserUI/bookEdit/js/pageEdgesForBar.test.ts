import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    isLive: true,
    updateAbovePageControls: vi.fn(),
}));

vi.mock("./workspaceFrames", () => ({
    isLiveEditTabPage: () => mocks.isLive,
    getWorkspaceBundleExports: () => ({
        updateAbovePageControls: mocks.updateAbovePageControls,
    }),
}));

import { reportPageEdgesToBar } from "./pageEdgesForBar";

// A page that the page frame shows from x = left to x = right.
function makePageAt(left: number, right: number): HTMLElement {
    const page = document.createElement("div");
    page.getBoundingClientRect = () =>
        ({ left, right, width: right - left }) as DOMRect;
    return page;
}

beforeEach(() => {
    mocks.isLive = true;
    mocks.updateAbovePageControls.mockClear();
    window.innerWidth = 1000;
});

describe("reportPageEdgesToBar", () => {
    it("tells the bar how far the page is from each side of the page frame", () => {
        reportPageEdgesToBar(makePageAt(150.4, 819.6));

        expect(mocks.updateAbovePageControls).toHaveBeenCalledWith({
            pageLeftGap: 150,
            pageRightGap: 180,
        });
    });

    it("tells the bar nothing from a page that is being replaced", () => {
        mocks.isLive = false;

        reportPageEdgesToBar(makePageAt(150, 820));

        expect(mocks.updateAbovePageControls).not.toHaveBeenCalled();
    });
});
