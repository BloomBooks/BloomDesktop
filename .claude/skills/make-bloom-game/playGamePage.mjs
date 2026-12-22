// Play one game page wrong and right, with the real mouse, in either player. playerShots.mjs (bloom-player)
// and playTabShots.mjs (Bloom's Play tab) use this. It reads the answers from the page's own marks, so it
// needs no list of them. It cannot answer a page with a script, or the older choice and quiz pages.
import { orderWords } from "./orderWords.mjs";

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

const buttons = {
    check: "check-button",
    tryAgain: "try-again-button",
    showAnswer: "show-correct-button",
    playAgain: "game-play-again-button",
    next: "game-next-button",
};

/** What the page shows: its result ("playing", "wrong", "correct" or "solution") and its buttons. */
export async function describe(page) {
    return page.evaluate((el, buttons) => {
        const classes = el.parentElement.classList;
        const result = ["solution", "correct", "wrong"].find((r) =>
            classes.contains(`drag-activity-${r}`),
        );
        const shown = Object.entries(buttons).flatMap(([name, c]) => {
            const button = el.querySelector("." + c);
            if (!button?.checkVisibility()) return [];
            return button.disabled ? [`${name} (off)`] : [name];
        });
        return `${result ?? "playing"} [${shown.join(", ")}]`;
    }, buttons);
}

/** Press one of the game's buttons: "check", "tryAgain", "showAnswer", "playAgain" or "next". */
export async function press(p, page, name) {
    const box = await page.locator(`.${buttons[name]}`).boundingBox();
    if (!box) throw new Error(`the page shows no ${name} button`);
    // Held for a moment, as a person does: see kPressMs in bloomGame.mjs.
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
        delay: 120,
    });
}

/** Press Check, and wait until the page shows a result. A script can take seconds to give one. */
export async function check(p, page) {
    await press(p, page, "check");
    await page
        .locator(
            "xpath=self::*[parent::*[contains(@class,'drag-activity-correct') or contains(@class,'drag-activity-wrong')]]",
        )
        .waitFor({ timeout: 15000 });
    await p.waitForTimeout(500); // let the result pictures draw
}

/** How this module can answer the page: "choices", "words", "pieces", or undefined when it cannot. */
export async function wayToAnswer(page) {
    if (await page.getAttribute("data-game-script")) return undefined;
    const activity = await page.getAttribute("data-activity");
    if (activity === "multiple-choice") return "choices";
    if (activity === "drag-sort-sentence") return "words";
    if (
        activity?.startsWith("drag-") &&
        (await page.locator("[data-target-of]").count())
    )
        return "pieces";
    return undefined;
}

/** Give the right answer, or a wrong one, on a page that has none yet. It does not press Check. */
export async function answer(p, page, isRight) {
    const way = await wayToAnswer(page);
    if (way === "words")
        return isRight ? orderWords(p, page).arrange() : undefined;
    if (way === "choices") {
        const right = await page
            .locator(".game-choice.game-choice-correct")
            .all();
        const wrong = await page
            .locator(".game-choice:not(.game-choice-correct)")
            .all();
        // One wrong choice, or, where every choice is right, all of them but one.
        const chosen = isRight
            ? right
            : wrong.length
              ? [wrong[0]]
              : right.slice(1);
        // A press near the choice's left edge, off any video in it.
        for (const choice of chosen)
            await choice.click({ position: { x: 8, y: 8 } });
        return;
    }
    const pieces = page.locator("[data-draggable-id]");
    const ids = await pieces.evaluateAll((all) =>
        all.map((e) => e.getAttribute("data-draggable-id")),
    );
    const used = new Set();
    // The last piece that fits first: in a pile, it lies on top.
    const take = (fits) => {
        const i = ids.findLastIndex((id, i) => !used.has(i) && fits(id));
        if (i >= 0) used.add(i);
        return i;
    };
    const targets = await page.locator("[data-target-of]").evaluateAll((all) =>
        all.map((e) => {
            const own = e.getAttribute("data-target-of");
            const number = (name) => parseInt(e.getAttribute(name) ?? "", 10);
            const holds = e.getAttribute("data-target-holds");
            const all = [
                ...e
                    .closest(".bloom-page")
                    .querySelectorAll("[data-draggable-id]"),
            ];
            const ownPieces = all.filter(
                (x) => x.dataset.draggableId === own,
            ).length;
            return {
                own,
                accepts: e.getAttribute("data-target-accepts")?.split(/\s+/),
                // How many of its own pieces the answer needs there.
                needs:
                    number("data-target-count") ||
                    (holds === null ? 1 : ownPieces),
            };
        }),
    );
    const drop = async (piece, target) => {
        await dragTo(
            p,
            pieces.nth(piece),
            page.locator("[data-target-of]").nth(target),
        );
        await p.waitForTimeout(80);
    };
    if (!isRight) {
        // A piece that does not belong, where some target takes one.
        for (const [i, t] of targets.entries()) {
            const piece = take(
                (id) => id !== t.own && (!t.accepts || t.accepts.includes(id)),
            );
            if (piece >= 0) return drop(piece, i);
        }
        // Otherwise, an answer that is not finished.
        if (targets.length > 1 || targets[0].needs > 1)
            return drop(
                take((id) => id === targets[0].own),
                0,
            );
        throw new Error("no wrong answer can be given on this page");
    }
    for (const [i, t] of targets.entries())
        for (let n = 0; n < t.needs; n++) {
            const piece = take((id) => id === t.own);
            if (piece < 0) throw new Error(`too few pieces of ${t.own}`);
            await drop(piece, i);
        }
}

