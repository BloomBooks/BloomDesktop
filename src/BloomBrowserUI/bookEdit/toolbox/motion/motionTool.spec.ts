import $ from "jquery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    pageScale: 1,
    // Each call to getFeatureStatusAsync, so a test can choose when it answers.
    featureStatusReplies: [] as Array<(status: { enabled: boolean }) => void>,
    // The onFinished that the preview gave each narration player's listenAsync.
    narrationFinished: [] as Array<(() => void) | undefined>,
    playPageMusic: vi.fn(),
}));

vi.mock("../talkingBook/audioRecording", () => ({
    // Stands in for the Talking Book tool's player, which needs Bloom's audio API.
    default: class {
        /** Does nothing: there is no #player to set up. */
        public setupForListen() {}
        /** Notes the onFinished, so that a test can say when the narration finishes. */
        public listenAsync(
            _canvasToExclude?: HTMLElement,
            onFinished?: () => void,
        ) {
            mocks.narrationFinished.push(onFinished);
            return Promise.resolve();
        }
        /** Does nothing: nothing is playing. */
        public stopListen() {}
    },
}));

vi.mock("../music/musicToolControls", () => ({
    MusicToolControls: {
        playPageMusic: mocks.playPageMusic,
    },
}));

vi.mock("bloom-player", async (importOriginal) => ({
    ...(await importOriginal<typeof import("bloom-player")>()),
    // jsdom has no animation frames to move the picture with.
    TransformBasedAnimator: class {
        /** Does nothing. */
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
    EditableDivUtils: {
        getPageScale: () => mocks.pageScale,
        isInHiddenLanguageBlock: () => false,
    },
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
    getPageIFrame: () => ({ contentWindow: window }),
    isXmatterPage: () => false,
}));

import { MotionTool } from "./motionTool";
import { animateStyleName } from "../../../utils/shared";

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

// The canvas, with its picture, that each test's page starts with.
const kCanvasHtml =
    "<div class='bloom-canvas' data-initialrect='0 0 0.5 0.5' data-finalrect='0.25 0.25 0.5 0.5'><img src='picture.png'></div>";

// Puts bodyHtml in the document as the page, and makes a tool with its control for it.
function makeToolOnPage(bodyHtml: string): {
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
    document.body.innerHTML = bodyHtml;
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
        ({ tool, control } = makeToolOnPage(
            `<div class='bloom-page'>${kCanvasHtml}</div>`,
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

// The narration starts a little after the picture starts to move, while its first recording
// loads, so the Preview must not end on the picture's time alone (BL-17319).
describe("MotionTool's Preview", () => {
    let tool: MotionTool;
    let control: FakeMotionControl;
    // The page's two recordings last 1.5 s and 2 s, so the picture moves for 3.5 s, and the
    // Preview waits a second more after it.
    const kPictureMs = (1.5 + 2 + 1) * 1000;

    beforeEach(async () => {
        window.scrollTo = () => {};
        mocks.narrationFinished.length = 0;
        mocks.playPageMusic.mockClear();
        ({ tool, control } = makeToolOnPage(
            `<div class='bloom-page'>${kCanvasHtml}<div class='bloom-translationGroup'><div class='bloom-editable'><p><span class='audio-sentence' data-duration='1.5'>One.</span> <span class='audio-sentence' data-duration='2'>Two.</span></p></div></div></div><audio id='pzMusicPlayer'></audio>`,
        ));
        (document.getElementById("pzMusicPlayer") as HTMLMediaElement).pause =
            () => {};
        await newPageReadyAndWait(tool);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
        vi.useRealTimers();
        document.body.innerHTML = "";
    });

    function clickPreview() {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (tool as any).toggleMotionPreviewPlaying();
    }

    function previewIsShowing() {
        return document.querySelector("." + animateStyleName) !== null;
    }

    it("keeps playing after the picture's time until the narration has finished", () => {
        clickPreview();
        expect(control.state.playing, "test setup problem").toBe(true);
        expect(previewIsShowing(), "test setup problem").toBe(true);
        expect(mocks.narrationFinished.length).toBe(1);

        vi.advanceTimersByTime(kPictureMs + 100);
        expect(
            control.state.playing,
            "the narration has not finished yet, so the Preview should still be playing",
        ).toBe(true);
        expect(previewIsShowing()).toBe(true);

        mocks.narrationFinished[0]!();
        expect(control.state.playing).toBe(false);
        expect(previewIsShowing()).toBe(false);
    });

    it("ends at the picture's time when the narration finished before it", () => {
        clickPreview();
        vi.advanceTimersByTime(kPictureMs - 500);
        mocks.narrationFinished[0]!();
        expect(
            control.state.playing,
            "the picture is still moving, so the Preview should still be playing",
        ).toBe(true);

        vi.advanceTimersByTime(600);
        expect(control.state.playing).toBe(false);
        expect(previewIsShowing()).toBe(false);
    });

    it("ends at the picture's time when Voice is not ticked", () => {
        control.setState({ previewVoice: false });
        clickPreview();
        expect(mocks.narrationFinished.length).toBe(0);

        vi.advanceTimersByTime(kPictureMs + 100);
        expect(control.state.playing).toBe(false);
    });

    it("ends after all when the narration never says that it has finished", () => {
        clickPreview();
        vi.advanceTimersByTime(kPictureMs + 100);
        expect(control.state.playing, "test setup problem").toBe(true);

        vi.advanceTimersByTime(kPictureMs);
        expect(control.state.playing).toBe(false);
        expect(previewIsShowing()).toBe(false);
    });

    it("plays the page's music alone, beside its own one narration player", () => {
        clickPreview();

        expect(mocks.playPageMusic).toHaveBeenCalledTimes(1);
        expect(mocks.playPageMusic.mock.calls[0][0]).toBe(
            document.getElementById("pzMusicPlayer"),
        );
        expect(mocks.narrationFinished.length).toBe(1);
    });

    it("plays no music when Music is not ticked", () => {
        control.setState({ previewMusic: false });
        clickPreview();

        expect(mocks.playPageMusic).not.toHaveBeenCalled();
    });
});
