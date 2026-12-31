import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    isLive: true,
    updateAbovePageControls: vi.fn(),
}));

// Partial, because modules this test loads indirectly (through bookGridView) read other exports.
vi.mock("./workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./workspaceFrames")>()),
    isLiveEditTabPage: () => mocks.isLive,
    getWorkspaceBundleExports: () => ({
        updateAbovePageControls: mocks.updateAbovePageControls,
    }),
}));

import { keepBarLinedUpWithPage } from "./pageEdgesForBar";

let page: HTMLElement;
// Where the page frame shows the page, from x = left to x = right.
let pagePlace = { left: 0, right: 0 };

beforeEach(() => {
    mocks.isLive = true;
    mocks.updateAbovePageControls.mockClear();
    window.innerWidth = 1000;
    pagePlace = { left: 150.4, right: 819.6 };
    document.body.innerHTML =
        '<div id="page-scaling-container"><div class="bloom-page"></div></div>';
    page = document.querySelector<HTMLElement>(".bloom-page")!;
    page.getBoundingClientRect = () =>
        ({
            left: pagePlace.left,
            right: pagePlace.right,
            width: pagePlace.right - pagePlace.left,
            top: 20,
            height: 400,
        }) as DOMRect;
    // jsdom has no ResizeObserver; the page is not resized in these tests.
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
        },
    );
});

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
});

describe("keepBarLinedUpWithPage", () => {
    it("tells the bar how far the page is from each side of the page frame", () => {
        keepBarLinedUpWithPage();

        expect(mocks.updateAbovePageControls).toHaveBeenCalledWith({
            pageLeftGap: 150,
            pageRightGap: 180,
            pageTop: 20,
            pageHeight: 400,
        });
    });

    it("tells the bar again when the window scrolls the page sideways", () => {
        keepBarLinedUpWithPage();
        mocks.updateAbovePageControls.mockClear();

        pagePlace = { left: 50, right: 720 };
        window.dispatchEvent(new Event("scroll"));

        expect(mocks.updateAbovePageControls).toHaveBeenCalledWith({
            pageLeftGap: 50,
            pageRightGap: 280,
            pageTop: 20,
            pageHeight: 400,
        });
    });

    it("tells the bar nothing from a page that is being replaced", () => {
        keepBarLinedUpWithPage();
        mocks.updateAbovePageControls.mockClear();
        mocks.isLive = false;

        window.dispatchEvent(new Event("scroll"));

        expect(mocks.updateAbovePageControls).not.toHaveBeenCalled();
    });
});
