import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../utils/bloomApi")>()),
    get: vi.fn(),
    postJson: vi.fn(),
}));

import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { BloomPalette } from "./bloomPalette";
import { IColorInfo } from "./colorSwatch";
import {
    hideColorPickerDialog,
    IColorPickerDialogProps,
    showColorPickerDialog,
} from "./colorPickerDialog";

describe("colorPickerDialog", () => {
    afterEach(() => {
        act(() => hideColorPickerDialog());
        removeTestRoot();
    });

    it("does not throw if hide is called before show", () => {
        expect(() => hideColorPickerDialog()).not.toThrow();
    });

    /** Opens the dialog with `props`, presses Cancel, and returns what onChange received. */
    function cancelDialog(
        props: Partial<IColorPickerDialogProps>,
    ): IColorInfo[] {
        const changes: IColorInfo[] = [];
        act(() =>
            showColorPickerDialog(
                {
                    localizedTitle: "Background Color",
                    transparency: true,
                    initialColor: { colors: ["#000000"], opacity: 1 },
                    palette: BloomPalette.TextBackground,
                    onChange: (color) => changes.push(color),
                    onInputFocus: () => {},
                    ...props,
                },
                getTestRoot(),
            ),
        );
        // A dialog that an earlier test closed can still be in the document while MUI
        // animates it away, so take the Cancel button of the newest one.
        const cancelButton = Array.from(
            document.querySelectorAll<HTMLElement>(
                '[data-testid="dialog-cancel"]',
            ),
        ).at(-1);
        if (!cancelButton)
            throw new Error("The color picker dialog showed no Cancel button");
        act(() => cancelButton.click());
        return changes;
    }

    it("gives back colorOnCancel when Cancel is pressed", () => {
        const colorBeforeOpening = { colors: ["transparent"], opacity: 0 };

        const changes = cancelDialog({ colorOnCancel: colorBeforeOpening });

        expect(changes).toEqual([colorBeforeOpening]);
    });

    it("gives back initialColor when Cancel is pressed and there is no colorOnCancel", () => {
        const changes = cancelDialog({
            initialColor: { colors: ["#123456"], opacity: 0.5 },
        });

        expect(changes).toEqual([{ colors: ["#123456"], opacity: 0.5 }]);
    });
});
