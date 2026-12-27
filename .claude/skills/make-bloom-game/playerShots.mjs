// Play a book's pages in bloom-player and save screenshots to look at.
//
//   node playerShots.mjs <player dist folder> <book's .htm> <output folder> [<page id> ...]
//
// The player dist folder holds bloomplayer.htm: `dist` of a bloom-player checkout after
// `pnpm build:standalone`, or `package/dist` of an unpacked `npm pack bloom-player@games-2027`.
// The book's .htm is the one in a book folder, or index.htm of an unzipped .bloompub.
//
// It saves <n>-<start of the page's id>-1-start.png for every page of the book, or for the pages with these ids. It plays each game
// page wrong, up to the last try, and right, saves a screenshot of each state (playGamePage.mjs), and prints
// what the page showed. It says "NOT PLAYED" for a page with a script and for the older choice and quiz pages.
// Play those with a script of your own that imports openBook from this file: example-playMoneyGame.mjs is one.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { devices, launchBrowser, serveFolders } from "./bookServer.mjs";
import { playGamePage } from "./playGamePage.mjs";

const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../..",
);

// What a script of your own needs beside openBook.
export { check, describe, dragTo, press } from "./playGamePage.mjs";

/**
 * Serve the player and one book, and start a headless browser. `show(pageId)` opens the book at that
 * page and returns the Playwright page; `shown(p)` is the .bloom-page that the player shows.
 * `turnTo(pageId)` opens the page before it and turns forward, as a reader comes to a page. Use it
 * to hear a recording or see a video play: Chrome can refuse to play one on a page opened directly.
 */
export async function openBook(playerDist, bookHtm) {
    const server = await serveFolders({
        // Bloom itself serves these fonts, and the player looks for them beside itself. Without them, a book
        // in ABeeZee shows in a serif font. This path comes first, because the first match is used.
        "/player/host/fonts/": path.join(repoRoot, "DistFiles", "fonts"),
        "/player/": playerDist,
        "/book/": path.dirname(bookHtm),
    });
    const browser = await launchBrowser();
    const bookUrl = "/book/" + path.basename(bookHtm);
    const book = {
        // The ids of the book's pages, in the order of the book.
        pageIds: [
            ...readFileSync(bookHtm, "utf8").matchAll(
                /<div\b[^>]*\bclass="[^"]*\bbloom-page\b[^>]*>/g,
            ),
        ].map((m) => m[0].match(/\sid="([^"]*)"/)[1]),
        shown: (p) => p.locator(".swiper-slide-active .bloom-page"),
        show: async (pageId) => {
            const p = await browser.newPage({
                viewport: { width: 1280, height: 760 },
                // bloom-player can throw while it sizes a page for a browser that says it is
                // "HeadlessChrome".
                userAgent: devices["Desktop Chrome"].userAgent,
            });
            const query = new URLSearchParams({ url: `${bookUrl}#${pageId}` });
            await p.goto(`${server.origin}/player/bloomplayer.htm?${query}`);
            await p.locator(".swiper-slide-active .bloom-page").waitFor();
            // The player ignores page turns and holds its start page for about half a second after
            // it opens a book, and nothing in the page says when that ends.
            await p.waitForTimeout(1000);
            // When Chrome refuses to play the page's recording, the player covers the page with a big
            // play button, which would take the first click meant for the game.
            const bigPlayButton = p.locator(".bigButtonOverlay .bigPlayButton");
            if (await bigPlayButton.isVisible()) {
                await bigPlayButton.click();
                await bigPlayButton.waitFor({ state: "hidden" });
            }
            return p;
        },
        turnTo: async (pageId) => {
            const before = book.pageIds[book.pageIds.indexOf(pageId) - 1];
            const p = await book.show(before);
            await p.keyboard.press("ArrowRight");
            await p
                .locator(`.swiper-slide-active .bloom-page[id="${pageId}"]`)
                .waitFor();
            // The page is still sliding in, and nothing in it says when that ends.
            await p.waitForTimeout(1000);
            return p;
        },
        close: async () => {
            await browser.close();
            server.close();
        },
    };
    return book;
}

async function main([playerDist, bookHtm, out, ...only]) {
    mkdirSync(out, { recursive: true });
    const book = await openBook(playerDist, bookHtm);
    const unknown = only.filter((id) => !book.pageIds.includes(id));
    if (unknown.length) console.log("NOT IN THE BOOK:", unknown.join(" "));
    const todo = [...book.pageIds.entries()].filter(
        ([, id]) => !only.length || only.includes(id),
    );
    const playPage = async (i, id) => {
        // The id keeps two pages apart when pages were added between two runs.
        const n = `${String(i).padStart(2, "0")}-${id.slice(0, 8)}`;
        const opened = [];
        const open = async () => {
            const p = await book.show(id);
            opened.push(p);
            return { p, page: book.shown(p) };
        };
        const shot = async (p, _page, name) => {
            await p.mouse.move(2, 2);
            await p.screenshot({ path: path.join(out, `${n}-${name}.png`) });
        };
        try {
            const { p, page } = await open();
            // The player leaves out some pages, such as an empty back cover, and opens another instead.
            if ((await page.getAttribute("id")) !== id)
                return console.log(n, id, "the player does not show this page");
            if (!(await page.getAttribute("data-activity"))) {
                await shot(p, page, "1-start");
                return console.log(n, id, "an ordinary page");
            }
            console.log(n, id, await playGamePage(open, shot));
        } catch (e) {
            console.log(n, id, "FAILED:", e.message.split("\n")[0]);
        } finally {
            for (const p of opened) await p.close();
        }
    };
    // Four pages at a time.
    await Promise.all(
        [0, 1, 2, 3].map(async () => {
            for (let next; (next = todo.shift()); ) await playPage(...next);
        }),
    );
    await book.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    await main(process.argv.slice(2));
