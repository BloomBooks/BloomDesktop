// Play the games of a "read the word, tap its picture" book in one player, with the real mouse. It saves a
// screenshot of each state and prints, after each move, what shows and what was heard. The two players must print
// the same.
//
//   node playGame.mjs player <work folder> <output folder> <player dist folder> <the published book's index.htm>
//   node playGame.mjs tab <work folder> <output folder> <httpPort>
//
// It taps a picture before Play, a wrong one, every right one in order, one that is done, and one between two
// words, and then plays again.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as g from "../../make-bloom-game/bloomGame.mjs";
import {
    describe,
    openBook,
    press,
} from "../../make-bloom-game/playerShots.mjs";

const [where, work, out, playerOrPort, htm] = process.argv.slice(2);
const json = (name) => JSON.parse(readFileSync(path.join(work, name), "utf8"));
const list = json("pages.json");
const ids = json("pages.json.ids.json");
mkdirSync(out, { recursive: true });

/** Runs in a page: remember which sounds play. */
const listen = () => {
    window.soundsNow = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
        // currentSrc can still name the sound before this one.
        window.soundsNow.push(this.src || this.currentSrc);
        return play.call(this);
    };
};
const namesOf = (urls) =>
    urls
        .map((url) => decodeURIComponent(url.split("?")[0].split("/").pop()))
        .join(" ") || "nothing";

async function play(name, p, page, shot, sounds) {
    const inList = list.pages.find((x) => x.name === name);
    const words = JSON.parse(inList.attributes["data-game-tasks"]).length;
    const hasStray = inList.pictures.some(
        (x) => x.attributes?.["data-game-value"] === "0",
    );
    const wrongFor = (word) => (hasStray ? 0 : (word % words) + 1);
    const role = (r) => page().locator(`[data-game-role="${r}"]`);
    const choice = (value) =>
        page()
            .locator(`[data-game-role="choice"][data-game-value="${value}"]`)
            .first();
    const tap = async (locator) => {
        const r = await locator.boundingBox({ timeout: 4000 });
        await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2, {
            delay: 110,
        });
    };
    const log = [`== ${name}`];
    const say = async (move) => {
        const state = await page().evaluate((root) => {
            const showing = (start) =>
                [...root.querySelectorAll(`[data-game-role^="${start}"]`)]
                    .filter((e) => /-\d+$/.test(e.dataset.gameRole))
                    .filter((e) => e.checkVisibility())
                    .map((e) => e.dataset.gameRole.split("-")[1])
                    .join("") || "-";
            const word = [
                ...root.querySelectorAll(
                    '[data-game-role="word-box"] .bloom-editable',
                ),
            ].find((e) => e.checkVisibility());
            return `"${word.textContent.trim()}" scene ${showing("scene-")} sentence ${showing("sentence-")} done ${root.querySelectorAll("[data-tap-done]").length}`;
        });
        log.push(
            `${move}: ${state} ${await describe(page())}; heard ${await sounds()}`,
        );
    };
    try {
        await p.waitForTimeout(1500);
        await shot(`${name}-1-start`);
        await say("start");
        await tap(choice(1));
        await p.waitForTimeout(500);
        await say("a picture before Play");
        await tap(role("play"));
        for (let word = 1; word <= words; word++) {
            await p.waitForTimeout(1200);
            if (word === 1) await shot(`${name}-2-word`);
            await say(`word ${word}`);
            if (word === 1) {
                await tap(choice(wrongFor(word)));
                await p.waitForTimeout(700);
                await shot(`${name}-3-wrong`);
                await say("a wrong picture");
            }
            if (word === 3) {
                await tap(choice(2));
                await p.waitForTimeout(500);
                await say("a picture that is done");
            }
            await tap(choice(word));
            await p.waitForTimeout(2300);
            await shot(`${name}-4-right-${word}`);
            await say(`right ${word}`);
            if (word === 1) {
                await tap(choice(wrongFor(word)));
                await p.waitForTimeout(400);
                await say("a wrong picture before Next");
            }
            if (word < words) await press(p, page(), "next");
        }
        await press(p, page(), "playAgain");
        await p.waitForTimeout(1500);
        await shot(`${name}-5-play-again`);
        await say("Play again");
    } catch (e) {
        log.push(`FAILED: ${e.message.split("\n")[0]}`);
        await shot(`${name}-failed`);
        process.exitCode = 1;
    }
    console.log(log.join("\n"));
}

if (where === "player") {
    const book = await openBook(playerOrPort, htm);
    await Promise.all(
        Object.entries(ids).map(async ([name, id]) => {
            const p = await book.show(id);
            await p.evaluate(listen);
            await play(
                name,
                p,
                () => book.shown(p),
                async (n) => {
                    await p.mouse.move(2, 2);
                    await p.screenshot({ path: path.join(out, `${n}.png`) });
                },
                async () =>
                    namesOf(await p.evaluate(() => window.soundsNow.splice(0))),
            );
        }),
    );
    await book.close();
} else {
    const b = await g.openBook(
        Number(playerOrPort),
        list.collectionFile,
        list.bookId,
    );
    const oldZoom = await g.setZoom(b.page, 110);
    const page = () => g.pageFrame(b.page).locator(".bloom-page").first();
    for (const [name, id] of Object.entries(ids)) {
        await g.goToPage(b.page, id);
        await g.showGameTool(b.page);
        await b.page.waitForTimeout(1000);
        for (const frame of b.page.frames())
            await frame.evaluate(listen).catch(() => {});
        await g.gameTab(b.page, "Play");
        await play(
            name,
            b.page,
            page,
            async (n) => {
                await b.page.mouse.move(5, 700);
                await page().screenshot({ path: path.join(out, `${n}.png`) });
            },
            async () => {
                const all = [];
                for (const frame of b.page.frames())
                    all.push(
                        ...(await frame
                            .evaluate(() => (window.soundsNow ?? []).splice(0))
                            .catch(() => [])),
                    );
                return namesOf(all);
            },
        );
        await g.gameTab(b.page, "Start");
    }
    await g.goToPage(b.page, list.insertAfterPageId);
    await g.setZoom(b.page, oldZoom);
    await b.close();
    process.exit(process.exitCode ?? 0);
}
