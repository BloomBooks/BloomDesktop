// Makes color themes for the new pages from the colors of the original, as Bloom's Game Theme Editor writes them: a flat rule in
// customBookStyles2.css with only the colors that the editor knows. So the person can choose and change them in the Game Tool.

import { sameHue, toHex, toLab } from "../../tools/lib/colors.mjs";
import { chooseButtonColors, clearShare } from "./button-colors.mjs";
import { contrastRatio } from "../../tools/lib/theme-contrast.mjs";
import { builtInGameThemes } from "../../tools/validate/lib/advanced-games.mjs";

/** #rrggbb as [red, green, blue, 1]. */
const rgbOf = (hex) => [
    ...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
    1,
];
const contrast = (a, b) => contrastRatio(rgbOf(a), rgbOf(b));
/** How differently people see two colors. Two shades that nobody would tell apart at a glance are below 0.1. */
const distance = (a, b) => {
    const [x, y] = [a, b].map((c) => toLab(rgbOf(c).slice(0, 3)));
    return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
};
const isHex = (color) => /^#[0-9a-f]{6}$/.test(color ?? "");

/** The nearest color of the same hue that differs enough from another one. */
function readable(color, behind, least) {
    if (contrast(color, behind) >= least) return color;
    return sameHue(rgbOf(color).slice(0, 3))
        .map(toHex)
        .filter((c) => contrast(c, behind) >= least)
        .sort((a, b) => distance(a, color) - distance(b, color))[0];
}
/** This color if it can be read on the other one, or else white or black. */
const orWhiteOrBlack = (color, behind, least = 3) => {
    if (isHex(color) && contrast(color, behind) >= least) return color;
    return contrast("#ffffff", behind) >= least ? "#ffffff" : "#000000";
};

/**
 * The colors of a theme from those of the original: { button, buttonText, piece, pieceText, place, box, words, mark, markLine }. What
 * the original drew keeps its color. What only Bloom adds, such as Check and Next, gets the nearest one that can be seen.
 */
export function themeFrom(colors) {
    const pick = (name, usual) => (isHex(colors[name]) ? colors[name] : usual);
    const page = pick("box", "#ffffff");
    const button = readable(pick("button", pick("piece", "#0058cc")), page, 3);
    const piece = pick("piece", undefined);
    const mark = readable(pick("mark", button), page, 3);
    return {
        "--game-primary-color": button,
        "--game-secondary-color": page,
        "--game-control-button-color": orWhiteOrBlack(
            colors.buttonText,
            button,
        ),
        "--game-header-color": orWhiteOrBlack(colors.buttonText, button),
        "--game-text-color": orWhiteOrBlack(colors.words, page, 4.5),
        ...(piece && { "--game-draggable-bg-color": piece }),
        "--game-draggable-color":
            piece && isHex(colors.pieceText)
                ? colors.pieceText
                : orWhiteOrBlack(colors.pieceText, piece ?? button),
        "--game-draggable-target-outline-color": readable(
            pick("place", button),
            page,
            3,
        ),
        "--game-checkbox-outline-color": readable(
            pick("markLine", mark),
            page,
            3,
        ),
        "--game-selected-checkbox-bg-color": mark,
        "--game-selected-checkbox-color": orWhiteOrBlack("#ffffff", mark),
        ...(isHex(colors.card) && {
            "--game-card-bg-color": colors.card,
            "--game-card-outline-color": colors.cardLine,
        }),
    };
}

/** Whether two pages can have one theme: no pieces or boxes that differ clearly. Another button alone is no reason for a second theme. */
const goTogether = (a, b) =>
    ["piece", "pieceText", "box", "card", "cardLine"].every(
        (key) =>
            !isHex(a[key]) || !isHex(b[key]) || distance(a[key], b[key]) < 0.12,
    );

/** How much worse the buttons may look on some pages for the sake of one theme for all. */
const kGiveWay = 0.7;
/**
 * Gives a theme the colors of Check, Next and a start button, from the scenes in which they stand. `looks` has { behind, scene, pieces } for a
 * page. Returns [{ theme, pages }]: one theme, or more where no color of the buttons is good on all the pages.
 */
