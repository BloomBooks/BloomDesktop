// Give the game pages of a "read the word, tap its picture" book what a list for buildPages.mjs cannot say: what
// belongs on the Correct tab, and the look of the boxes. Run it after every build of pages.json.
//
//   node dressGamePages.mjs <httpPort> <work folder>
import { readFileSync } from "node:fs";
import path from "node:path";
import * as g from "../../make-bloom-game/bloomGame.mjs";

const [port, work] = process.argv.slice(2);
const inWork = (name) => path.join(work, name);
const json = (name) => JSON.parse(readFileSync(inWork(name), "utf8"));
const list = json("pages.json");
const looks = json("looks.json");
const games = Object.values(json("pages.json.ids.json"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await g.openBook(Number(port), list.collectionFile, list.bookId);
const frame = () => g.pageFrame(b.page);

for (const [i, id] of games.entries()) {
    await g.goToPage(b.page, id);
    await wait(1200);
    await frame().evaluate(({ color, border }) => {
        // The word stands on the scene itself, with no box.
        const isBare = color === "transparent";
        document
            .querySelectorAll(".bloom-page img")
            .forEach((img) => img.classList.add("bloom-opaque"));
        for (const e of document.querySelectorAll("[data-game-role]")) {
            const role = e.getAttribute("data-game-role");
            const look = (css) => {
                e.style.cssText += css;
                for (const box of e.querySelectorAll("[data-bubble-alternate]"))
                    box.setAttribute(
                        "data-bubble-alternate",
                        JSON.stringify({
                            lang: box.lang,
                            style: e.getAttribute("style"),
                            tails: [],
                        }).replaceAll('"', "`"),
                    );
            };
            if (/^(scene|word|sentence)-\d|^sentence-box$/.test(role))
                e.classList.add("drag-item-correct");
            if (/^word-\d/.test(role))
                look(
                    `background-color: ${isBare ? "rgb(250, 222, 140)" : color}; border-radius: 7px;`,
                );
            if (role === "word-box" && !isBare)
                // A border is saved, but no player draws it.
                look(
                    `background-color: ${color}; border-radius: 7px; box-shadow: ${border} 0px 0px 0px 2px;`,
                );
            if (/^sentence-\d/.test(role))
                look("background-color: white; border-radius: 8px;");
        }
    }, looks[i]);
    await wait(2500);
    console.log(`game ${i + 1}: ok`);
}

await g.goToPage(b.page, list.insertAfterPageId);
await b.close();
process.exit(0);
