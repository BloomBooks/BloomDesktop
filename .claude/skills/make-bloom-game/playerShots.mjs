// Play a book's pages in bloom-player and save screenshots to look at.
//
//   node playerShots.mjs <player dist folder> <book's .htm> <output folder>
//
// The player dist folder holds bloomplayer.htm: `dist` of a bloom-player checkout after
// `pnpm build:standalone`, or `package/dist` of an unpacked `npm pack bloom-player@games-2027`.
// The book's .htm is the one in a book folder, or index.htm of an unzipped .bloompub.
//
// For every page of the book it saves <n>-1-start.png. On a game page that it can play it then saves
// <n>-2-wrong.png and <n>-3-right.png (the finished page), and prints what the page showed:
// - Multiple Choice: a wrong choice (or, when every choice is right, all but one), then exactly the
//   right ones;
// - Order Words: Check with no word moved, then the words in their right order;
// - a drag page with targets and no script: Check with no piece moved, then the pieces on their own
//   targets (as many as data-target-count or data-target-holds asks).
// It says "NOT PLAYED" for any other game page (a script, the older choice and quiz pages). Play those
// with a script of your own that imports openBook and dragTo from this file.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { orderWords } from "./orderWords.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const mimeTypes = {
    ".htm": "text/html",
    // A widget page shows its index.html in an iframe.
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".webm": "video/webm",
    ".mp4": "video/mp4",
};

// Playwright, from the package that Bloom's own component tests use, as run-bloom's helpers load it.
const { chromium, devices } = createRequire(
    path.resolve(
        here,
        "../../../src/BloomBrowserUI/react_components/component-tester/package.json",
    ),
)("playwright");

/**
 * Serve the player and one book, and start a headless browser. `show(pageId)` opens the book at that
 * page and returns the Playwright page; `shown(p)` is the .bloom-page that the player shows.
 * `turnTo(pageId)` opens the page before it and turns forward, as a reader comes to a page. Use it
 * to hear a recording or see a video play: Chrome can refuse to play one on a page opened directly.
 */
