import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// newPageReady() is called when the Game tool's page is ready, but the toolbox can finish loading
// before the page has its .bloom-page. Then newPageReady() must try again a little later rather
// than give up: the retry is what finally sets up the panel for the page (setActiveDragActivityTab
// bumps the panel's pageGeneration, which is what makes the theme chooser fill its menu).

const mocks = vi.hoisted(() => ({
    page: null as HTMLElement | null,
    setActiveDragActivityTab: vi.fn(),
    canvasElementManager: {
        removeDetachedTargets: vi.fn(),
        adjustCanvasElementOrdering: vi.fn(),
    },
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getBloomPageElement: () => mocks.page,
}));

vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({}),
    getToolboxBundleExports: () => ({
        setActiveDragActivityTab: mocks.setActiveDragActivityTab,
    }),
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => mocks.canvasElementManager,
}));

import { GameTool } from "./GameTool";

function makeGamePage(): HTMLElement {
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.id = "game-page-1";
    page.setAttribute("data-activity", "drag-letter-to-target");
    page.setAttribute("data-tool-id", "game");
    document.body.appendChild(page);
    return page;
}

describe("GameTool.newPageReady when the toolbox loads before the page", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = "";
        mocks.page = null;
        mocks.setActiveDragActivityTab.mockClear();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("tries again instead of throwing, and sets up the page once it exists", () => {
        const tool = new GameTool();
        const newPageReady = vi.spyOn(tool, "newPageReady");

        expect(
            mocks.page,
            "test setup: the page has no .bloom-page yet",
        ).toBeNull();
        expect(() => tool.newPageReady()).not.toThrow();
        expect(
            mocks.setActiveDragActivityTab,
            "with no page, nothing is set up yet",
        ).not.toHaveBeenCalled();

        // The page arrives before the retry fires.
        mocks.page = makeGamePage();
        vi.advanceTimersByTime(100);

        expect(newPageReady, "the retry ran").toHaveBeenCalledTimes(2);
        expect(
            mocks.setActiveDragActivityTab,
            "the retry set the new page up on the Start tab",
        ).toHaveBeenCalledWith(0);
    });

    it("keeps trying while the page is still missing", () => {
        const tool = new GameTool();
        const newPageReady = vi.spyOn(tool, "newPageReady");

        tool.newPageReady();
        vi.advanceTimersByTime(300);

        expect(
            newPageReady.mock.calls.length,
            "one call plus a retry every 100 ms",
        ).toBe(4);
        expect(mocks.setActiveDragActivityTab).not.toHaveBeenCalled();
    });
});
