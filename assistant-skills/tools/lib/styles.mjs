// The sizes in a book's named styles, in the block userModifiedStyles. See skills/fonts-and-styles/SKILL.md.

import { all, attr, rawText } from "./books.mjs";

/** Whether a node is the <style> element that holds what the Format dialog shows and changes. */
export const isUserStyles = (n) => n.tagName === "style" && attr(n, "title") === "userModifiedStyles";
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
const selectorOf = (style, lang) => `.${style}${lang ? `[lang="${lang}"]` : ""}`;
const loose = (selector) => selector.replace(/\s+/g, "").replace(/'/g, '"');

/** Where the rule with a selector is in the CSS: { start, end } of what stands between its braces. */
function findRule(css, selector) {
    // Comments become spaces, so that the places stay right.
    for (const m of withoutComments(css).matchAll(/([^{}]*)\{([^{}]*)\}/g))
        if (loose(m[1]) === loose(selector)) {
            const start = m.index + m[1].length + 1;
            return { start, end: start + m[2].length };
        }
    return undefined;
}

/**
 * The change that puts rules at the end of the block: { start, end, text } for `applyEdits`, or undefined when the book has
 * no such block. `document` must come from parseBook(html, true).
 */
export function addRulesEdit(document, html, rules) {
    const place = all(document, isUserStyles)[0]?.sourceCodeLocation;
    if (!place) return undefined;
    // Inside the CDATA mark, when there is one.
    const start = place.startTag.endOffset;
    const mark = html.slice(start, place.endTag.startOffset).search(/\/\*\]\]>\s*\*\//);
    const at = mark < 0 ? place.endTag.startOffset : start + mark;
    return { start: at, end: at, text: rules };
}

const kSize = /(font-size\s*:\s*)([\d.]+)(\s*)(pt)/i;

/**
 * The size in points that the block gives to a style for a language, or for all languages when `lang` is
 * undefined. Undefined when it gives none. What a reader sees may differ: pictures/text-sizes.mjs measures that.
 */
export function styleSize(document, style, lang) {
    const block = all(document, isUserStyles)[0];
    const css = block ? rawText(block) : "";
    const rule = findRule(css, selectorOf(style, lang));
    const size = rule && css.slice(rule.start, rule.end).match(kSize)?.[2];
    return size === undefined ? undefined : Number(size);
}

/**
 * The change that gives named styles a size: { start, end, text } for `applyEdits`, or undefined when all of
 * them have it already. `sizes` is [{ style, lang, points }]; without `lang` it is the rule for all languages.
 * A rule that is there gets the new size, and a rule that is missing is added. `document` must come from
 * parseBook(html, true). Give all the sizes of a book in one call, because it is one change.
 */
export function styleSizeEdit(document, html, sizes) {
    const block = all(document, isUserStyles)[0];
    const place = block?.sourceCodeLocation;
    const [start, end] = place ? [place.startTag.endOffset, place.endTag.startOffset] : [0, 0];
    const before = html.slice(start, end);
    let css = before;
    for (const { style, lang, points } of sizes) {
        if (!(points > 0)) throw new Error(`${points} is not a size for ${style}`);
        const size = `font-size: ${points}pt !important;`;
        const selector = selectorOf(style, lang);
        const rule = findRule(css, selector);
        if (!rule) {
            // Before the end of the comment that hides the block from strict parsers.
            const close = css.lastIndexOf("/*]]>*/");
            const at = close < 0 ? css.length : close;
            css = `${css.slice(0, at)}${selector} { ${size} }\n${css.slice(at)}`;
            continue;
        }
        const old = css.slice(rule.start, rule.end);
        const declaration = /font-size\s*:[^;]*;?/i;
        let text = `${old.replace(/;?\s*$/, old.trim() ? ";" : "")} ${size} `;
        if (declaration.test(old))
            text =
                Number(old.match(kSize)?.[2]) === points && /!important/.test(old.match(declaration)[0])
                    ? old
                    : old.replace(declaration, size);
        css = css.slice(0, rule.start) + text + css.slice(rule.end);
    }
    if (css === before) return undefined;
    if (place) return { start, end, text: css };
    const first = all(document, (n) => n.tagName === "style" || n.tagName === "link")[0];
    const at =
        first?.sourceCodeLocation.startOffset ??
        all(document, (n) => n.tagName === "head")[0].sourceCodeLocation.endTag.startOffset;
    const text = `<style type="text/css" title="userModifiedStyles">/*<![CDATA[*/\n${css}/*]]>*/</style>\n`;
    return { start: at, end: at, text };
}
