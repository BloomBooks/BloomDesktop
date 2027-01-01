// The nodes of a page file as parse5 makes them: their attributes and classes, and finding one among many.

export const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
export const classes = (node) => (attr(node, "class") ?? "").split(/\s+/).filter(Boolean);
export const has = (node, name) => classes(node).includes(name);
export const kids = (node) => (node.childNodes ?? []).filter((n) => n.tagName);
/** Every element below the node that passes the test, in the order of the file. */
export const all = (node, test) =>
    kids(node).flatMap((k) => [...(test(k) ? [k] : []), ...all(k, test)]);
/** The node or the nearest one above it that passes the test. */
export function closest(node, test) {
    for (let n = node; n; n = n.parentNode) if (test(n)) return n;
    return undefined;
}
/** All the text in a node, as the file has it. */
export const rawText = (node) =>
    node.nodeName === "#text" ? node.value : (node.childNodes ?? []).map(rawText).join("");
