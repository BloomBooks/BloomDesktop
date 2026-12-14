import { describe, expect, it, vi } from "vitest";

// When the toolbox loads, it asks the server once for the book's enabled tools and whether the
// book is a leveled and a decodable reader (toolbox/bookToolState). The reader tools' panels read
// that answer as soon as they render, so the toolbox must have it before it offers any tool.

// What the store said each time a tool was offered: "not known yet" if it was asked too early.
type Answer = boolean | "not known yet";
const offersSeen = vi.hoisted(
    () => [] as { toolId: string; leveled: Answer; decodable: Answer }[],
);

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    // The toolbox asks for its saved settings once every tool is offered; that is not this
    // test's business.
    get: vi.fn(),
    postString: vi.fn(),
    // In tests the real one drops any error from the reply's handler, so a failure there would
    // show only as a tool that was never offered.
    wrapAxios: <T>(call: Promise<T>) => call,
}));

vi.mock("./toolboxState", async (importOriginal) => {
    const original =
        (await importOriginal()) as typeof import("./toolboxState");
    const { isBookAReader } = await import("./readers/bookReaderKinds");
    return {
        ...original,
        offerTool: (toolId: string) => {
            const answer = (isForLeveled: boolean): Answer => {
                try {
                    return isBookAReader(isForLeveled);
                } catch {
                    return "not known yet";
                }
            };
            offersSeen.push({
                toolId,
                leveled: answer(true),
                decodable: answer(false),
            });
            original.offerTool(toolId);
        },
    };
});

import axios from "axios";
import { getTheOneToolbox, ITool, ToolBox } from "./toolbox";
import { isBookAReader } from "./readers/bookReaderKinds";
import { kSettingsToolId } from "./toolIds";

describe("Toolbox.initialize", () => {
    // The toolbox always offers the "More..." tool, and stops offering tools at one it does not
    // know.
    for (const id of ["pretend", kSettingsToolId])
        ToolBox.registerTool({
            id: () => id,
            isAlwaysEnabled: () => false,
        } as ITool);

    it.each([
        { leveled: true, decodable: false },
        { leveled: false, decodable: true },
    ])(
        "knows whether the book is a reader before it offers any tool ($leveled, $decodable)",
        async (kinds) => {
            offersSeen.length = 0;
            const getSpy = vi.spyOn(axios, "get").mockResolvedValue({
                data: {
                    enabledTools: ["pretend"],
                    isLeveledReader: kinds.leveled,
                    isDecodableReader: kinds.decodable,
                },
            });

            getTheOneToolbox().initialize();
            await vi.waitFor(() =>
                expect(offersSeen.map((o) => o.toolId)).toContain("pretend"),
            );

            expect(getSpy).toHaveBeenCalledWith(
                "/bloom/api/toolbox/bookToolState",
            );
            for (const offer of offersSeen) {
                expect(offer, `when ${offer.toolId} was offered`).toEqual({
                    toolId: offer.toolId,
                    ...kinds,
                });
            }
            expect(isBookAReader(true)).toBe(kinds.leveled);
            expect(isBookAReader(false)).toBe(kinds.decodable);
            getSpy.mockRestore();
        },
    );
});
