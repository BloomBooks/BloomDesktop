import { describe, expect, test } from "vitest";

import {
    getInitialBackgroundPickerColor,
    getPersistedCanvasColor,
} from "./canvasColorUtils";

describe("getPersistedCanvasColor", () => {
    test("keeps opaque colors unchanged", () => {
        expect(
            getPersistedCanvasColor({
                colors: ["#123456"],
                opacity: 1,
            }),
        ).toBe("#123456");
    });

    test("converts partial opacity to rgba for persistence", () => {
        expect(
            getPersistedCanvasColor({
                colors: ["#123456"],
                opacity: 0.25,
            }),
        ).toBe("rgba(18, 52, 86, 0.25)");
    });
});

describe("getInitialBackgroundPickerColor", () => {
    test("starts a fully transparent background at opaque black, without changing the current color", () => {
        const transparent = { colors: ["transparent"], opacity: 0 };

        const initial = getInitialBackgroundPickerColor(transparent);

        // Opacity runs from 0 to 1, so fully opaque is 1. The picker's sample shows the color
        // itself, so it must be a real color and not "transparent".
        expect(initial).toEqual({ colors: ["#000000"], opacity: 1 });
        expect(transparent).toEqual({ colors: ["transparent"], opacity: 0 });
    });

    test("keeps a background that is at least partly opaque as it is", () => {
        const partlyOpaque = { colors: ["#123456"], opacity: 0.4 };

        const initial = getInitialBackgroundPickerColor(partlyOpaque);

        expect(initial).toEqual({ colors: ["#123456"], opacity: 0.4 });
        expect(partlyOpaque.opacity).toBe(0.4);
    });
});
