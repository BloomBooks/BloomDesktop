import { describe, it, expect, vi } from "vitest";
import { ITool, stopToolPlayback, ToolBox } from "./toolbox";
import { offerTool, setExpandedTool } from "./toolboxState";

// A tool that records being asked to stop its playback. The toolbox needs nothing else of it here.
function makeTool(
    id: string,
): ITool & { stopPlayback: ReturnType<typeof vi.fn> } {
    return {
        id: () => id,
        stopPlayback: vi.fn(),
    } as unknown as ITool & { stopPlayback: ReturnType<typeof vi.fn> };
}

describe("stopToolPlayback", () => {
    it("stops the playback of the expanded tool only", () => {
        const expanded = makeTool("stopPlaybackTestExpanded");
        const other = makeTool("stopPlaybackTestOther");
        ToolBox.registerTool(expanded);
        ToolBox.registerTool(other);
        offerTool(expanded.id());
        offerTool(other.id());
        setExpandedTool(expanded.id());

        stopToolPlayback();

        expect(expanded.stopPlayback).toHaveBeenCalledTimes(1);
        expect(other.stopPlayback).not.toHaveBeenCalled();
    });
});
