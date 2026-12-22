// Make the ordinary pages of a book (a story, teaching, a menu, closing words) from a list, in a running Bloom.
// buildPages.mjs makes the game pages. Run this after it, because these pages stand between them and link to them.
//
//   node buildCanvasPages.mjs <httpPort> <list> [<page name> ...]
//
// The first run adds the pages, and every later run fills the same ones again. Their ids are kept in
// <list>.ids.json. A list is a .json file, or an .mjs file whose default export is this object:
//
//   collectionFile, bookId, language    as in a list for buildPages.mjs
//   gamePages     that list's ids file, so that these pages can name the game pages
//   media         a folder whose files are copied to the book, with audio/ and video/ in it
//   pages         in the order to make them: { name, after, background, items }
//
// `after` is the page before it: a name from this list or the other, or a page's id. An item is as fillCanvasPage
// in bloomGame.mjs says, but its `href` can be such a name too.
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as g from "./bloomGame.mjs";

const [port, file, ...only] = process.argv.slice(2);
if (!Number(port))
    throw new Error(
        `"${port}" is no port. Is your Bloom running? See launcherControl.mjs --status --json`,
    );
const full = path.resolve(file);
const list = full.endsWith(".json")
    ? JSON.parse(readFileSync(full, "utf8"))
    : (await import(pathToFileURL(full).href)).default;
const idsFile = `${full}.ids.json`;
const ids = existsSync(idsFile)
    ? JSON.parse(readFileSync(idsFile, "utf8"))
    : {};
const games = list.gamePages
    ? JSON.parse(readFileSync(list.gamePages, "utf8"))
    : {};
const names = list.pages.map((p) => p.name);
const unknown = only.find((name) => !names.includes(name));
if (unknown) throw new Error(`the list has no page "${unknown}"`);
const idOf = (name) => {
    const id = ids[name] ?? games[name];
    if (id) return id;
    if (names.includes(name))
        throw new Error(`the page "${name}" must be made first`);
    return name;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await g.openBook(Number(port), list.collectionFile, list.bookId);
const folder = await g.findBookFolder(b.page, list.bookId);
for (const part of list.media ? ["", "audio", "video"] : []) {
    const from = path.join(list.media, part);
    if (!existsSync(from)) continue;
    mkdirSync(path.join(folder, part), { recursive: true });
    for (const name of readdirSync(from))
        if (statSync(path.join(from, name)).isFile())
            copyFileSync(path.join(from, name), path.join(folder, part, name));
}
const frame = () => g.pageFrame(b.page);
let last;
for (const page of list.pages) {
    if (only.length && !only.includes(page.name)) continue;
    if (!ids[page.name]) {
        ids[page.name] = await g.addCanvasPage(b.page, idOf(page.after));
        writeFileSync(idsFile, JSON.stringify(ids, null, 2));
    }
    last = idOf(page.after);
    await g.goToPage(b.page, ids[page.name]);
    await wait(1200);
    await frame().evaluate(g.fillCanvasPage, {
        language: list.language,
        background: page.background,
        items: page.items.map((item) =>
            item.href ? { ...item, href: idOf(item.href) } : item,
        ),
    });
    await g.markRecordings(frame());
    await wait(2500);
    if (page.items.some((item) => item.bubble)) {
        // Bloom draws a speech bubble only when the page is opened a second time.
        await g.goToPage(b.page, last);
        await g.goToPage(b.page, ids[page.name]);
        await wait(2500);
    }
    console.log(page.name, ids[page.name], "ok");
}
// Leave the last page, so that Bloom saves it.
if (last) await g.goToPage(b.page, last);
await b.close();
process.exit(0);
