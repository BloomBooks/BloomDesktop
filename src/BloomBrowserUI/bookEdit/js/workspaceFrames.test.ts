import { afterEach, describe, expect, it } from "vitest";
import { numberPageClick } from "./workspaceFrames";

// numberPageClick keeps its count on the workspace's root window, which the page list and the All
// Pages grid (separate documents) both reach as their window.parent (BL-17258).
describe("numberPageClick", () => {
    const ownParent = Object.getOwnPropertyDescriptor(window, "parent");

    afterEach(() => {
        if (ownParent) Object.defineProperty(window, "parent", ownParent);
        else delete (window as { parent?: unknown }).parent;
    });

    // Make this document a frame of `root`, as the page list and the page frame are.
    function beAFrameOf(root: object): void {
        Object.defineProperty(window, "parent", {
            value: root,
            configurable: true,
        });
    }

    it("numbers clicks in the order they are made, in one session", () => {
        beAFrameOf({});

        const first = numberPageClick();
        const second = numberPageClick();
        const third = numberPageClick();

        expect([first.number, second.number, third.number]).toEqual([1, 2, 3]);
        expect(second.session).toBe(first.session);
        expect(third.session).toBe(first.session);
    });

    it("continues the count that another frame of the same root left there", () => {
        const root = {};
        beAFrameOf(root);
        const inThisFrame = numberPageClick();

        // What a click in the other frame (here, done to the root as that frame's call would)
        // leaves behind.
        const r = root as { bloomPageClickCount?: number };
        r.bloomPageClickCount = (r.bloomPageClickCount ?? 0) + 5;

        const next = numberPageClick();
        expect(next.number).toBe(inThisFrame.number + 6);
        expect(next.session).toBe(inThisFrame.session);
    });

    it("starts a new session with a reloaded root", () => {
        beAFrameOf({});
        const beforeReload = numberPageClick();
        numberPageClick();

        beAFrameOf({});
        const afterReload = numberPageClick();

        expect(afterReload.number).toBe(1);
        expect(afterReload.session).not.toBe(beforeReload.session);
    });
});
