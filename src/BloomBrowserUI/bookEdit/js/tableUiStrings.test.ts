import { describe, it } from "vitest";
import { ALL_TABLE_UI_STRINGS } from "bloom-table";
import { expectXlfMatches } from "../../utils/xlfTestHelper";

// Checks bloom-table's menu strings against Bloom's English XLF; xlfTestHelper.ts says why.

describe("bloom-table UI strings", () => {
    it("each has an English XLF entry with the library's English", () => {
        expectXlfMatches(ALL_TABLE_UI_STRINGS, "bloom-table", 50);
    });
});
