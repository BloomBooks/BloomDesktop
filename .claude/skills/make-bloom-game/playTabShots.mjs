// Play a book's game pages in the Play tab of a running Bloom, and save screenshots to look at.
//
//   node playTabShots.mjs <httpPort> <.bloomCollection file> <bookInstanceId> <output folder> [<page id> ...]
//
// It plays the pages with these ids, or every game page of the book, as playerShots.mjs does in
// bloom-player, and saves the same screenshots under the same names, so that the two can be put side by
// side. It also saves the Start, Correct and Wrong tabs. About 12 seconds a page.
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as g from "./bloomGame.mjs";
import { playGamePage } from "./playGamePage.mjs";

const [port, collectionFile, bookId, out, ...only] = process.argv.slice(2);
if (!Number(port))
    throw new Error(
        `"${port}" is no port. Is your Bloom running? See launcherControl.mjs --status --json`,
    );
mkdirSync(out, { recursive: true });
const b = await g.openBook(Number(port), collectionFile, bookId);
const folder = await g.findBookFolder(b.page, bookId);
const htm = path.join(
    folder,
    readdirSync(folder).find((name) => name.endsWith(".htm")),
);
const tags = readFileSync(htm, "utf8").match(
    /<div[^>]*class="[^"]*\bbloom-page\b[^>]*>/g,
);
// The whole page must be in the window, for the mouse and the screenshots.
const oldZoom = await g.setZoom(b.page, 110);
const page = () => g.pageFrame(b.page).locator(".bloom-page").first();
for (const [i, tag] of tags.entries()) {
    const id = tag.match(/\sid="([^"]*)"/)[1];
    if (only.length ? !only.includes(id) : !/data-tool-id="game"/.test(tag))
        continue;
    // The id keeps two pages apart when pages were added between two runs.
    const n = `${String(i).padStart(2, "0")}-${id.slice(0, 8)}`;
    const shot = async (_p, _page, name) => {
        await b.page.mouse.move(5, 700); // off the page and the tabs, which show a hover
        await page().screenshot({ path: path.join(out, `${n}-${name}.png`) });
    };
    try {
        await g.goToPage(b.page, id);
        await g.showGameTool(b.page);
        for (const tab of ["Start", "Correct", "Wrong"]) {
            await g.gameTab(b.page, tab);
            await shot(b.page, page(), `0-tab-${tab.toLowerCase()}`);
        }
        const open = async () => {
            // Leaving Play puts the page back as the author made it.
            await g.gameTab(b.page, "Start");
            await g.gameTab(b.page, "Play");
            await b.page.waitForTimeout(500);
            return { p: b.page, page: page() };
        };
        console.log(n, id, await playGamePage(open, shot));
    } catch (e) {
        console.log(n, id, "FAILED:", e.message.split("\n")[0]);
    }
    await g.gameTab(b.page, "Start").catch(() => {}); // never leave a page on Play: see showGameTool
}
await g.setZoom(b.page, oldZoom);
await b.close();
process.exit(0);