export async function openBook(playerDist, bookHtm) {
    const roots = { "/player/": playerDist, "/book/": path.dirname(bookHtm) };
    const server = createServer((req, res) => {
        const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
        const prefix = Object.keys(roots).find((p) => url.startsWith(p));
        const file =
            prefix && path.join(roots[prefix], url.slice(prefix.length));
        if (!file || !existsSync(file) || !statSync(file).isFile()) {
            res.writeHead(404).end();
            return;
        }
        const type = mimeTypes[path.extname(file).toLowerCase()];
        res.writeHead(200, type ? { "Content-Type": type } : {});
        res.end(readFileSync(file));
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        // Any free port, so that this never answers for, or plays, another program's pages.
        server.listen(0, "127.0.0.1", resolve);
    });
    const browser = await chromium.launch();
    const bookUrl = "/book/" + path.basename(bookHtm);
    const book = {
        // The ids of the book's pages, in the order of the book.
        pageIds: [
            ...readFileSync(bookHtm, "utf8").matchAll(
                /<div[^>]*class="bloom-page[^>]*>/g,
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
            await p.goto(
                `http://127.0.0.1:${server.address().port}/player/bloomplayer.htm?${query}`,
            );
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

/** Drag the middle of one element to the middle of another with the real mouse. */
export async function dragTo(p, from, to) {
    const middle = async (locator) => {
        const box = await locator.boundingBox();
        return [box.x + box.width / 2, box.y + box.height / 2];
    };
    const [end, start] = [await middle(to), await middle(from)];
    await p.mouse.move(...start);
    await p.mouse.down();
    await p.mouse.move(...end, { steps: 12 });
    await p.mouse.up();
}

/** What the page shows: its result ("playing", "wrong", "correct" or "solution") and its buttons. */
export async function describe(page) {
    return page.evaluate((el) => {
        const classes = el.parentElement.classList;
        const result = ["solution", "correct", "wrong"].find((r) =>
            classes.contains(`drag-activity-${r}`),
        );
        const buttons = [
            "check-button",
            "try-again-button",
            "show-correct-button",
            "game-play-again-button",
            "game-next-button",
        ].filter((c) => el.querySelector("." + c)?.checkVisibility());
        return `${result ?? "playing"} [${buttons.join(", ")}]`;
    });
}

// The two answers for a page that this script can play, as functions that make each on a fresh page.
async function findAnswers(page) {
    if (await page.getAttribute("data-game-script")) return undefined;
    const activity = await page.getAttribute("data-activity");
    if (activity === "multiple-choice") {
        const right = page.locator(".game-choice.game-choice-correct");
        const wrong = page.locator(".game-choice:not(.game-choice-correct)");
        // A press near the choice's left edge, off any video in it.
        const click = (choice) => choice.click({ position: { x: 8, y: 8 } });
        return {
            wrong: async () => {
                if (await wrong.count()) return click(wrong.first());
                for (const choice of (await right.all()).slice(1))
                    await click(choice);
            },
            right: async () => {
                for (const choice of await right.all()) await click(choice);
            },
        };
    }
    if (activity === "drag-sort-sentence")
        return {
            wrong: async () => {},
            right: (p) => orderWords(p, page).arrange(),
        };
    const targets = page.locator("[data-target-of]");
    if (!activity?.startsWith("drag-") || !(await targets.count()))
        return undefined;
    return {
        wrong: async () => {},
        right: async (p) => {
            const taken = new Map();
            for (const target of await targets.all()) {
                const id = await target.getAttribute("data-target-of");
                const pieces = page.locator(`[data-draggable-id="${id}"]`);
                // Places that share an id take one piece of it each.
                const places = page.locator(`[data-target-of="${id}"]`);
                if ((await places.count()) > 1) {
                    const nth = taken.get(id) ?? 0;
                    taken.set(id, nth + 1);
                    await dragTo(p, pieces.nth(nth), places.nth(nth));
                    continue;
                }
                const wanted =
                    (await target.getAttribute("data-target-count")) ??
                    (await target.getAttribute("data-target-holds"));
                const most = parseInt(wanted ?? "", 10) || Infinity;
                // The last piece first: in a pile, it lies on top.
                for (const piece of (await pieces.all())
                    .reverse()
                    .slice(0, most))
                    await dragTo(p, piece, target);
            }
        },
    };
}

async function main([playerDist, bookHtm, out]) {
    mkdirSync(out, { recursive: true });
    const book = await openBook(playerDist, bookHtm);
    for (const [i, id] of book.pageIds.entries()) {
        const n = String(i).padStart(2, "0");
        let p = await book.show(id);
        // The player leaves out some pages, such as an empty back cover, and opens another instead.
        if ((await book.shown(p).getAttribute("id")) !== id) {
            console.log(n, id, "the player does not show this page");
            await p.close();
            continue;
        }
        await p.screenshot({ path: path.join(out, `${n}-1-start.png`) });
        const isGame = await book.shown(p).getAttribute("data-activity");
        const answers = await findAnswers(book.shown(p));
        const results = [];
        for (const [step, name] of [
            [2, "wrong"],
            [3, "right"],
        ]) {
            if (!answers) break;
            // A fresh page for each answer, so that one never depends on what Try Again does.
            await p.close();
            p = await book.show(id);
            await (await findAnswers(book.shown(p)))[name](p);
            await book.shown(p).locator(".check-button").click();
            await p.waitForTimeout(500); // let the result pictures draw
            results.push(`${name} -> ${await describe(book.shown(p))}`);
            await p.screenshot({
                path: path.join(out, `${n}-${step}-${name}.png`),
            });
        }
        if (isGame) console.log(n, id, results.join("; ") || "NOT PLAYED");
        await p.close();
    }
    await book.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    await main(process.argv.slice(2));
