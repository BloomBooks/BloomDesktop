// Which colors of a game theme must differ enough from each other, and by how much. Bloom's Game Theme Editor
// (src/gameThemeEditor/src/ContrastChecker.tsx) and the Assistant's check-theme.mjs both use this, so that they never
// disagree. It is here, as plain JavaScript that imports nothing, because this folder goes to people as files that run
// in Node without a build.

/**
 * "text-*" checks use the WCAG text thresholds (large text gets the relaxed limits); "graphic" checks use the non-text
 * contrast threshold (WCAG 1.4.11, 3:1) for an element being distinguishable from the page behind it.
 * @typedef {"text-large" | "text-normal" | "graphic"} CheckKind
 *
 * A color as red, green and blue from 0 to 255, and alpha from 0 to 1.
 * @typedef {[number, number, number, number]} Rgba
 *
 * Each check compares a foreground color against the background it actually sits on.
 * @typedef {object} ThemeCheck
 * @property {string} label
 * @property {string} fg a CSS variable name
 * @property {string} bg a CSS variable name
 * @property {CheckKind} kind
 * @property {string} [border] Graphic button checks: the element's border color (a CSS variable name), drawn together
 * with the fill (fg). When set, the object is "visible on the page" if EITHER the border or the fill has enough contrast
 * with the page: a clear border separates the button from the page, and if the border is too faint the fill must do the
 * separating instead. So we don't flag a borderless-but-boldly-filled button (or a faint-fill-but-clearly-outlined one).
 * @property {"bar" | "button" | "box"} [shape] How the editor draws the sample of a graphic check, resembling the actual
 * object. A bar = the header band; a button = a button/draggable chip; a box = a checkbox.
 * @property {boolean} [outlined] graphic checks only: draw an outline rather than a fill, such as for an empty checkbox
 * @property {boolean} [dashed] graphic outlined checks: draw a dashed outline (e.g. the drop target)
 * @property {string} [sampleText] Text checks: the sample glyph drawn in the foreground color. Defaults to "Aa"; e.g. the
 * selected checkbox shows its check mark instead.
 * @property {boolean} [startsGroup] First check of a visual group: each group is drawn in its own rounded box (with a gap
 * before it), so a group's related rows read as one block. The first check overall also begins a group without this flag.
 */

const PAGE_BG = "--game-page-bg-color";

