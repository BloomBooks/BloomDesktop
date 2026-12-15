import { describe, expect, it, vi } from "vitest";

// A tool restores from getSavedToolboxSettings() each time it starts running again, so a state
// that a tool saves has to be in those settings as well as in the book (BL-17486).

const posts = vi.hoisted(() => [] as { url: string; data: string }[]);

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    postString: (url: string, data: string) => {
        posts.push({ url, data });
        return Promise.resolve();
    },
}));

import { getSavedToolboxSettings, saveToolState } from "./toolboxSettings";

describe("saveToolState", () => {
    it("saves the state in the book and in the settings that tools restore from", () => {
        expect(
            getSavedToolboxSettings().leveledReaderState,
            "test setup: no level saved yet",
        ).toBeUndefined();

        saveToolState("leveledReader", "3");
        saveToolState("decodableReader", "stage:2;sort:alphabetic");

        expect(posts).toEqual([
            {
                url: "editView/saveToolboxSetting",
                data: "state\tleveledReader\t3",
            },
            {
                url: "editView/saveToolboxSetting",
                data: "state\tdecodableReader\tstage:2;sort:alphabetic",
            },
        ]);
        expect(getSavedToolboxSettings().leveledReaderState).toBe("3");
        expect(getSavedToolboxSettings().decodableReaderState).toBe(
            "stage:2;sort:alphabetic",
        );
    });
});
