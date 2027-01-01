// The panes of a page that is divided with Change Layout: where each one is, what it holds, and how to
// take one out. See skills/page-layout/SKILL.md.

import { all, attr, attrEdit, has, kids, pictureUrl, rawText } from "./books.mjs";
import { readableText } from "../compare/book-model.mjs";

const isEditorPart = (n) =>
    has(n, "origami-ui") || has(n, "bloom-ui") || has(n, "origami-controls");
const content = (n) => kids(n).filter((k) => !isEditorPart(k));
const marginBoxOf = (page) => all(page, (n) => has(n, "marginBox"))[0];

/**
 * What a margin box or a pane holds: { split, wrapper } when it is divided further, where `wrapper` is
 * the element to replace, or { area } when it is not.
 */
function inside(holder) {
    const [first, ...others] = content(holder);
    if (!first || others.length) return { area: holder };
    if (has(first, "split-pane")) return { split: first, wrapper: first };
    if (has(first, "split-pane-component-inner")) {
        // The older form, in which the inner of a pane holds a split.
        const [nested, ...more] = content(first);
        if (nested && !more.length && has(nested, "split-pane"))
            return { split: nested, wrapper: first };
        return { area: first };
    }
    return { area: holder };
}

function readSplit(split) {
    const panes = kids(split).filter((n) => has(n, "split-pane-component"));
    if (panes.length !== 2) return undefined;
    const isUpAndDown =
        has(split, "horizontal-percent") || has(panes[0], "position-top");
    const share = (n, names) =>
        (attr(n, "style") ?? "").match(
            new RegExp(`(?:^|[;\\s])(?:${names})\\s*:\\s*([\\d.]+)%`),
        )?.[1];
    const second =
        Number(
            share(panes[1], "height|width") ??
                share(panes[0], "bottom|right") ??
                50,
        ) / 100;
    return { panes, isUpAndDown, second };
}

const isPicture = (src) => src && !/placeHolder|license\.png/i.test(src);

/** What an area holds, as { kind, detail }. Only "nothing" and "switched-off text box" are bare spacers. */
export function describeArea(area) {
    const everything = all(area, (n) => !isEditorPart(n));
    const sources = everything.map(pictureUrl);
    const boxes = everything.filter(
        (n) => has(n, "bloom-editable") || n.tagName === "textarea",
    );
    const filled = boxes.filter(
        (n) => attr(n, "lang") !== "z" && readableText(rawText(n)),
    );
    const isShown = (n) =>
        has(n, "bloom-visibility-code-on") && !describes(n, area);
    if (sources.some(isPicture)) return { kind: "picture" };
    if (
        everything.some(
            (n) =>
                /^(video|source|iframe|table)$/.test(n.tagName) ||
                has(n, "bloom-table"),
        )
    )
        return { kind: "video, activity or table" };
    if (
        everything.some(
            (n) =>
                has(n, "bloom-videoContainer") ||
                has(n, "bloom-widgetContainer"),
        )
    )
        return { kind: "empty video or activity box" };
    if (filled.length)
        return filled.some(isShown)
            ? { kind: "text" }
            : {
                  kind: "hidden text",
                  detail: [...new Set(filled.map((n) => attr(n, "lang")))].join(
                      ", ",
                  ),
              };
    if (
        sources.some(Boolean) ||
        everything.some(
            (n) => has(n, "bloom-canvas") || has(n, "bloom-imageContainer"),
        )
    )
        return { kind: "empty picture box" };
    const groups = everything.filter((n) => has(n, "bloom-translationGroup"));
    if (groups.length)
        return {
            kind: groups.every((n) => has(n, "box-header-off"))
                ? "switched-off text box"
                : "empty text box",
        };
    if (readableText(rawText(area))) return { kind: "text" };
    return { kind: "nothing" };
}
/** Whether a text box is the description of a picture, which is never on the page. */
function describes(box, area) {
    for (let n = box; n && n !== area; n = n.parentNode)
        if (has(n, "bloom-imageDescription")) return true;
    return false;
}

export const kEmpty = [
    "nothing",
    "switched-off text box",
    "empty text box",
    "hidden text",
    "empty picture box",
    "empty video or activity box",
];
const kBare = ["nothing", "switched-off text box"];
export const isBare = (area) => kBare.includes(area.kind);
/** How much of the page a strip takes from one side to the other, in percent. */
export const thicknessOf = (area) =>
    area.isUpAndDown ? area.height : area.width;

/**
 * The undivided areas of a page: [{ path, x, y, width, height, kind, detail, isUpAndDown }], in percent
 * of the margin box. `path` names a pane by the way to it: "BL" is the left part of the bottom pane.
 * It is empty for a page that is not divided.
 */
export const readAreas = (page) => findAreas(page).map(({ holder, ...area }) => area);