function byScene(theme, own, pages, looks) {
    const choose = (all) => {
        const seen = all.map((page) => looks.get(page)).filter(Boolean);
        if (!seen.length) return undefined;
        return chooseButtonColors({
            behind: seen.flatMap((look) => look.behind),
            scenes: seen.map((look) => look.scene),
            pieces: [
                theme["--game-draggable-bg-color"],
                ...seen.flatMap((look) => look.pieces),
            ],
            page: theme["--game-secondary-color"],
            own,
        });
    };
    const kinds = [];
    for (const page of pages) {
        const alone = choose([page]);
        const kind = kinds.find((k) => {
            const together = choose([...k.pages, page]);
            const best = Math.max(k.best ?? -100, alone?.score ?? -100);
            const isGood =
                !together ||
                (together.score >= best - kGiveWay &&
                    [...k.pages, page].every(
                        (p) =>
                            !looks.has(p) ||
                            clearShare(
                                together.background,
                                looks.get(p).behind,
                            ) >= 0.85,
                    ));
            if (isGood)
                Object.assign(k, {
                    colors: together,
                    pages: [...k.pages, page],
                    best,
                });
            return isGood;
        });
        if (!kind)
            kinds.push({ colors: alone, pages: [page], best: alone?.score });
    }
    return kinds.map(({ colors, pages }) => ({
        pages,
        theme: {
            ...theme,
            ...(colors && {
                "--game-control-button-bg-color": colors.background,
                "--game-control-button-color": colors.words,
            }),
        },
    }));
}

/** The name of a book as the name of a theme. */
export function slugOf(title) {
    const slug = title
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^[-\d]+|-+$/g, "")
        .split("-")
        .slice(0, 5)
        .join("-");
    return !slug || builtInGameThemes.includes(slug)
        ? `${slug || "book"}-games`
        : slug;
}

/** The themes in a stylesheet: a Map from their names to their colors. */
export const readThemeRules = (css) =>
    new Map(
        [
            ...css
                .replace(/\/\*[\s\S]*?\*\//g, "")
                .matchAll(/\.bloom-page\.game-theme-([\w-]+)\s*\{([^}]*)\}/g),
        ].map(([, name, rules]) => [
            name,
            Object.fromEntries(
                rules
                    .split(";")
                    .map((rule) => rule.split(":").map((part) => part.trim()))
                    .filter(([, value]) => value),
            ),
        ]),
    );

/** A theme as the editor writes it. */
export const writeThemeRule = (name, theme) =>
    `.bloom-page.game-theme-${name} {\n${Object.keys(theme)
        .sort()
        .map((variable) => `    ${variable}: ${theme[variable]};\n`)
        .join("")}}`;

const kTelling = [
    "--game-secondary-color",
    "--game-draggable-bg-color",
    "--game-draggable-color",
    "--game-card-bg-color",
    "--game-control-button-bg-color",
];
const isSameTheme = (a, b) =>
    kTelling.every(
        (name) =>
            (!a[name] && !b[name]) ||
            (isHex(a[name]) &&
                isHex(b[name]) &&
                distance(a[name], b[name]) < 0.12),
    );

/**
 * Chooses a theme for each page of a plan by the page's `colors`, one for all that look alike, and writes its name in `theme` of the page.
 * `css` is the book's stylesheet with its themes, and `looks` a Map from a page to what is behind its buttons. Returns { added, known }: the themes that it lacks, and all, from name to colors.
 */
export function chooseThemes(plan, css, title, looks = new Map()) {
    const known = readThemeRules(css);
    const base = slugOf(title);
    const groups = [];
    for (const page of plan.pages) {
        if (!page.colors || known.has(page.theme)) continue;
        let group = groups.find((g) => goTogether(g.colors, page.colors));
        if (!group) groups.push((group = { colors: {}, pages: [] }));
        for (const [key, color] of Object.entries(page.colors))
            if (isHex(color)) group.colors[key] ??= color;
        group.pages.push(page);
    }
    const added = new Map();
    const themes = groups.flatMap(({ colors, pages }) =>
        byScene(themeFrom(colors), colors.button, pages, looks),
    );
    for (const { theme, pages } of themes) {
        // Another activity of the book may have made it already.
        let name = [...known].find(
            ([other, have]) =>
                other.startsWith(base) && isSameTheme(theme, have),
        )?.[0];
        if (!name) {
            for (let n = 1; !name || known.has(name); n++)
                name = n === 1 ? base : `${base}-${n}`;
            known.set(name, theme);
            added.set(name, theme);
        }
        for (const page of pages) page.theme = name;
    }
    return { added, known };
}
