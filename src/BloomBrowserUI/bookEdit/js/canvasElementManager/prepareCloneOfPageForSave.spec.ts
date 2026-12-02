import { afterEach, describe, expect, it, vi } from "vitest";

const comicalMocks = vi.hoisted(() => ({
    exportSvgToCopiesOfParents: vi.fn(),
}));
vi.mock("comicaljs", () => ({
    Bubble: vi.fn(),
    Node: vi.fn(),
    Parser: vi.fn(),
    BubbleSpec: {},
    TailSpec: {},
    Comical: {
        setSelectorForBubblesWhichTailMidpointMayOverlap: vi.fn(),
        exportSvgToCopiesOfParents: comicalMocks.exportSvgToCopiesOfParents,
    },
}));

import { CanvasElementManager } from "./CanvasElementManager";

describe("CanvasElementManager.prepareCloneOfPageForSave", () => {
    // Only one may be made: it sets up the image undo manager, which refuses a second.
    const manager = new CanvasElementManager();

    afterEach(() => {
        document.body.innerHTML = "";
        comicalMocks.exportSvgToCopiesOfParents.mockClear();
    });

    // The Motion tool's Preview puts a copy of the page's bloom-canvas, class and all, in a
    // bloom-ui box at the top of the body, outside the .bloom-page (BL-17213). A save while that
    // copy is there must still pair each of the clone's bloom-canvases with its own on the live
    // page.
    it("ignores a bloom-canvas outside the live page", () => {
        document.body.innerHTML = `
            <div class="bloom-ui">
                <div><div class="bloom-canvas" id="previewCopy"></div></div>
            </div>
            <div class="bloom-page">
                <div class="bloom-canvas" id="liveCanvas"></div>
            </div>`;
        const livePage = document.getElementsByClassName(
            "bloom-page",
        )[0] as HTMLElement;
        expect(document.getElementsByClassName("bloom-canvas").length).toBe(2);
        const clonedPage = livePage.cloneNode(true) as HTMLElement;

        manager.prepareCloneOfPageForSave(livePage, clonedPage);

        expect(comicalMocks.exportSvgToCopiesOfParents).toHaveBeenCalledTimes(
            1,
        );
        const pairs = comicalMocks.exportSvgToCopiesOfParents.mock
            .calls[0][0] as [HTMLElement, HTMLElement][];
        expect(pairs.length).toBe(1);
        expect(pairs[0][0].id).toBe("liveCanvas");
        expect(pairs[0][1].id).toBe("liveCanvas");
        expect(pairs[0][1].closest(".bloom-page")).toBe(clonedPage);
    });

    it("still refuses a clone that is not a copy of the live page", () => {
        document.body.innerHTML = `
            <div class="bloom-page">
                <div class="bloom-canvas"></div>
                <div class="bloom-canvas"></div>
            </div>`;
        const livePage = document.getElementsByClassName(
            "bloom-page",
        )[0] as HTMLElement;
        const clonedPage = livePage.cloneNode(true) as HTMLElement;
        clonedPage.getElementsByClassName("bloom-canvas")[0].remove();

        expect(() =>
            manager.prepareCloneOfPageForSave(livePage, clonedPage),
        ).toThrow(/the clone has 1 bloom-canvases but the live page has 2/);
    });
});
