// A small HTML parser for Bloom books, with no dependencies.
//
// It builds the tree that the file's own tags describe, which is close to how Bloom's C# side reads
// a book. A browser parser repairs a missing or extra closing tag without saying so, and that
// damage is just what a validator must report. So this parser keeps going, records each such
// problem, and gives every element its line number.

const VOID_ELEMENTS = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
]);

// Elements whose content is text up to the matching end tag, whatever it looks like.
const RAW_TEXT_ELEMENTS = new Set([
    "script",
    "style",
    "textarea",
    "title",
    "iframe",
    "noscript",
]);

// HTML lets other end tags be left out too (</p>, </li>, </td>), but Bloom always writes them, so a
// missing one is a mistake that somebody made by hand.
const OPTIONAL_END_TAG = new Set(["html", "head", "body"]);

const NAMED_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
};

/** Decode the character references that Bloom writes: the XML ones, &nbsp; and numeric ones. */
export const decodeEntities = (text) =>
    text.includes("&")
        ? text.replace(
              /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi,
              (whole, hex, decimal, name) => {
                  if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
                  const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
                  return code > 0 && code <= 0x10ffff
                      ? String.fromCodePoint(code)
                      : whole;
              },
          )
        : text;

/** One element of the parsed book. `children` holds elements only; `nodes` also holds text. */
export class El {
    constructor(tag, attrs, parent, line) {
        this.tag = tag;
        this.attrs = attrs;
        this.parent = parent;
        this.line = line;
        this.children = [];
        this.nodes = [];
        this.classes = new Set(
            (attrs.class ?? "").split(/\s+/).filter(Boolean),
        );
    }

    /** Whether the element has this class. */
    has(className) {
        return this.classes.has(className);
    }

    /** Every element below this one, in document order. */
    *descendants() {
        for (const child of this.children) {
            yield child;
            yield* child.descendants();
        }
    }

    /** This element or the nearest one above it that passes the test. */
    closest(test) {
        for (let el = this; el; el = el.parent) if (test(el)) return el;
        return undefined;
    }

    /** All the text inside, with entities decoded. */
    text() {
        let result = "";
        for (const node of this.nodes)
            result += typeof node === "string" ? node : node.text();
        return result;
    }
}

// A quote that does not follow a = is part of a name, for browsers and for Bloom. So title="the "big" cat" has the
// attributes title, big" and cat".
const ATTRIBUTE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

const parseAttributes = (text) => {
    const attrs = {};
    for (const match of text.matchAll(ATTRIBUTE)) {
        const name = match[1].toLowerCase();
        // A browser and Bloom both keep the first of two attributes with one name.
        if (!(name in attrs))
            attrs[name] = decodeEntities(
                match[2] ?? match[3] ?? match[4] ?? "",
            );
    }
    return attrs;
};

// A tag's text runs to the first > that is outside a quoted value.
const TAG =
    /<(\/?)([a-zA-Z][^\s/>]*)((?:[^>=]|=(?!\s*["'])|=\s*"[^"]*"|=\s*'[^']*')*)>/y;

/**
 * Parse a book's HTML.
 * @returns {{root: El, problems: {kind: string, tag: string, line: number, el?: El, closedBy?: string}[]}}
 *   `root` is a made-up element that holds the document's top-level elements. A problem's `kind` is
 *   "unclosed" (an element whose end tag is missing), "stray-end-tag" (an end tag that closes
 *   nothing) or "self-closed" (such as `<div/>`, which a browser reads as an opening tag).
 */
export const parseHtml = (html) => {
    const root = new El("#root", {}, undefined, 1);
    const problems = [];
    let current = root;
    let line = 1;
    let counted = 0; // how much of the text the line count has covered
    const lineAt = (index) => {
        for (
            let next = html.indexOf("\n", counted);
            next !== -1 && next < index;
            next = html.indexOf("\n", next + 1)
        ) {
            line++;
            counted = next + 1;
        }
        return line;
    };
    const addText = (text) => {
        if (text) current.nodes.push(decodeEntities(text));
    };

    let at = 0;
    while (at < html.length) {
        const lt = html.indexOf("<", at);
        if (lt === -1) {
            addText(html.slice(at));
            break;
        }
        if (lt > at) addText(html.slice(at, lt));

        if (html.startsWith("<!--", lt)) {
            const end = html.indexOf("-->", lt + 4);
            at = end === -1 ? html.length : end + 3;
            continue;
        }
        if (html[lt + 1] === "!" || html[lt + 1] === "?") {
            const end = html.indexOf(">", lt);
            at = end === -1 ? html.length : end + 1;
            continue;
        }

        TAG.lastIndex = lt;
        const match = TAG.exec(html);
        if (!match) {
            // A bare < in the text, which browsers show as it is.
            addText("<");
            at = lt + 1;
            continue;
        }
        at = TAG.lastIndex;
        const tag = match[2].toLowerCase();

        if (match[1]) {
            if (VOID_ELEMENTS.has(tag)) continue; // Bloom repairs </br>
            let open = current;
            while (open !== root && open.tag !== tag) open = open.parent;
            if (open === root) {
                problems.push({ kind: "stray-end-tag", tag, line: lineAt(lt) });
                continue;
            }
            for (let el = current; el !== open; el = el.parent) {
                if (!OPTIONAL_END_TAG.has(el.tag))
                    problems.push({
                        kind: "unclosed",
                        tag: el.tag,
                        line: el.line,
                        el,
                        closedBy: `</${tag}> on line ${lineAt(lt)}`,
                    });
            }
            current = open.parent;
            continue;
        }

        const selfClosed = match[3].endsWith("/");
        const el = new El(
            tag,
            parseAttributes(selfClosed ? match[3].slice(0, -1) : match[3]),
            current,
            lineAt(lt),
        );
        current.children.push(el);
        current.nodes.push(el);
        if (VOID_ELEMENTS.has(tag)) continue;
        if (selfClosed) {
            // Inside a drawing (svg) or a formula (math) this is the normal form.
            if (!el.closest((e) => e.tag === "svg" || e.tag === "math"))
                problems.push({ kind: "self-closed", tag, line: el.line, el });
            continue;
        }
        if (RAW_TEXT_ELEMENTS.has(tag)) {
            const endTag = new RegExp(`</${tag}\\s*>`, "gi");
            endTag.lastIndex = at;
            const end = endTag.exec(html);
            const text = html.slice(at, end ? end.index : html.length);
            el.nodes.push(
                tag === "textarea" || tag === "title"
                    ? decodeEntities(text)
                    : text,
            );
            if (!end)
                problems.push({ kind: "unclosed", tag, line: el.line, el });
            at = end ? endTag.lastIndex : html.length;
            continue;
        }
        current = el;
    }
    for (let el = current; el !== root; el = el.parent) {
        if (!OPTIONAL_END_TAG.has(el.tag))
            problems.push({
                kind: "unclosed",
                tag: el.tag,
                line: el.line,
                el,
                closedBy: "the end of the file",
            });
    }
    return { root, problems };
};

/** Read an inline style attribute into property → value, with property names in lower case. */
export const parseStyle = (style) => {
    const result = {};
    // Do not split at a ; inside quotes or parentheses, as in url('data:image/png;base64,...').
    for (const declaration of (style ?? "").match(
        /(?:[^;"'(]|"[^"]*"|'[^']*'|\((?:[^()"']|"[^"]*"|'[^']*')*\)|\()+/g,
    ) ?? []) {
        const colon = declaration.indexOf(":");
        if (colon === -1) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        if (property) result[property] = declaration.slice(colon + 1).trim();
    }
    return result;
};
