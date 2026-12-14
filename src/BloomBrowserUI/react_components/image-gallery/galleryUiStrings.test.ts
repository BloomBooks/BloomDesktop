import { describe, it } from "vitest";
import { ALL_GALLERY_STRINGS } from "bloom-image-gallery";
import { expectXlfMatches } from "../../utils/xlfTestHelper";

// Checks the strings that bloom-image-gallery asks Bloom to translate each time the Image
// Chooser opens against Bloom's English XLF; xlfTestHelper.ts says why.

describe("bloom-image-gallery UI strings", () => {
    it("each has an English XLF entry with the library's English", () => {
        expectXlfMatches(ALL_GALLERY_STRINGS, "bloom-image-gallery", 20);
    });
});