/** As readAreas, each with the `holder` too: the pane, or the margin box, that the area fills. */
function findAreas(page) {
    const box = marginBoxOf(page);
    const areas = [];
    const visit = (holder, path, r, isUpAndDown) => {
        const { split, area } = inside(holder);
        const parts = split && readSplit(split);
        if (!parts) {
            areas.push({
                path,
                holder,
                ...r,
                ...(split ? { kind: "a broken split" } : describeArea(area)),
                isUpAndDown,
            });
            return;
        }
        const [one, two] = [1 - parts.second, parts.second];
        if (parts.isUpAndDown) {
            visit(
                parts.panes[0],
                `${path}T`,
                { ...r, height: r.height * one },
                true,
            );
            visit(
                parts.panes[1],
                `${path}B`,
                { ...r, y: r.y + r.height * one, height: r.height * two },
                true,
            );
        } else {
            visit(
                parts.panes[0],
                `${path}L`,
                { ...r, width: r.width * one },
                false,
            );
            visit(
                parts.panes[1],
                `${path}R`,
                { ...r, x: r.x + r.width * one, width: r.width * two },
                false,
            );
        }
    };
    if (box) visit(box, "", { x: 0, y: 0, width: 100, height: 100 }, undefined);
    return areas;
}

/**
 * The changes that move the divider of a split: [{ start, end, text }] for `applyEdits`. `path` names the
 * split by the way to it, "" for the one directly in the margin box, and `second` is how many percent the
 * lower or right pane is to have. The three places that hold this number change together. `page` must come
 * from parseBook(html, true). The book then needs `layoutAgainEdit`, because pictures get another size.
 */
export function shareEdits(page, path, second, html) {
    if (!(second > 0 && second < 100)) throw new Error(`A pane cannot have ${second}% of the page`);
    let holder = marginBoxOf(page);
    for (const letter of path) {
        const parts = splitOf(holder);
        const index = parts && (parts.isUpAndDown ? "TB" : "LR").indexOf(letter);
        if (!(index >= 0)) throw new Error(`The page has no pane ${path}`);
        holder = parts.panes[index];
    }
    const parts = splitOf(holder);
    if (!parts) throw new Error(`${path || "The page"} is not divided`);
    const [first, last] = parts.isUpAndDown ? ["bottom", "height"] : ["right", "width"];
    const divider = kids(parts.split).find((n) => has(n, "split-pane-divider"));
    return [
        [parts.panes[0], first],
        [divider, first],
        [parts.panes[1], last],
    ].flatMap(([node, name]) => {
        const style = node.sourceCodeLocation.startTag.attrs?.style;
        if (!style) return [attrEdit(node, "style", `${name}: ${second}%;`)];
        const old = html.slice(style.startOffset, style.endOffset);
        const declaration = new RegExp(`((?:^|[;\\s"'])${name}\\s*:\\s*)[^;"']+`);
        const text = declaration.test(old)
            ? old.replace(declaration, `$1${second}%`)
            : old.replace(/(["'])(?=[^"']*["']$)/, `$1${name}: ${second}%; `);
        return text === old ? [] : [{ start: style.startOffset, end: style.endOffset, text }];
    });
}
function splitOf(holder) {
    const { split } = inside(holder);
    const parts = split && readSplit(split);
    return parts && { ...parts, split };
}

/**
 * The change that divides a page anew, with the same content: { start, end, text }. The pane `first` gets one side
 * of the page, the left one or the upper one, and the panes `others`, [{ path, size }], share the other side, one
 * above the other in that order, by their sizes. `share` is how many percent `first` gets. A pane that is not named is
 * left out. `page` must come from parseBook(html, true). The book then needs `layoutAgainEdit`.
 */
export function beside(page, { first, others, share, isUpAndDown }, html) {
    const areas = findAreas(page);
    const place = (n) => n.sourceCodeLocation;
    const contentOf = (path) => {
        const { area } = inside(areas.find((a) => a.path === path).holder);
        const { startOffset, startTag, endTag, endOffset } = place(area);
        // Some panes hold their picture or text without an element of their own around it.
        return has(area, "split-pane-component-inner")
            ? html.slice(startOffset, endOffset)
            : inner(html.slice(startTag.endOffset, endTag.startOffset));
    };
    // basePage.css gives texts more space around them when each split in a pane has this element around it.
    const inner = (content) => `<div class="split-pane-component-inner">${content}</div>`;
    const stack = ([top, ...below]) => {
        if (!below.length) return contentOf(top.path);
        const height = below.reduce((sum, o) => sum + o.size, 0);
        return inner(
            makeSplit(contentOf(top.path), stack(below), (100 * height) / (top.size + height), true),
        );
    };
    const { wrapper } = inside(marginBoxOf(page));
    return {
        start: place(wrapper).startOffset,
        end: place(wrapper).endOffset,
        text: makeSplit(contentOf(first), stack(others), 100 - share, isUpAndDown),
    };
}
function makeSplit(one, two, second, isUpAndDown) {
    const [across, first, last, side, size] = isUpAndDown
        ? ["horizontal", "top", "bottom", "bottom", "height"]
        : ["vertical", "left", "right", "right", "width"];
    const percent = `${Number(second.toFixed(4))}%`;
    return `<div class="split-pane ${across}-percent"><div class="split-pane-component position-${first}" style="${side}: ${percent};">${one}</div><div class="split-pane-divider ${across}-divider" style="${side}: ${percent};"></div><div class="split-pane-component position-${last}" style="${size}: ${percent};">${two}</div></div>`;
}

