#!/usr/bin/env node
// Checks whether the colors of the game themes in a book differ enough to be seen and read, by the list that Bloom's Game
// Theme Editor uses. It needs Node 20 or later, and Microsoft Edge or Google Chrome. It never changes a book.

import path from "node:path";
import { sameHue, toHex, toLab } from "../lib/colors.mjs";
import { listOption, runTool, ToolError } from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import {
    checkContrast,
    compositeOver,
    themeChecks,
} from "../lib/theme-contrast.mjs";
import { builtInGameThemes } from "../validate/lib/advanced-games.mjs";
import { openBook, withBrowser } from "./browser.mjs";
import { choosePages } from "./page-pictures.mjs";
import { openBooks } from "./sources.mjs";

const kPageColor = "--game-page-bg-color";
// The checks do not look at the last three, but other colors follow them, so one change there can mend several checks.
export const kVariables = [
    ...new Set(
        themeChecks.flatMap((c) => [c.fg, c.bg, c.border].filter(Boolean)),
    ),
    "--game-primary-bg-color",
    "--game-primary-color",
    "--game-secondary-color",
];

const kUsage = `Checks whether people can see and read the colors of the game themes in a book. It never changes a book.

  node check-theme.mjs <book> [--pages <list>] [--json]

  --pages <list>   only the themes of these pages, by the numbers printed on them or their ids, such as 10,12

For each theme on the book's game pages it makes the ${themeChecks.length} checks of the Game Theme Editor in Bloom, with the colors that the
page really gets, also those that follow another color of the theme. For each check that fails it says which two colors
are too much alike, their contrast, and the contrast that they need. Then it names what to change: the nearest color of the same
hue that passes and spoils no other check. All the changes that it names for a theme go together. Where no single color
does, it says so.

It checks every color of the theme, also those that a page does not use. It does not look at pictures. These are the files as
they are now. Exit code: 0 all pass, 3 something is too much alike, 1 could not check.`;

/**
 * Runs in the page: the themes of the game pages with these ids, as [{ theme, hasRule, pageIds, colors, followers, mixes }].
 * `colors` has [red, green, blue, alpha] for each variable, and `followers` the variables that get the same color when a
 * variable changes, itself among them. `mixes` has those that take only a part of it, such as the colors of cards and drawers: for
 * each variable { <other>: { share, rest } }, where the other becomes share * color + rest.
 */
export function readThemes(pageIds, variables) {
    /* global document, getComputedStyle, CSSStyleRule */
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    /** What the variables come to on the page. Painting them turns every way to write a color into numbers. */
    const readColors = (page) => {
        const probe = document.createElement("span");
        page.append(probe);
        const colors = {};
        const style = getComputedStyle(page);
        for (const name of variables) {
            // The game styles in a book from an older Bloom have no colors for what is new.
            if (!style.getPropertyValue(name)) continue;
            probe.style.color = `var(${name})`;
            pen.clearRect(0, 0, 1, 1);
            pen.fillStyle = getComputedStyle(probe).color;
            pen.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
            colors[name] = [r, g, b, a / 255];
        }
        probe.remove();
        return colors;
    };
    const rulesOf = (sheet) => {
        try {
            return [...sheet.cssRules];
        } catch {
            return []; // The book links to a file that is not there.
        }
    };
    const selectors = [...document.styleSheets]
        .flatMap(rulesOf)
        .filter((rule) => rule instanceof CSSStyleRule)
        .map((rule) => rule.selectorText);
    const themes = new Map();
    for (const id of pageIds) {
        const page = document.getElementById(id);
        const theme = [...page.classList].find((c) =>
            c.startsWith("game-theme-"),
        );
        if (!theme) continue;
        const colors = readColors(page);
        // A stylesheet can give one page other colors than the rest of its theme.
        const key = JSON.stringify([theme, colors]);
        if (themes.has(key)) {
            themes.get(key).pageIds.push(id);
            continue;
        }
        const mark = "rgb(1, 254, 3)"; // a color that no theme has
        const followers = {};
        const mixes = {};
        for (const name of variables) {
            const before = page.style.getPropertyValue(name);
            const readWith = (color) => {
                page.style.setProperty(name, color, "important");
                return readColors(page);
            };
            const changed = readWith(mark);
            followers[name] = variables.filter(
                (v) => changed[v]?.join() === "1,254,3,1",
            );
            const [dark, light] = ["rgb(0, 0, 0)", "rgb(255, 255, 255)"].map(
                readWith,
            );
            mixes[name] = Object.fromEntries(
                variables
                    .filter(
                        (v) =>
                            light[v] &&
                            !followers[name].includes(v) &&
                            light[v][0] - dark[v][0] > 5,
                    )
                    .map((v) => [
                        v,
                        {
                            share: (light[v][0] - dark[v][0]) / 255,
                            rest: dark[v].slice(0, 3),
                        },
                    ]),
            );
            page.style.setProperty(name, before);
        }
        const isItsRule = new RegExp(`\\.${theme}(?![\\w-])`);
        themes.set(key, {
            theme: theme.slice("game-theme-".length),
            hasRule: selectors.some((s) => isItsRule.test(s)),
            pageIds: [id],
            colors,
            followers,
            mixes,
        });
    }
    return [...themes.values()];
}

