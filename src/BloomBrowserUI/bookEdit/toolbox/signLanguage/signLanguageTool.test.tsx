import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderForInstance, unmountRoot } from "../../../utils/reactRender";
import { SignLanguageTool, SignLanguageToolControls } from "./signLanguageTool";

// The Sign Language tool asks for the camera when a sign language box is selected, and the camera
// answers some time later. A press of the record button is ignored until the camera's stream has
// arrived, so the button must not look ready to record before then (BL-17311).

/** A camera stream as far as the tool uses one: tracks that are live and can be stopped. */
function makeFakeCameraStream(): MediaStream {
    const track = { readyState: "live", stop: vi.fn() };
    return {
        getVideoTracks: () => [track],
        getAudioTracks: () => [],
    } as unknown as MediaStream;
}

let container: HTMLDivElement;
let controls: SignLanguageToolControls;
let answerCamera: ((stream: MediaStream) => void) | undefined;
const originalMediaDevices = Object.getOwnPropertyDescriptor(
    navigator,
    "mediaDevices",
);

/** The tool's record button, as rendered now. */
function recordButton(): HTMLButtonElement {
    const button = container.querySelector<HTMLButtonElement>(
        "#videoToggleRecording",
    );
    if (!button) {
        throw new Error("The Sign Language tool rendered no record button.");
    }
    return button;
}

describe("the Sign Language tool's record button", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        answerCamera = undefined;
        // The camera answers only when the test says so.
        Object.defineProperty(navigator, "mediaDevices", {
            configurable: true,
            value: {
                getUserMedia: () =>
                    new Promise<MediaStream>((resolve) => {
                        answerCamera = resolve;
                    }),
            },
        });
        container = document.createElement("div");
        document.body.appendChild(container);
        act(() => {
            controls = renderForInstance<SignLanguageToolControls>(
                <SignLanguageToolControls />,
                container,
            );
        });
    });

    afterEach(() => {
        act(() => {
            // Removes the keydown listener and countdown timer that pressing record adds;
            // unmounting alone leaves them behind.
            controls.leaveCurrentVideoContext();
            unmountRoot(container);
        });
        container.remove();
        if (originalMediaDevices) {
            Object.defineProperty(
                navigator,
                "mediaDevices",
                originalMediaDevices,
            );
        } else {
            delete (navigator as unknown as { mediaDevices?: unknown })
                .mediaDevices;
        }
        vi.useRealTimers();
    });

    /** Select a sign language box, as the tool does: turn the camera on and enable the tool. */
    function selectSignLanguageBox() {
        act(() => {
            controls.turnOnVideo();
            controls.setEnabledState(true);
        });
        expect(
            answerCamera,
            "test setup: the tool should have asked for the camera",
        ).toBeDefined();
    }

    /** Let the camera answer the tool's request with a stream. */
    async function answerWithCameraStream() {
        await act(async () => {
            answerCamera!(makeFakeCameraStream());
        });
    }

    it("does not look ready to record until the camera's stream has arrived", async () => {
        selectSignLanguageBox();

        expect(
            recordButton().className,
            "The record button looked ready to record before the camera answered, but a press then does nothing.",
        ).not.toMatch(/\benabled\b/);

        await answerWithCameraStream();

        expect(
            recordButton().className,
            "The record button did not look ready to record once the camera's stream arrived.",
        ).toMatch(/\benabled\b/);
    });

    it("starts the countdown when pressed once it looks ready", async () => {
        selectSignLanguageBox();
        await answerWithCameraStream();
        expect(
            recordButton().className,
            "test setup: the record button should look ready to record",
        ).toMatch(/\benabled\b/);
        expect(controls.state.stateClass).toBe("idle");

        act(() => {
            recordButton().dispatchEvent(
                new MouseEvent("click", { bubbles: true }),
            );
        });

        expect(
            controls.state.stateClass,
            "Pressing the record button that looked ready did not start the countdown.",
        ).toBe("countdown3");
    });

    it("stops looking ready when the camera is turned off", async () => {
        selectSignLanguageBox();
        await answerWithCameraStream();
        expect(
            recordButton().className,
            "test setup: the record button should look ready to record",
        ).toMatch(/\benabled\b/);

        act(() => {
            controls.turnOffVideo();
        });

        expect(
            recordButton().className,
            "The record button still looked ready to record after the camera was turned off.",
        ).not.toMatch(/\benabled\b/);
    });
});

// The Trim slider takes a video's trim from the `#t=start,end` fragment of its src. The slider
// writes it with one decimal place, but a book can hold whole seconds or a start alone, which
// Bloom's server has always read, so the tool must read them too.
describe("reading a video's trim from its src", () => {
    it.each([
        ["video/a.mp4#t=1.5,3.2", "video/a.mp4", "1.5", "3.2"],
        [
            "video/a.mp4?persist=true#t=2,4",
            "video/a.mp4?persist=true",
            "2.0",
            "4.0",
        ],
        ["video/a.mp4#t=2", "video/a.mp4", "2.0", "0.0"],
        ["video/a.mp4", "video/a.mp4", "0.0", "0.0"],
    ])("reads %s", (src, url, start, end) => {
        const timing = SignLanguageTool.parseVideoSrcAttribute(src);
        expect(timing.url).toBe(url);
        expect(timing.start).toBe(start);
        expect(timing.end).toBe(end);
    });
});