/** The way to a pane once other panes are gone: a letter falls away where the pane beside it goes. */
export function pathWithout(path, gone, areas) {
    const isGone = (start) =>
        areas.filter((a) => a.path.startsWith(start)).every((a) => gone.includes(a.path));
    const beside = { T: "B", B: "T", L: "R", R: "L" };
    return [...path].filter((letter, i) => !isGone(path.slice(0, i) + beside[letter])).join("");
}

/**
 * Whether Bloom's page stylesheet (basePage.css) surely gives a text space of its own towards the pane
 * beside it, in a theme that has such space. It does so by the exact place of the pane: for the two
 * panes of the first split, and for the lowest one when the lower pane is divided again. The other places have it
 * only in some forms of the markup, or not at all, as for a heading between a picture and a paragraph.
 */
export const hasOwnSpace = (path) => path.length === 1 || path === "BB";

const kNear = 0.3; // percent
const overlap = (from1, size1, from2, size2) =>
    Math.min(from1 + size1, from2 + size2) - Math.max(from1, from2) > kNear;

/** The areas on the two sides of a strip, above and below or left and right: two lists, "page edge" for none. */
function sidesOf(area, areas) {
    const [at, size, along, length] = area.isUpAndDown
        ? ["y", "height", "x", "width"]
        : ["x", "width", "y", "height"];
    const beside = (place, side) => {
        if (place < kNear || place > 100 - kNear) return "page edge";
        return areas.filter(
            (o) =>
                o !== area &&
                overlap(area[along], area[length], o[along], o[length]) &&
                Math.abs((side === "before" ? o[at] + o[size] : o[at]) - place) < kNear,
        );
    };
    return [beside(area[at], "before"), beside(area[at] + area[size], "after")];
}

/** What lies on the two sides of a strip: above and below, or left and right. "page edge" or kinds of areas. */
export const neighbors = (area, areas) =>
    sidesOf(area, areas).map((side) =>
        side === "page edge" ? [side] : [...new Set(side.map((o) => o.kind))],
    );

/** The areas that touch a strip. */
export const touching = (area, areas) =>
    sidesOf(area, areas).flatMap((side) => (side === "page edge" ? [] : side));

/**
 * The HTML of a page's margin box without some of its panes, as one edit: { start, end, text }. Each
 * split that loses a pane is replaced by what its other pane holds. Undefined when nothing would be left.
 */
export function withoutPanes(page, paths, html) {
    const gone = new Set(paths);
    const place = (n) => n.sourceCodeLocation;
    const innerHtml = (n) =>
        html.slice(place(n).startTag.endOffset, place(n).endTag.startOffset);
    const kNothing = Symbol("nothing");
    /** The new HTML of what a holder holds, `undefined` when it does not change, or kNothing. */
    const rewrite = (holder, path) => {
        const { split, wrapper } = inside(holder);
        const parts = split && readSplit(split);
        if (!parts) return gone.has(path) ? kNothing : undefined;
        const letters = parts.isUpAndDown ? "TB" : "LR";
        const now = parts.panes.map((pane, i) =>
            rewrite(pane, path + letters[i]),
        );
        if (now.every((x) => x === undefined)) return undefined;
        if (now.every((x) => x === kNothing)) return kNothing;
        for (const i of [0, 1])
            if (now[i] === kNothing)
                return now[1 - i] ?? innerHtml(parts.panes[1 - i]).trim();
        // Both panes stay, and what is inside one of them changes.
        let text = "";
        let at = place(wrapper).startOffset;
        parts.panes.forEach((pane, i) => {
            if (now[i] === undefined) return;
            text += html.slice(at, place(pane).startTag.endOffset) + now[i];
            at = place(pane).endTag.startOffset;
        });
        return text + html.slice(at, place(wrapper).endOffset);
    };
    const box = marginBoxOf(page);
    const text = rewrite(box, "");
    if (typeof text !== "string") return undefined;
    const { wrapper } = inside(box);
    return {
        start: place(wrapper).startOffset,
        end: place(wrapper).endOffset,
        text,
    };
}