const failing = (colors) =>
    themeChecks.filter(
        (c) =>
            [c.fg, c.bg, c.border].every((v) => !v || colors[v]) &&
            !checkContrast(c, (v) => colors[v]).passes,
    );

const distance = (p, q) => {
    const [a, b] = [toLab(p), toLab(q)];
    return Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b);
};

/** The best change of one variable that mends some of the checks and spoils none, or undefined. */
function bestChange(colors, followers, mixes) {
    const failed = failing(colors);
    let best;
    for (const variable of Object.keys(followers)) {
        if (!colors[variable]) continue;
        const seen = compositeOver(colors[variable], colors[kPageColor]);
        for (const rgb of sameHue(colors[variable])) {
            const after = { ...colors };
            for (const v of followers[variable]) after[v] = [...rgb, 1];
            for (const [v, { share, rest }] of Object.entries(
                mixes[variable] ?? {},
            ))
                after[v] = [
                    ...rgb.map((n, i) => Math.round(n * share + rest[i])),
                    colors[v][3],
                ];
            const still = failing(after);
            const mends = failed.filter((c) => !still.includes(c));
            if (!mends.length || still.some((c) => !failed.includes(c)))
                continue;
            const change = {
                variable,
                color: toHex(rgb),
                mends: mends.map((c) => c.label),
                after,
                // The page's color counts most for how the page looks. So it changes only when nothing else helps.
                rank: [
                    followers[variable].includes(kPageColor) ? 1 : 0,
                    -mends.length,
                    followers[variable].length,
                    distance(rgb, seen),
                ],
            };
            if (!best || isBefore(change.rank, best.rank)) best = change;
        }
    }
    return best;
}
const isBefore = (p, q) => {
    const i = p.findIndex((n, k) => n !== q[k]);
    return i >= 0 && p[i] < q[i];
};

/**
 * What to change in a theme so that more checks pass: [{ variable, color, mends }], where `mends` has the labels of the
 * checks. Together the changes spoil no check that passed.
 */
export function suggestChanges(colors, followers, mixes = {}) {
    const changes = new Map();
    for (
        let change = bestChange(colors, followers, mixes);
        change;
        change = bestChange(colors, followers, mixes)
    ) {
        const { variable, color, mends, after } = change;
        const earlier = changes.get(variable)?.mends ?? [];
        changes.set(variable, {
            variable,
            color,
            mends: [...earlier, ...mends],
        });
        colors = after;
    }
    return [...changes.values()];
}

const written = ([r, g, b, a]) =>
    toHex(a < 1 ? [r, g, b, Math.round(a * 255)] : [r, g, b]);

