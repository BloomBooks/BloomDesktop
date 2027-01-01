// Not a test: opens a book that an AI made or changed (assistant-jobs.manual.ts) in Bloom's BloomPUB preview, and
// plays its quizzes and games with the mouse, for the person or agent who judges it. It says what happened and takes
// pictures, and does not judge. The skill evaluate-ai-models runs it (its run.mjs).
// BLOOM_EVALS_RUN names a JSON file: { collection, book, folder }, where the folder is for the pictures.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kInstalledExeVariable } from "../fixtures/installedExe";
import {
    activePreviewPage,
    clickPreviewQuizAnswer,
    goToPreviewPage,
    waitForPreviewTurnToFinish,
} from "../helpers/bloomPlayer";
import { getPages, goToPage } from "../helpers/bookMaking";
import { selectBook, waitForCollectionReady } from "../helpers/collection";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const look: { collection: string; book: string; folder: string } = JSON.parse(
    fs.readFileSync(process.env.BLOOM_EVALS_RUN!, "utf8"),
);
// The trial Bloom, which has no source beside it. Here and not in the runner's environment, because with this variable
// Playwright's config collects only the tests of an installer.
process.env[kInstalledExeVariable] = process.env.BLOOM_EVALS_EXE;
test.use({ collectionName: look.collection });

const said: string[] = [];
const say = (text: string) => {
    said.push(text);
    fs.writeFileSync(Path.join(look.folder, "played.txt"), said.join("\n"));
};

/** Whether the game says that the answer is right or wrong. */
const verdict = async (gamePage: Locator) => {
    // Bloom Player puts them on what holds the page.
    const classes = await gamePage.evaluate(
        (page) => page.parentElement!.className,
    );
    if (classes.includes("drag-activity-correct")) return "RIGHT";
    return classes.includes("drag-activity-wrong") ? "WRONG" : "no verdict";
};

/** Drag with the mouse from the middle of one thing to the middle of another. */
async function drag(page: Page, from: Locator, to: Locator) {
    const start = await from.boundingBox();
    const end = await to.boundingBox();
    if (!start || !end)
        return say("  a thing or a target is not on the screen");
    await page.mouse.move(
        start.x + start.width / 2,
        start.y + start.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
        steps: 10,
    });
    // Rest there about as long as a person does, since words that make room take a moment to slide.
    for (let i = 0; i < 100; i++)
        await page.mouse.move(
            end.x + end.width / 2 + (i % 2),
            end.y + end.height / 2,
        );
    await page.mouse.up();
}

/** After a wrong answer, the reader has to click "Try Again" to go on, when the game has that button. */
async function tryAgain(gamePage: Locator) {
    const button = gamePage.locator(".try-again-button:visible").first();
    if (await button.count()) await button.click();
}

/** Play the game in which one puts the words of a sentence in order: first as they lie there, then the right way. */
async function playOrderGame(
    page: Page,
    game: Locator,
    picture: (name: string) => Promise<unknown>,
) {
    const sentence = game.locator(".drag-item-random-sentence").first();
    const answer = (await sentence.getAttribute("data-answer"))!.split(" ");
    const words = sentence.locator(".drag-item-order-word");
    const lying = async () =>
        (await words.allInnerTexts()).map((word) => word.trim());
    say(
        `  sentence: "${answer.join(" ")}", lying there: ${(await lying()).join(" ")}`,
    );
    await check(game);
    say(`  as they lie there: ${await verdict(game)}`);
    await picture("wrong");
    await tryAgain(game);
    // A word that is dropped on another takes its place. More tries than words would mean that it does not work.
    for (let tries = 0; tries < answer.length * 3; tries++) {
        const now = await lying();
        const at = answer.findIndex((word, i) => word !== now[i]);
        if (at < 0) break;
        const from = now.indexOf(answer[at], at);
        if (from < 0) {
            say(`  the words are now: ${now.join("|")}`);
            break;
        }
        await drag(page, words.nth(from), words.nth(at));
        // The words slide to their new places.
        await expect
            .poll(lying)
            .not.toEqual(now)
            .catch(() => undefined);
    }
    await check(game);
    say(
        `  put in order (${(await lying()).join(" ")}): ${await verdict(game)}`,
    );
    await picture("right");
}

