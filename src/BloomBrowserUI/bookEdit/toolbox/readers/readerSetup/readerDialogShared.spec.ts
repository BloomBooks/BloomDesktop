import { describe, it, expect } from "vitest";
import {
    languageTextBoxHeight,
    letterButtonSide,
    letterGridColumns,
} from "./readerDialogShared";

// How the Set Up Stages dialog makes room for the language's letters and words when the
// language has a "Font size when displayed in tools" (BL-17243). The sizes themselves are
// checked in the running dialog by decodable-reader-setup-tool-font-size.spec.ts.
describe("letterGridColumns", () => {
    it("keeps seven columns of 46px buttons on Auto", () => {
        expect(letterGridColumns({ name: "Andika", toolSizeInPoints: 0 })).toBe(
            "repeat(7, 46px)",
        );
    });

    it("fits as many columns of the larger buttons as the grid has room for", () => {
        expect(
            letterGridColumns({ name: "Andika", toolSizeInPoints: 26 }),
        ).toBe("repeat(auto-fill, 61px)");
    });
});

describe("letterButtonSide", () => {
    it("keeps the 46px button on Auto and for a size that fits in it", () => {
        expect(letterButtonSide({ name: "Andika", toolSizeInPoints: 0 })).toBe(
            46,
        );
        expect(letterButtonSide({ name: "Andika", toolSizeInPoints: 14 })).toBe(
            46,
        );
    });

    it("grows the button for a letter too large for 46px", () => {
        // 26pt is 34.67px, which needs a 61px button to keep 14pt-in-46px's margin.
        expect(letterButtonSide({ name: "Andika", toolSizeInPoints: 26 })).toBe(
            61,
        );
    });
});

describe("languageTextBoxHeight", () => {
    it("keeps the box's own height on Auto", () => {
        expect(
            languageTextBoxHeight(
                { name: "Andika", toolSizeInPoints: 0 },
                "35px",
                1,
            ),
        ).toBe("35px");
    });

    it("makes room for the lines at the language's size otherwise", () => {
        expect(
            languageTextBoxHeight(
                { name: "Andika", toolSizeInPoints: 26 },
                "55px",
                2,
            ),
        ).toBe("calc(2.6em + 18px)");
    });
});