/** What fails in a theme, and what to change. */
export function judge(
    { theme, hasRule, pageIds, colors, followers, mixes },
    nameOf,
) {
    const result = {
        theme,
        isBuiltIn: builtInGameThemes.includes(theme),
        hasRule,
        pages: pageIds.map(nameOf),
        failures: [],
        changes: [],
    };
    if (!hasRule) return result;
    result.failures = failing(colors).map((check) => {
        const { ratio, borderRatio, limit } = checkContrast(
            check,
            (v) => colors[v],
        );
        const part = (variable) => ({
            variable,
            color: written(colors[variable]),
        });
        return {
            check: check.label,
            color: part(check.fg),
            behind: part(check.bg),
            contrast: ratio,
            ...(check.border && {
                border: { ...part(check.border), contrast: borderRatio },
            }),
            needs: limit,
        };
    });
    result.changes = suggestChanges(colors, followers, mixes);
    return result;
}

// Rounded down, so that 2.996 does not seem to be the 3 that it needs.
const ratio = (n) => (Math.floor(n * 100) / 100).toFixed(2);

function print({ theme, isBuiltIn, hasRule, pages, failures, changes }) {
    const where = `theme ${theme}, on ${pages.join(", ")}`;
    if (!hasRule) {
        console.log(
            `${where}: NO RULE. No stylesheet that the book uses has a rule for it, so the page does not get its colors.`,
        );
        return;
    }
    if (!failures.length) {
        console.log(`${where}: all ${themeChecks.length} checks pass`);
        return;
    }
    console.log(
        `${where}: ${failures.length} of ${themeChecks.length} checks fail`,
    );
    for (const { check, color, behind, contrast, border, needs } of failures) {
        const parts = [
            `${color.variable} ${color.color} has ${ratio(contrast)} to 1`,
            border &&
                `its border ${border.variable} ${border.color} has ${ratio(border.contrast)} to 1`,
        ].filter(Boolean);
        console.log(
            `  ${check}: on ${behind.variable} ${behind.color}, ${parts.join(", and ")}. It needs ${needs} to 1${border ? " in one of the two" : ""}.`,
        );
    }
    if (changes.length) {
        console.log("  In the theme's rule, write:");
        for (const { variable, color, mends } of changes)
            console.log(`    ${variable}: ${color};   for ${mends.join(", ")}`);
    }
    const mended = changes.flatMap((c) => c.mends);
    const left = failures.filter((f) => !mended.includes(f.check));
    if (left.length)
        console.log(
            `  No single color of the same hue helps without spoiling another check: ${left.map((f) => f.check).join(", ")}. Choose both of its colors anew.`,
        );
    if (isBuiltIn)
        console.log(
            "  This is one of Bloom's own themes. Do not change its rule: make a theme with another name, with all of its lines and these.",
        );
}

async function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    const result = await withBrowser(async (browser) => {
        const books = openBooks(given, path.join(browser.folder, "snapshot"));
        if (books.length !== 1)
            throw new ToolError("Name one book, not a collection.");
        const book = await openBook(browser, books[0].folder());
        const wanted = listOption(options, "pages");
        const pages = wanted ? choosePages(book, wanted) : book.pages;
        const themes = await book.tab.run(
            readThemes,
            pages.map((p) => p.id),
            kVariables,
        );
        const nameOf = (id) => pages.find((p) => p.id === id).name;
        return {
            book: books[0].name,
            themes: themes.map((theme) => judge(theme, nameOf)),
        };
    });
    if (!result.themes.length)
        throw new ToolError(
            `${result.book}: ${options.pages ? "none of these pages" : "no page"} has a game theme.`,
        );
    if (options.json) console.log(JSON.stringify(result, null, 1));
    else {
        console.log(result.book);
        for (const theme of result.themes) print(theme);
    }
    return result.themes.every((t) => t.hasRule && !t.failures.length) ? 0 : 3;
}

await runTool(
    import.meta.url,
    kUsage,
    { pages: { type: "string" }, json: { type: "boolean" } },
    outsideSandbox(import.meta.url, main),
);
