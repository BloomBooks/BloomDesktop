import { afterEach, describe, it, expect, vi } from "vitest";
import { MusicToolAdaptor, MusicToolControls } from "./musicToolControls";

// The narration the preview plays along with the music. It is a private static of the controls.
type WithNarration = { narrationPlayer?: { stopListen: () => void } };

afterEach(() => {
    document.getElementById("musicPlayer")?.remove();
    (MusicToolControls as unknown as WithNarration).narrationPlayer = undefined;
});

describe("MusicToolControls.stopPreview", () => {
    it("stops both the music and the narration of a preview", () => {
        const player = document.createElement("audio");
        player.id = "musicPlayer";
        document.body.appendChild(player);
        // A pause of its own: vitest.setup.ts gives every media element one shared mock pause().
        const pause = vi.fn();
        player.pause = pause;
        const narration = { stopListen: vi.fn() };
        (MusicToolControls as unknown as WithNarration).narrationPlayer =
            narration;

        new MusicToolControls({}).stopPreview();

        expect(pause).toHaveBeenCalledTimes(1);
        expect(narration.stopListen).toHaveBeenCalledTimes(1);
        expect(
            (MusicToolControls as unknown as WithNarration).narrationPlayer,
            "a later preview starts its own narration",
        ).toBeUndefined();
    });
});

describe("MusicToolControls.stopPreview with no preview playing", () => {
    it("leaves the player alone", () => {
        const player = document.createElement("audio");
        player.id = "musicPlayer";
        document.body.appendChild(player);
        // A pause of its own: vitest.setup.ts gives every media element one shared mock pause().
        const pause = vi.fn();
        player.pause = pause;

        new MusicToolControls({}).stopPreview();

        expect(pause).not.toHaveBeenCalled();
    });
});

describe("MusicToolAdaptor.hideTool", () => {
    it("stops the whole preview, narration included", () => {
        const controls = new MusicToolControls({});
        const stopPreview = vi
            .spyOn(controls, "stopPreview")
            .mockImplementation(() => {});
        const tool = new MusicToolAdaptor();
        // The controls the toolbox would have rendered for the tool.
        (
            tool as unknown as { controlsElement: MusicToolControls }
        ).controlsElement = controls;

        tool.hideTool();

        expect(stopPreview).toHaveBeenCalledTimes(1);
    });
});
