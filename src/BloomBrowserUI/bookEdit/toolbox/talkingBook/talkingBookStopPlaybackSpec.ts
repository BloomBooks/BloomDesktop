import { beforeEach, describe, it, expect, vi } from "vitest";

const recorder = vi.hoisted(() => ({
    playing: false,
    isPlaying: vi.fn(),
    stopPlaybackAsync: vi.fn(() => Promise.resolve()),
}));
recorder.isPlaying.mockImplementation(() => recorder.playing);
vi.mock("./audioRecording", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./audioRecording")>()),
    getAudioRecorder: () => recorder,
}));

import TalkingBookTool from "./talkingBookTool";

beforeEach(() => {
    recorder.stopPlaybackAsync.mockClear();
});

describe("TalkingBookTool.stopPlayback", () => {
    it("stops whatever the Talking Book tool is playing", () => {
        recorder.playing = true;

        new TalkingBookTool().stopPlayback();

        expect(recorder.stopPlaybackAsync).toHaveBeenCalledTimes(1);
    });

    it("leaves an idle tool alone", () => {
        recorder.playing = false;

        new TalkingBookTool().stopPlayback();

        expect(recorder.stopPlaybackAsync).not.toHaveBeenCalled();
    });
});
