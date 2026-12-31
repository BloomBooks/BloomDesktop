import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../utils/bloomApi")>()),
    get: vi.fn(),
    postJson: vi.fn(),
}));

import { get, postJson } from "../../utils/bloomApi";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { BloomPalette } from "./bloomPalette";
import { IColorInfo } from "./colorSwatch";
import {
    hideColorPickerDialog,
    showColorPickerDialog,
} from "./colorPickerDialog";

describe("colorPickerDialog", () => {
    afterEach(() => {
        act(() => hideColorPickerDialog());
        removeTestRoot();
        vi.clearAllMocks();
    });

    it("does not throw if hide is called before show", () => {
        expect(() => hideColorPickerDialog()).not.toThrow();
    });

    it("leaves the caller's color as it is when OK adds it to the palette", () => {
        // The Canvas tool passes its own background color object; a transparent one is not in
        // the Text Background palette, so OK adds it there.
        const callersColor: IColorInfo = {
            colors: ["transparent"],
            opacity: 0,
        };
        act(() =>
            showColorPickerDialog(
                {
                    localizedTitle: "Background Color",
                    transparency: true,
                    initialColor: callersColor,
                    palette: BloomPalette.TextBackground,
                    onChange: () => {},
                    onInputFocus: () => {},
                },
                getTestRoot(),
            ),
        );
        // A dialog that an earlier test closed can still be in the document while MUI
        // animates it away, so take the OK button of the newest one.
        const okButton = Array.from(
            document.querySelectorAll<HTMLElement>('[data-testid="dialog-ok"]'),
        ).at(-1);
        if (!okButton)
            throw new Error("The color picker dialog showed no OK button");

        act(() => okButton.click());

        // Sanity check: OK did add the color to the palette, in its persisted form.
        expect(postJson).toHaveBeenCalledWith(
            "settings/addCustomPaletteColor?palette=overlay-background",
            { colors: ["#000000"], opacity: 0 },
        );
        expect(callersColor).toEqual({ colors: ["transparent"], opacity: 0 });
    });

    it("offers just the caller's own colors, and OK adds to no palette", () => {
        act(() =>
            showColorPickerDialog(
                {
                    localizedTitle: "Text",
                    initialColor: { colors: ["#123456"], opacity: 1 },
                    palette: [
                        { colors: ["#000000"], opacity: 1 },
                        { colors: ["#0058cc"], opacity: 1 },
                    ],
                    onChange: () => {},
                    onInputFocus: () => {},
                },
                getTestRoot(),
            ),
        );
        const newest = (selector: string) =>
            Array.from(document.querySelectorAll<HTMLElement>(selector)).at(
                -1,
            )!;
        expect(newest(".swatch-row").children).toHaveLength(2);

        act(() => newest('[data-testid="dialog-ok"]').click());

        expect(get).not.toHaveBeenCalled();
        expect(postJson).not.toHaveBeenCalled();
    });
});