/**
 * Play the page through its states, saving a screenshot of each: the start; a wrong answer; what Try Again
 * leaves; the last wrong answer, or the answer that Show Answer gives; the right answer. Returns what the
 * page showed in each.
 *
 * `open()` returns { p, page }: the Playwright page that has the mouse and a locator of the .bloom-page, with
 * the page at the start of play. It is called again for the right answer. `shot(name)` saves a screenshot.
 */
export async function playGamePage(open, shot) {
    const log = [];
    let { p, page } = await open();
    const see = async (name) => {
        await shot(p, page, name);
        log.push(`${name.slice(2)}: ${await describe(page)}`);
    };
    await see("1-start");
    if (!(await wayToAnswer(page))) return "NOT PLAYED";
    const settings = JSON.parse(
        (await page.getAttribute("data-game-settings")) ?? "{}",
    );
    const shows = async (name) =>
        !!(await page.locator(`.${buttons[name]}`).boundingBox());

    let answered = true;
    try {
        await answer(p, page, false);
    } catch (e) {
        log.push(e.message);
        answered = false;
    }
    if (answered) {
        await check(p, page);
        await see("2-wrong");
        for (let tries = 1; tries < 10 && (await shows("tryAgain")); tries++) {
            await press(p, page, "tryAgain");
            await p.waitForTimeout(400);
            if (tries === 1) await see("3-try-again");
            if (!settings.tryAgainKeepsPlayersWork)
                await answer(p, page, false);
            await check(p, page);
            if (!settings.allowTriesPerTask) {
                if (await shows("showAnswer")) {
                    await press(p, page, "showAnswer");
                    await p.waitForTimeout(600);
                    await see("4-show-answer");
                }
                break;
            }
        }
        if (settings.allowTriesPerTask > 1) await see("4-last-wrong");
        if (await shows("playAgain")) {
            await press(p, page, "playAgain");
            await p.waitForTimeout(400);
            log.push(`after Play again: ${await describe(page)}`);
        }
    }
    ({ p, page } = await open());
    await answer(p, page, true);
    await check(p, page);
    await see("5-right");

    // A page with several right answers must also refuse a part of them, and all of them with one more.
    const right = page.locator(".game-choice.game-choice-correct");
    if (
        (await wayToAnswer(page)) === "choices" &&
        (await page.getAttribute("data-choice-mode")) === "multiple" &&
        (await right.count()) > 1
    ) {
        const tryChoices = async (name, choose) => {
            ({ p, page } = await open());
            await choose();
            await check(p, page);
            log.push(`${name}: ${await describe(page)}`);
        };
        const first = (selector) =>
            page
                .locator(selector)
                .first()
                .click({ position: { x: 8, y: 8 } });
        await tryChoices("one of the right answers", () =>
            first(".game-choice.game-choice-correct"),
        );
        const wrong = ".game-choice:not(.game-choice-correct)";
        if (await page.locator(wrong).count())
            await tryChoices("all of them and a wrong one", async () => {
                await answer(p, page, true);
                await first(wrong);
            });
    }
    return log.join("; ");
}
