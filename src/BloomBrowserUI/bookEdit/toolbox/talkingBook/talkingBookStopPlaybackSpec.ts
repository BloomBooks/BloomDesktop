import { describe, it, expect, vi } from "vitest";

const recorder = vi.hoisted(() => ({
    stopPlaybackAsync: vi.fn(() => Promise.resolve()),
}));
vi.mock("./audioRecording", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./audioRecording")>()),
    getAudioRecorder: () => recorder,
}));

import TalkingBookTool from "./talkingBookTool";

describe("TalkingBookTool.stopPlayback", () => {
    it("stops whatever the Talking Book tool is playing", () => {
        new TalkingBookTool().stopPlayback();

        expect(recorder.stopPlaybackAsync).toHaveBeenCalledTimes(1);
    });
});
