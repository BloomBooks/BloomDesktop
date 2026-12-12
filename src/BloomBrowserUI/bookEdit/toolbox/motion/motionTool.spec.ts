import $ from "jquery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    pageScale: 1,
    // Each call to getFeatureStatusAsync, so a test can choose when it answers.
    featureStatusReplies: [] as Array<(status: { enabled: boolean }) => void>,
    // Each time something started reading the page's narration aloud.
    narrationStarts: 0,
}));

vi.mock("../talkingBook/audioRecording", () => ({
    // The real one plays the page's recordings through the toolbox's #player.
    default: class {
        public setupForListen() {}
        public stopListen() {}
        public listenAsync(): Promise<void> {
            mocks.narrationStarts++;
            return Promise.resolve();
        }
    },
}));

vi.mock("bloom-player", async (importOriginal) => ({
    ...(await importOriginal<typeof import("bloom-player")>()),
    // The real one moves the picture every animation frame.
    TransformBasedAnimator: class {
        public startAnimation() {}
    },
}));

vi.mock("../../../react_components/featureStatus", () => ({
    getFeatureStatusAsync: () =>
        new Promise((resolve) => mocks.featureStatusReplies.push(resolve)),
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
    EditableDivUtils: { getPageScale: () => mocks.pageScale },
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
    getBloomPageElement: () => document.querySelector(".bloom-page"),
    getPageIFrame: () => ({
        src: "http://localhost/bloom/book/page.htm",
        contentWindow: { scrollX: 0, scrollY: 0, scrollTo: () => {} },
    }),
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
    /** Merges newState into the state at once (React would do it later). */
    public setState(newState: Partial<FakeMotionControl["state"]>) {
        this.state = { ...this.state, ...newState };
    }
}

// jsdom does no layout, so a test sets the canvas's size itself.
function setCanvasSize(width: number, height: number) {
    const canvas = document.querySelector(".bloom-canvas") as HTMLElement;
    Object.defineProperty(canvas, "offsetWidth", {
        configurable: true,
        value: width,
    });
    Object.defineProperty(canvas, "offsetHeight", {
        configurable: true,
        value: height,
    });
}

// Answers every question about the subscription that is waiting, saying Motion is allowed.
async function answerFeatureStatus() {
    mocks.featureStatusReplies
        .splice(0)
        .forEach((reply) => reply({ enabled: true }));
    await waitForRectangles();
}

// Waits until the answer about the subscription has let the tool make the rectangles.
async function waitForRectangles() {
    await vi.waitFor(() => {
        if (!document.getElementById("animationStart")) {
            throw new Error("the rectangles have not been made yet");
        }
    });
}

// The toolbox's first newPageReady() on a page; each test then makes the repeat call that
// useToolLifecycle makes kRepeatNewPageReadyDelayMs later.
async function newPageReadyAndWait(tool: MotionTool) {
    tool.newPageReady();
    await answerFeatureStatus();
}

const kCanvas =
    "<div class='bloom-canvas' data-initialrect='0 0 0.5 0.5' data-finalrect='0.25 0.25 0.5 0.5'><img src='picture.png'></div>";

// Puts pageHtml in the document, with a 400x300 canvas, and makes a tool on it with its control.
function makeTool(pageHtml: string): {
    tool: MotionTool;
    control: FakeMotionControl;
} {
    globalThis.ResizeObserver = class {
        /** Does nothing: these tests change the canvas size themselves. */
        public observe() {}
        /** Does nothing, as observe() does. */
        public disconnect() {}
    } as unknown as typeof ResizeObserver;
    mocks.pageScale = 1;
    mocks.featureStatusReplies.length = 0;
    mocks.narrationStarts = 0;
    document.body.innerHTML = pageHtml;
    setCanvasSize(400, 300);
    const tool = new MotionTool();
    const control = new FakeMotionControl();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (tool as any).setRootControl(control);
    return { tool, control };
}

describe("MotionTool.newPageReady", () => {
    let tool: MotionTool;
    let control: FakeMotionControl;

    beforeEach(() => {
        ({ tool, control } = makeTool(
            `<div class='bloom-page'>${kCanvas}</div>`,
        ));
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

    it("makes the rectangles only once when the subscription's answer comes after the repeat call", async () => {
        tool.newPageReady();
        tool.newPageReady();
        const replies = mocks.featureStatusReplies.splice(0);
        expect(replies.length).toBeGreaterThan(0);

        replies[0]({ enabled: true });
        await waitForRectangles();
        const startRect = document.getElementById("animationStart");
        // Any later answer arrives while the user may already be dragging.
        replies.slice(1).forEach((reply) => reply({ enabled: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(document.getElementById("animationStart")).toBe(startRect);
        expect(document.querySelectorAll(".bloom-animationRect").length).toBe(
            2,
        );
    });

    it("makes the rectangles again when they are no longer on the page", async () => {
        await newPageReadyAndWait(tool);
        document.getElementById("animationStart")!.remove();
        document.getElementById("animationEnd")!.remove();

        tool.newPageReady();

        expect(document.getElementById("animationStart")).not.toBeNull();
        expect(document.getElementById("animationEnd")).not.toBeNull();
    });

    it.each([
        ["the canvas has changed size", () => setCanvasSize(500, 300)],
        [
            "the page's zoom has changed",
            () => {
                mocks.pageScale = 1.5;
            },
        ],
    ])("makes the rectangles again when %s", async (_what, change) => {
        await newPageReadyAndWait(tool);
        const startRect = document.getElementById("animationStart");
        expect(startRect).not.toBeNull();

        change();
        tool.newPageReady();

        const newStartRect = document.getElementById("animationStart");
        expect(newStartRect).not.toBeNull();
        expect(newStartRect).not.toBe(startRect);
    });
});

describe("MotionTool's Preview of a page that starts music", () => {
    let tool: MotionTool;
    let control: FakeMotionControl;

    beforeEach(async () => {
        ({ tool, control } = makeTool(
            `<div class='bloom-page' data-backgroundaudio='song.mp3'>${kCanvas}</div><audio id='pzMusicPlayer'></audio>`,
        ));
        await newPageReadyAndWait(tool);
    });

    afterEach(() => {
        if (control.state.playing) {
            // Stops the preview, and the timeout that would stop it later.
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (tool as any).toggleMotionPreviewPlaying();
        }
        document.body.innerHTML = "";
    });

    it("with Voice and Music ticked, plays the music and starts reading the narration once", () => {
        control.setState({ previewVoice: true, previewMusic: true });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (tool as any).toggleMotionPreviewPlaying();

        expect(control.state.playing).toBe(true);
        const music = document.getElementById(
            "pzMusicPlayer",
        ) as HTMLMediaElement;
        expect(
            music.getAttribute("src"),
            "the Preview should play the page's music",
        ).toContain("audio/song.mp3");
        expect(
            mocks.narrationStarts,
            "a second reading would start the first recording over",
        ).toBe(1);
    });
});
