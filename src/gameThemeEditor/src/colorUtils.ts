// Small color helpers for the editor's swatches: converting arbitrary CSS color strings
// ("white", "rgb(0,88,204)", "color-mix(…)", …) to hex, deduping swatches, and drawing transparency.

import { parseColorToRgba } from "./contrastUtils";

// CSS for a light/grey checkerboard, drawn behind a (possibly translucent) color so its
// transparency is visible. Put the real color in a layer on top of an element with this.
export const checkerboardBackground = `
    background-color: white;
    background-image:
        linear-gradient(45deg, #c8c8c8 25%, transparent 25%),
        linear-gradient(-45deg, #c8c8c8 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #c8c8c8 75%),
        linear-gradient(-45deg, transparent 75%, #c8c8c8 75%);
    background-size: 8px 8px;
    background-position: 0 0, 0 4px, 4px -4px, -4px 0;
`;

/** Canonical "#rrggbb" (opaque) or "#rrggbbaa" (translucent) form of any CSS color string. */
export const toCanonicalColor = (cssColor: string): string => {
    const [r, g, b, a] = parseColorToRgba(cssColor);
    const h2 = (n: number) => n.toString(16).padStart(2, "0");
    const base = `#${h2(r)}${h2(g)}${h2(b)}`;
    return a >= 1 ? base : base + h2(Math.round(a * 255));
};

// Two colors count as "the same to the eye" when every channel is within this many 0-255 steps
// and their alpha within a small fraction. Used only to avoid listing near-identical swatches
// twice; the values stored when a swatch is clicked are still the exact theme colors.
const kSwatchMergeTolerance = 12;
const kAlphaMergeTolerance = 0.06;

const colorsLookAlike = (a: string, b: string): boolean => {
    const [ar, ag, ab, aa] = parseColorToRgba(a);
    const [br, bg, bb, ba] = parseColorToRgba(b);
    return (
        Math.abs(ar - br) <= kSwatchMergeTolerance &&
        Math.abs(ag - bg) <= kSwatchMergeTolerance &&
        Math.abs(ab - bb) <= kSwatchMergeTolerance &&
        Math.abs(aa - ba) <= kAlphaMergeTolerance
    );
};

/**
 * Build the swatch palette for the picker: black, white, then each distinct color currently
 * used in the theme (passed in as CSS color strings). Near-identical colors are merged so the
 * user doesn't see what looks like the same color twice; the first occurrence wins, so the
 * representative is an exact theme color. Returns canonical "#rrggbb"/"#rrggbbaa" strings
 * (alpha preserved, so a translucent theme color stays translucent in the palette).
 */
export const buildThemeSwatches = (themeColors: string[]): string[] => {
    const result: string[] = [];
    const add = (cssColor: string) => {
        const canonical = toCanonicalColor(cssColor);
        if (!result.some((existing) => colorsLookAlike(existing, canonical)))
            result.push(canonical);
    };
    add("#000000");
    add("#ffffff");
    themeColors.forEach(add);
    return result;
};
