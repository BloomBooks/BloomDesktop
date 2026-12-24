// The panes of a page that is divided with Change Layout: where each one is, and what it holds.
// See format/origami.md.

import { all, attr, has, kids } from "../lib/books.mjs";
import { readableText } from "../compare/book-model.mjs";

const isEditorPart = (n) =>
    has(n, "origami-ui") || has(n, "bloom-ui") || has(n, "origami-controls");
const content = (n) => kids(n).filter((k) => !isEditorPart(k));
const rawText = (n) =>
    n.nodeName === "#text"
        ? n.value
        : (n.childNodes ?? []).map(rawText).join(" ");

/**
 * What a margin box or a pane holds: { split } when it is divided further, or { area }.
 */
function inside(holder) {
    const [first, ...others] = content(holder);
    if (!first || others.length) return { area: holder };
    if (has(first, "split-pane")) return { split: first };
    if (has(first, "split-pane-component-inner")) {
        // The older form, in which the inner of a pane holds a split.
        const [nested, ...more] = content(first);
        if (nested && !more.length && has(nested, "split-pane"))
            return { split: nested };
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

/** What an area holds, as { kind, detail }. A switched-off text box counts as empty for Bloom, too. */
export function describeArea(area) {
    const everything = all(area, (n) => !isEditorPart(n));
    const sources = everything.flatMap((n) => [
        n.tagName === "img" ? attr(n, "src") : undefined,
        attr(n, "style")?.match(
            /background-image:\s*url\(\s*['"]?([^'")]+)/,
        )?.[1],
    ]);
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
/**
 * The undivided areas of a page: [{ path, x, y, width, height, kind, detail, isUpAndDown }], in percent
 * of the margin box. `path` names a pane by the way to it: "BL" is the left part of the bottom pane.
 * It is empty for a page that is not divided.
 */
export function readAreas(page) {
    const box = all(page, (n) => has(n, "marginBox"))[0];
    const areas = [];
    const visit = (holder, path, r, isUpAndDown) => {
        const { split, area } = inside(holder);
        const parts = split && readSplit(split);
        if (!parts) {
            areas.push({
                path,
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

const kNear = 0.3; // percent
const overlap = (from1, size1, from2, size2) =>
    Math.min(from1 + size1, from2 + size2) - Math.max(from1, from2) > kNear;

/** What lies on the two sides of a strip: above and below, or left and right. "page edge" or kinds of areas. */
export function neighbors(area, areas) {
    const [at, size, along, length] = area.isUpAndDown
        ? ["y", "height", "x", "width"]
        : ["x", "width", "y", "height"];
    const beside = (place, side) => {
        if (place < kNear || place > 100 - kNear) return ["page edge"];
        const there = areas.filter(
            (o) =>
                o !== area &&
                overlap(area[along], area[length], o[along], o[length]) &&
                Math.abs(
                    (side === "before" ? o[at] + o[size] : o[at]) - place,
                ) < kNear,
        );
        return [...new Set(there.map((o) => o.kind))];
    };
    return [beside(area[at], "before"), beside(area[at] + area[size], "after")];
}
