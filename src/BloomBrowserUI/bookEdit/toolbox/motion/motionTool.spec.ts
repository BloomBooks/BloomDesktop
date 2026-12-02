import $ from "jquery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../react_components/featureStatus", () => ({
    getFeatureStatusAsync: () => Promise.resolve({ enabled: true }),
}));

vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({
        // The real one also makes the element draggable and resizable inside the page's frame.
        makeElement: (html: string, parent: JQuery) => {
            const element = $(html);
            parent.append(element);
            return element;
        },
    }),
}));

vi.mock("../../js/editableDivUtils", () => ({
    EditableDivUtils: { getPageScale: () => 1 },
}));

vi.mock("../canvas/canvasElementPageBridge", () => ({
    getCanvasElementManager: () => undefined,
}));

vi.mock("../../js/bloomImages", () => ({
    DisableImageEditing: () => {},
    EnableImageEditing: () => {},
    getBackgroundImageFromBloomCanvas: (canvas: HTMLElement) =>
        canvas.querySelector("img"),
    isPlaceHolderImage: () => false,
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getPageIframeDocument: () => document,
    isXmatterPage: () => false,
}));

import { MotionTool } from "./motionTool";

// Stands in for the MotionControl that the toolbox mounts for the tool.
class FakeMotionControl {
    public state = {
        haveBloomCanvasButNoBgImage: false,
        motionChecked: false,
        motionPossible: true,
        previewVoice: true,
        previewMusic: true,
        playing: false,
    };
    public setState(newState: Partial<FakeMotionControl["state"]>) {
        this.state = { ...this.state, ...newState };
    }
}

// The toolbox's first newPageReady() on a page; each test then makes the repeat call that
// useToolLifecycle makes kRepeatNewPageReadyDelayMs later.
async function newPageReadyAndWait(tool: MotionTool) {
    tool.newPageReady();
    // The first call waits for the subscription's feature status before doing anything.
    await vi.waitFor(() => {
        if (!document.getElementById("animationStart")) {
            throw new Error("the rectangles have not been made yet");
        }
    });
}

describe("MotionTool.newPageReady", () => {
    let tool: MotionTool;
    let control: FakeMotionControl;

    beforeEach(() => {
        globalThis.ResizeObserver = class {
            public observe() {}
            public disconnect() {}
        } as unknown as typeof ResizeObserver;
        document.body.innerHTML =
            "<div class='bloom-page'><div class='bloom-canvas' data-initialrect='0 0 0.5 0.5' data-finalrect='0.25 0.25 0.5 0.5'><img src='picture.png'></div></div>";
        tool = new MotionTool();
        control = new FakeMotionControl();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (tool as any).setRootControl(control);
    });

    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("keeps the rectangles that the first call made, so a drag already started is not lost", async () => {
        await newPageReadyAndWait(tool);
        const startRect = document.getElementById("animationStart");
        const endRect = document.getElementById("animationEnd");
        expect(startRect).not.toBeNull();
        expect(endRect).not.toBeNull();

        tool.newPageReady();

        expect(document.getElementById("animationStart")).toBe(startRect);
        expect(document.getElementById("animationEnd")).toBe(endRect);
        expect(document.querySelectorAll(".bloom-animationRect").length).toBe(
            2,
        );
    });

    it("does not stop a preview that was started after the first call", async () => {
        await newPageReadyAndWait(tool);
        const toggle = vi
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            .spyOn(tool as any, "toggleMotionPreviewPlaying")
            // The real one needs the page's iframe, which this test has none of.
            .mockImplementation(() => {});
        control.setState({ playing: true });

        tool.newPageReady();

        expect(toggle).not.toHaveBeenCalled();
        expect(control.state.playing).toBe(true);
    });

    it("makes the rectangles again when they are no longer on the page", async () => {
        await newPageReadyAndWait(tool);
        document.getElementById("animationStart")!.remove();
        document.getElementById("animationEnd")!.remove();

        tool.newPageReady();

        expect(document.getElementById("animationStart")).not.toBeNull();
        expect(document.getElementById("animationEnd")).not.toBeNull();
    });
});