// One flat list of checks, ordered so that rows about the same thing sit together: each
// object's "visible on the page" check (its fill/border vs the page) is immediately followed
// by the matching "is its text legible" check (its text vs its own background). The page-wide
// text rows lead; the drop Target (which has no text) trails its draggable.
/** @type {ThemeCheck[]} */
export const themeChecks = [
    {
        label: "Text on page",
        fg: "--game-text-color",
        bg: PAGE_BG,
        kind: "text-large",
    },
    {
        label: "Page number",
        fg: "--game-page-number-color",
        bg: PAGE_BG,
        kind: "text-normal",
    },

    {
        label: "Header band",
        fg: "--game-header-bg-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "bar",
        startsGroup: true,
    },
    {
        label: "Header text",
        fg: "--game-header-color",
        bg: "--game-header-bg-color",
        kind: "text-large",
    },

    {
        // The three button states are the same on-page element: one shared border plus a fill
        // that differs by state. Each is checked as border-plus-fill against the page (see ThemeCheck.border).
        label: "Normal button",
        fg: "--game-button-bg-color",
        border: "--game-button-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        label: "Normal button text",
        fg: "--game-button-text-color",
        bg: "--game-button-bg-color",
        kind: "text-large",
    },

    {
        label: "'Correct' button",
        fg: "--game-button-correct-bg-color",
        border: "--game-button-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        label: "'Correct' button text",
        fg: "--game-button-correct-color",
        bg: "--game-button-correct-bg-color",
        kind: "text-large",
    },

    {
        label: "'Incorrect' button",
        fg: "--game-button-wrong-bg-color",
        border: "--game-button-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        label: "'Incorrect' button text",
        fg: "--game-button-wrong-color",
        bg: "--game-button-wrong-bg-color",
        kind: "text-large",
    },

    {
        // Check, Try Again, Show Answer, Next and Play again. A button that is not in use yet is faded on
        // purpose, as WCAG allows, so only the button in use is checked.
        label: "Control button",
        fg: "--game-control-button-bg-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        label: "Control button text/icon",
        fg: "--game-control-button-color",
        bg: "--game-control-button-bg-color",
        kind: "text-large",
    },

    {
        label: "Draggable",
        fg: "--game-draggable-bg-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        label: "Draggable text",
        fg: "--game-draggable-color",
        bg: "--game-draggable-bg-color",
        kind: "text-large",
    },
    {
        // The dashed "target" outline a draggable is dropped onto.
        label: "Target",
        fg: "--game-draggable-target-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        outlined: true,
        dashed: true,
    },

    {
        // The light ground of a picture that shows as a card, or else its thick outline, must separate it from the page...
        label: "Card",
        fg: "--game-card-bg-color",
        border: "--game-card-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "button",
        startsGroup: true,
    },
    {
        // ... and from the drawer that it is in.
        label: "Card in a drawer",
        fg: "--game-card-bg-color",
        border: "--game-card-outline-color",
        bg: "--game-drawer-bg-color",
        kind: "graphic",
        shape: "button",
    },
    {
        label: "Drawer button arrow",
        fg: "--game-drawer-button-color",
        bg: "--game-drawer-button-bg-color",
        kind: "graphic",
        shape: "button",
    },

    {
        label: "Checkbox label",
        fg: "--game-checkbox-text-color",
        bg: PAGE_BG,
        kind: "text-normal",
        startsGroup: true,
    },
    {
        label: "Checkbox outline",
        fg: "--game-checkbox-outline-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "box",
        outlined: true,
    },

    {
        label: "Selected Checkbox fill",
        fg: "--game-selected-checkbox-bg-color",
        bg: PAGE_BG,
        kind: "graphic",
        shape: "box",
    },
    {
        label: "Checkmark",
        fg: "--game-selected-checkbox-color",
        bg: "--game-selected-checkbox-bg-color",
        kind: "text-large",
        sampleText: "✓",
    },
];

// AA pass limit by kind. Large text and graphics share the relaxed limit; normal
// text needs the stricter one.
/** @type {Record<CheckKind, number>} */
export const contrastLimits = {
    "text-large": 3,
    "text-normal": 4.5,
    graphic: 3,
};

/**
 * Whether one check passes, with its contrast ratios: { passes, ratio, borderRatio, limit }. `borderRatio` is undefined
 * for a check without a border.
 * @param {ThemeCheck} check
 * @param {(variable: string) => Rgba} colorOf
 */
export function checkContrast(check, colorOf) {
    const limit = contrastLimits[check.kind];
    const background = colorOf(check.bg);
    // Measure contrast against what the eye actually sees: flatten any transparency onto the
    // background first, so a nearly-invisible (low-alpha) color resolves close to its background
    // and fails — e.g. a faint drop-target outline doesn't score as good contrast.
    const contrastOf = (/** @type {string} */ variable) =>
        contrastRatio(compositeOver(colorOf(variable), background), background);
    const ratio = contrastOf(check.fg);
    const borderRatio = check.border ? contrastOf(check.border) : undefined;
    return {
        passes: Math.max(ratio, borderRatio ?? 0) >= limit,
        ratio,
        borderRatio,
        limit,
    };
}

/**
 * Flatten a (possibly translucent) top color over a bottom color taken as opaque, returning the visible color.
 * @param {Rgba} top
 * @param {Rgba} bottom
 * @returns {Rgba}
 */
export function compositeOver([tr, tg, tb, ta], [br, bg, bb]) {
    if (ta >= 1) return [tr, tg, tb, 1];
    const mix = (/** @type {number} */ t, /** @type {number} */ b) =>
        Math.round(t * ta + b * (1 - ta));
    return [mix(tr, br), mix(tg, bg), mix(tb, bb), 1];
}

/**
 * WCAG contrast ratio (1..21) between two colors, whose alpha is ignored.
 * See https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio and #dfn-relative-luminance.
 * @param {Rgba} colorA
 * @param {Rgba} colorB
 */
export function contrastRatio(colorA, colorB) {
    const la = relativeLuminance(colorA);
    const lb = relativeLuminance(colorB);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** @param {Rgba} color */
function relativeLuminance([r, g, b]) {
    const channel = (/** @type {number} */ c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
