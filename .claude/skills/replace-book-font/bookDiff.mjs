// Compares two versions of a Bloom book .htm by meaning rather than by line:
//   - head <meta> values and stylesheet links
//   - the userModifiedStyles rules
//   - per page (by id): page classes, and for every bloom-editable (keyed by data-book or position+lang)
//     its text, its classes, and its style attribute
//   - image sources per page
// Usage: node bookDiff.mjs <old.htm> <new.htm>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../..",
);
const require = createRequire(
    path.join(repoRoot, "src/BloomBrowserUI/package.json"),
);
const { JSDOM } = require("jsdom");

const load = (p) => new JSDOM(readFileSync(p, "utf8")).window.document;
const [a, b] = process.argv.slice(2).map(load);

const norm = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const classes = (el) => [...el.classList].sort().join(" ");
const out = [];
const cmp = (label, x, y) => {
    if (norm(x) !== norm(y))
        out.push(`${label}\n    - ${norm(x)}\n    + ${norm(y)}`);
};

const metas = (d) =>
    Object.fromEntries(
        [...d.querySelectorAll("head meta[name]")].map((m) => [
            m.getAttribute("name"),
            m.getAttribute("content"),
        ]),
    );
const [ma, mb] = [metas(a), metas(b)];
for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)]))
    cmp(`meta ${k}`, ma[k], mb[k]);

const links = (d) =>
    [...d.querySelectorAll("head link[rel=stylesheet]")]
        .map((l) => l.getAttribute("href"))
        .join(", ");
cmp("stylesheet links", links(a), links(b));

const userStyles = (d) =>
    d.querySelector('style[title="userModifiedStyles"]')?.textContent ?? "";
const rules = (s) =>
    new Set(
        s
            .replace(/\/\*<!\[CDATA\[\*\/|\/\*\]\]>\*\//g, "")
            .split("}")
            .map(norm)
            .filter(Boolean),
    );
const [ra, rb] = [rules(userStyles(a)), rules(userStyles(b))];
for (const r of ra)
    if (!rb.has(r)) out.push(`userModifiedStyles removed: ${r}}`);
for (const r of rb)
    if (!ra.has(r)) out.push(`userModifiedStyles added:   ${r}}`);

// data-div
const dataDiv = (d) =>
    Object.fromEntries(
        [...d.querySelectorAll("#bloomDataDiv > [data-book]")].map((e) => [
            `${e.getAttribute("data-book")}[${e.getAttribute("lang")}]`,
            norm(e.textContent) +
                (e.getAttribute("src") ? ` src=${e.getAttribute("src")}` : ""),
        ]),
    );
const [da, db] = [dataDiv(a), dataDiv(b)];
for (const k of new Set([...Object.keys(da), ...Object.keys(db)]))
    cmp(`dataDiv ${k}`, da[k], db[k]);

const pages = (d) =>
    Object.fromEntries(
        [...d.querySelectorAll(".bloom-page")].map((p) => [p.id, p]),
    );
const [pa, pb] = [pages(a), pages(b)];
for (const id of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const x = pa[id];
    const y = pb[id];
    const label =
        (y ?? x).getAttribute("data-page-label") ??
        (y ?? x).querySelector(".pageLabel")?.textContent ??
        "";
    if (!x || !y) {
        out.push(`page ${id} (${label}) ${x ? "removed" : "added"}`);
        continue;
    }
    cmp(`page ${label} [${id.slice(0, 8)}] classes`, classes(x), classes(y));
    const eds = (p) => {
        const counts = {};
        return Object.fromEntries(
            [...p.querySelectorAll(".bloom-editable")].map((e) => {
                const key = `${e.getAttribute("data-book") ?? e.closest(".bloom-translationGroup")?.className.match(/\S+-style/)?.[0] ?? "box"}[${e.getAttribute("lang")}]`;
                counts[key] = (counts[key] ?? 0) + 1;
                return [`${key}#${counts[key]}`, e];
            }),
        );
    };
    const [ea, eb] = [eds(x), eds(y)];
    for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
        const e1 = ea[k];
        const e2 = eb[k];
        if (!e1 || !e2) {
            out.push(
                `page ${label}: editable ${k} ${e1 ? "removed" : "added"}: ${norm((e1 ?? e2).textContent).slice(0, 80)}`,
            );
            continue;
        }
        cmp(`page ${label}: ${k} text`, e1.textContent, e2.textContent);
        cmp(`page ${label}: ${k} classes`, classes(e1), classes(e2));
        cmp(
            `page ${label}: ${k} style`,
            e1.getAttribute("style"),
            e2.getAttribute("style"),
        );
        cmp(
            `page ${label}: ${k} group style`,
            e1.closest(".bloom-translationGroup")?.getAttribute("style"),
            e2.closest(".bloom-translationGroup")?.getAttribute("style"),
        );
    }
    const imgs = (p) =>
        [...p.querySelectorAll("img")]
            .map((i) => i.getAttribute("src"))
            .join(", ");
    cmp(`page ${label}: images`, imgs(x), imgs(y));
}
console.log(out.join("\n") || "no differences");
