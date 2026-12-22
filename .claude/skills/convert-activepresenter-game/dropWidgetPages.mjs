// Take the widget pages out of the new book, and mend the links between its pages, with Bloom closed. In a Bloom without BloomDesktop PR 9431, a
// widget page can freeze the Edit tab within seconds, because the page list runs a hidden copy of the widget.
//
//   node dropWidgetPages.mjs <folder of the NEW book>
//
// The folder is what makeDerivative.mjs printed. Never give it the downloaded original. For each page it
// prints the page's id and the id of the page before it, which is where the first game page goes
// (insertAfterPageId in a buildPages.mjs list).
//
// Bloom gives the pages of a new book new ids, and leaves the links between them (a menu, a way back) with the
// old ones. Each page's data-pagelineage ends with its old id, so this can point them at the new pages. A link
// to a page that is not there, such as a widget page, is listed: set it when the game pages have ids.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const folder = path.resolve(process.argv[2]);
const htm = path.join(
    folder,
    readdirSync(folder).find((n) => n.endsWith(".htm")),
);
let html = readFileSync(htm, "utf8");

/** Each page's opening tag: where it starts, its id, and whether it is a widget page. */
const findPages = () =>
    [...html.matchAll(/<div\b[^>]*\bclass="[^"]*\bbloom-page\b[^>]*>/g)].map(
        (m) => ({
            start: m.index,
            id: m[0].match(/\sid="([^"]*)"/)[1],
            oldId: m[0]
                .match(/\sdata-pagelineage="([^"]*)"/)?.[1]
                .split(";")
                .pop(),
            isWidget: m[0].includes('data-activity="iframe"'),
        }),
    );

/** Where the div that starts at `start` ends. */
const findEnd = (start) => {
    let depth = 0;
    const tag = /<div\b|<\/div>/g;
    tag.lastIndex = start;
    for (let m; (m = tag.exec(html)); ) {
        depth += m[0] === "</div>" ? -1 : 1;
        if (depth === 0) return tag.lastIndex;
    }
    throw new Error("a page's div never ends");
};

let dropped = 0;
for (let i; (i = findPages().findIndex((p) => p.isWidget)) >= 0; dropped++) {
    const pages = findPages();
    const { start, id } = pages[i];
    const end = findEnd(start);
    if (pages[i + 1] && end > pages[i + 1].start)
        throw new Error(`page ${id} runs into the next page`);
    html = html.slice(0, start) + html.slice(end).trimStart();
    console.log(`took out ${id}, which came after ${pages[i - 1]?.id}`);
}
if (!dropped) console.log("there is no widget page");

const pages = findPages();
const newIds = new Map(pages.map((p) => [p.oldId, p.id]));
let mended = 0;
const broken = new Set();
html = html.replace(/(\s(?:data-)?href="#)([^"]+)"/g, (link, start, id) => {
    if (pages.some((p) => p.id === id)) return link;
    if (newIds.has(id)) {
        mended++;
        return `${start}${newIds.get(id)}"`;
    }
    broken.add(id);
    return link;
});
console.log(`mended ${mended} links between pages`);
for (const id of broken)
    console.log(`a link still goes to ${id}, which is no page`);
writeFileSync(htm, html);
