import { describe, it, expect } from "vitest";
import { findBlunders } from "../typecheck.js";

const toleratedError =
    "bookEdit/js/foo.ts(3,5): error TS2339: Property 'bar' does not exist on type 'Foo'.";
const blunderError =
    "bookEdit/js/foo.ts(12,34): error TS2554: Expected 2 arguments, but got 1.";

describe("findBlunders", () => {
    it("returns null when the checker exits non-zero without printing any diagnostic", () => {
        const output =
            "'node_modules\\.bin\\tsgo.cmd' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n";
        expect(findBlunders(output, 1)).toBeNull();
    });

    it("returns null when the checker was killed and printed nothing", () => {
        expect(findBlunders("", null)).toBeNull();
    });

    it("passes a non-zero exit whose diagnostics are all of the tolerated kinds", () => {
        expect(findBlunders(toleratedError + "\n", 1)).toEqual([]);
    });

    it("passes a clean run", () => {
        expect(findBlunders("", 0)).toEqual([]);
    });

    it("reports the blunder-class diagnostics", () => {
        expect(
            findBlunders(toleratedError + "\r\n" + blunderError + "\r\n", 1),
        ).toEqual([
            {
                file: "bookEdit/js/foo.ts",
                line: "12",
                col: "34",
                code: "TS2554",
                message: "Expected 2 arguments, but got 1.",
            },
        ]);
    });
});
