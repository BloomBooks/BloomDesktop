// An example of a script of your own that plays scripted pages in bloom-player: Level 2 of the Ethiopian
// Money Game (public/testBooks in bloom-player), from its menu and back. On each page the player drags
// notes onto a table until they add up to the task's amount.
//
//   node example-playMoneyGame.mjs <player dist folder> <book's .htm> <output folder>
import { mkdirSync } from "node:fs";
import path from "node:path";
import { check, describe, dragTo, openBook, press } from "./playerShots.mjs";

const [dist, htm, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const book = await openBook(dist, htm);
const menu = "7e185b2f-cde2-4eca-969c-e9766cacc634";
const p = await book.show(menu);
const page = book.shown(p); // whichever page shows now
const idNow = () => page.getAttribute("id");
const score = () =>
    p.evaluate(() =>
        [...document.querySelectorAll(".game-score-numbers")]
            .filter((e) => {
                const r = e.getBoundingClientRect();
                return r.width && r.left >= 0 && r.right <= innerWidth;
            })
            .map((e) => e.textContent)
            .join(),
    );
const say = async (what) =>
    console.log(what, "|", await describe(page), "| score", await score());
// Do something that turns the page, and wait until the next page has slid in.
const turn = async (action) => {
    const before = await idNow();
    await action();
    for (let i = 0; i < 50 && (await idNow()) === before; i++)
        await p.waitForTimeout(100);
    await p.waitForTimeout(900);
};

await turn(() => page.locator('[data-game-role="level-2"]').click());
for (let n = 1; (await idNow()) !== menu; n++) {
    const [task] = JSON.parse(await page.getAttribute("data-game-tasks"));
    const notes = page.locator('[data-game-role="note"]');
    const worth = await notes.evaluateAll((all) =>
        all.map((e) => Number(e.getAttribute("data-game-value"))),
    );
    // Notes that add up to the amount, the largest first.
    const choose = (left, from) => {
        if (left === 0) return [];
        for (let i = from; i >= 0; i--) {
            const rest = worth[i] <= left && choose(left - worth[i], i - 1);
            if (rest) return [i, ...rest];
        }
    };
    const chosen = choose(task.values.target, worth.length - 1);
    const table = page.locator('[data-game-role="table"]');
    const put = (i) => dragTo(p, notes.nth(i), table);
    if (n === 1) {
        // One note is a wrong answer. This page's Try Again keeps it on the table.
        await put(chosen.shift());
        await check(p, page);
        await say(`${task.values.target}: one note`);
        await p.screenshot({ path: path.join(out, `${n}-wrong.png`) });
        await press(p, page, "tryAgain");
        await p.waitForTimeout(400);
    }
    for (const i of chosen) await put(i);
    await check(p, page);
    await say(`${task.values.target}: the right notes`);
    await p.screenshot({ path: path.join(out, `${n}-right.png`) });
    await turn(() => press(p, page, "next"));
}
console.log("back at the menu");
await book.close();