/** Click the button that checks the answer, when the game has one. */
async function check(gamePage: Locator) {
    const button = gamePage.locator(".check-button:visible").first();
    if (await button.count()) await button.click();
}

async function playDragGame(
    page: Page,
    player: Frame,
    picture: (name: string) => Promise<unknown>,
) {
    const game = activePreviewPage(player);
    const thing = (id: string) => game.locator(`[data-draggable-id="${id}"]`);
    const target = (id: string) => game.locator(`[data-target-of="${id}"]`);
    const ids = await game
        .locator("[data-draggable-id]")
        .evaluateAll((all) =>
            all.map((e) => e.getAttribute("data-draggable-id")!),
        );
    const pairs: string[] = [];
    for (const id of ids) if (await target(id).count()) pairs.push(id);
    for (const id of ids) {
        const words = (await thing(id).innerText()).trim();
        const images = await thing(id)
            .locator("img")
            .evaluateAll((all) => all.map((e) => e.getAttribute("src")));
        say(
            `  thing ${id}: "${words}" ${images.join()} ${pairs.includes(id) ? "" : "(no target)"}`,
        );
    }
    // A thing without a target is a wrong answer to choose from. Without one, put each thing on the target of the next.
    const extra = ids.find((id) => !pairs.includes(id));
    if (extra || pairs.length > 1) {
        for (const [i, id] of pairs.entries())
            await drag(
                page,
                thing(i === 0 && extra ? extra : id),
                target(extra ? id : pairs[(i + 1) % pairs.length]),
            );
        await check(game);
        say(`  wrongly placed: ${await verdict(game)}`);
        await picture("wrong");
        await tryAgain(game);
        // The player puts nothing back by itself in some games, and then a new start is the way to go on.
        await player.locator(".swiper-button-prev").click();
        await waitForPreviewTurnToFinish(player);
        await player.locator(".swiper-button-next").click();
        await waitForPreviewTurnToFinish(player);
    }
    for (const id of pairs) await drag(page, thing(id), target(id));
    await check(game);
    say(`  all on their own targets: ${await verdict(game)}`);
    await picture("right");
}

test("look at the book", async ({ page, bloomApp }) => {
    test.setTimeout(slowed(15 * 60e3));
    fs.mkdirSync(look.folder, { recursive: true });
    await waitForCollectionReady(page);
    await selectBook(page, Path.join(bloomApp.collectionDir, look.book));
    // Bloom opens the book for editing, as the person would.
    await switchTab(page, "edit");
    const pages = await getPages(page);
    await goToPage(page, pages[0].id);
    await openPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);
    const html = fs.readFileSync(
        fs
            .readdirSync(Path.join(bloomApp.collectionDir, look.book))
            .filter((name) => name.endsWith(".htm"))
            .map((name) =>
                Path.join(bloomApp.collectionDir, look.book, name),
            )[0],
        "utf8",
    );
    for (const [i, { id }] of pages.entries()) {
        const tag = html.match(new RegExp(`<div[^>]*\\bid="${id}"[^>]*>`))?.[0];
        const activity = tag?.match(/data-activity="([^"]+)"/)?.[1];
        if (!activity) continue;
        await goToPreviewPage(page, player, id);
        await waitForPreviewTurnToFinish(player);
        const picture = (name: string) =>
            page.locator('iframe[src*="bloomplayer.htm"]').screenshot({
                path: Path.join(look.folder, `play-${i + 1}-${name}.png`),
            });
        await picture("start");
        say(`place ${i + 1}, ${activity}`);
        try {
            if (activity === "simple-checkbox-quiz") {
                await clickPreviewQuizAnswer(player, false);
                await picture("wrong");
                await clickPreviewQuizAnswer(player, true);
                await picture("right");
                const isChecked = await activePreviewPage(player)
                    .locator(".correct-answer input")
                    .first()
                    .isChecked();
                say(
                    `  the right answer is checked after a click: ${isChecked}`,
                );
            } else if (activity === "drag-sort-sentence")
                await playOrderGame(page, activePreviewPage(player), picture);
            else await playDragGame(page, player, picture);
        } catch (e) {
            say(`  PROBLEM: ${(e as Error).message.split("\n")[0]}`);
            await picture("problem");
        }
    }
});
