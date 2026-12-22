// Build and check Multiple Choice and Drag Images to Targets game pages in a running Bloom, from a JSON spec.
//
//   node .claude/skills/make-bloom-game/gameCli.mjs <httpPort> <spec.json> <command>
//
// Commands, in the order you normally run them:
//   add     open the book, go to spec.insertAfterPageId, add one template page per entry of
//           spec.pages, and write each new page's id into the spec file as pageId
//   fill    fill each page: prompt, pictures, positions, answer mode, right answers (multiple
//           choice); prompt, extra pieces and pictures from the palette, pictures, crops,
//           positions, targets (drag)
//   play    on the Play tab of each page. Multiple choice: one right answer only -> Wrong; all
//           right plus one wrong -> Wrong; exactly the right ones -> Correct. Drag: every piece on
//           another's target -> Wrong; every piece on its own -> Correct. Saves screenshots of
//           the whole window to spec.shotsDir: the Start, Correct and Wrong tabs, and play
//   verify  save, reopen the collection and book, check the pages are unchanged in the .htm (apart
//           from the canvas's title tooltip), the toolbox shows the page's answer mode, and a
//           corner check still marks a choice right and unmarks it again
//
// The spec (example-spec.json and example-drag-spec.json are examples):
//   { collectionFile, bookId, bookHtm, insertAfterPageId, shotsDir, zoom (optional: the editor
//     zoom to play at, so the whole page shows; play puts the old zoom back),
//     pages: [{ template, prompt, mode, choices: [{ image, correct, left, top, width, height }] }] }
// A drag page has pictures/pieces/results instead of mode/choices (see fillDragPage).
// `template` is a key of templateIds in bloomGame.mjs.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import * as g from "./bloomGame.mjs";

const [port, specPath, command] = [
    Number(process.argv[2]),
    process.argv[3],
    process.argv[4],
];
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const b = await g.openBook(port, spec.collectionFile, spec.bookId);

if (command === "add") {
    await g.goToPage(b.page, spec.insertAfterPageId);
    for (const p of spec.pages) {
        if (p.pageId) continue;
        p.pageId = await g.addGamePage(b.page, g.templateIds[p.template]);
        // Bloom shows the new page; the next add goes after it.
        await g.waitFor(
            async () =>
                (await g
                    .pageFrame(b.page)
                    .locator(`.bloom-page[id="${p.pageId}"]`)
                    .count()) > 0,
            "the new page never showed",
        );
        writeFileSync(specPath, JSON.stringify(spec, null, 2));
        console.log("added", p.pageId);
    }
} else if (command === "fill") {
    for (const p of spec.pages) {
        if (p.pieces) {
            await g.fillDragPage(b.page, p);
            console.log(
                p.pageId,
                "draggables",
                JSON.stringify(await g.draggableIds(b.page)),
            );
        } else {
            await g.fillMultipleChoicePage(b.page, p);
            console.log(p.pageId, JSON.stringify(await g.choiceStates(b.page)));
        }
    }
    await g.goToPage(b.page, spec.insertAfterPageId); // leaving the page saves it
} else if (command === "play") {
    mkdirSync(spec.shotsDir, { recursive: true });
    // The whole page must be on screen for the screenshots and the mouse.
    const oldZoom = spec.zoom ? await g.setZoom(b.page, spec.zoom) : undefined;
    for (const [n, p] of spec.pages.entries()) {
        await g.goToPage(b.page, p.pageId);
        await g.showGameTool(b.page);
        const pageEl = g.pageFrame(b.page).locator(".bloom-page").first();
        // The whole window, so the tab bar and the toolbox show which tab it is.
        const shot = (name) =>
            b.page.screenshot({
                path: `${spec.shotsDir}/page${n + 1}-${name}.png`,
            });
        await g.gameTab(b.page, "Start");
        // Hovering the page shows the corner checks on the right answers.
        await pageEl.hover({ position: { x: 900, y: 40 }, force: true });
        await shot("1-start-tab");
        // The mouse goes off the tab bar first: a hovered tab label looks like the active one.
        for (const [i, tab] of ["Correct", "Wrong"].entries()) {
            await g.gameTab(b.page, tab);
            await b.page.mouse.move(5, 700);
            await shot(`${i + 2}-${tab.toLowerCase()}-tab`);
        }
        await g.gameTab(b.page, "Start");
        if (p.pieces) {
            // Round 1 puts every piece on the next piece's target (Wrong); round 2 puts each on
            // its own (Correct).
            const ids = await g.draggableIds(b.page);
            await g.gameTab(b.page, "Play");
            await b.page.mouse.move(5, 700);
            await shot("4-play-start");
            const wrong = await g.playDragRound(
                b.page,
                ids.map((_, i) => ids[(i + 1) % ids.length]),
            );
            await shot("play-wrong");
            await g.playTryAgain(b.page);
            const right = await g.playDragRound(b.page, ids);
            await shot("play-correct");
            await g.gameTab(b.page, "Start");
            const ok = wrong === "wrong" && right === "correct";
            console.log(
                p.pageId,
                JSON.stringify({ wrong, right }),
                ok ? "OK" : "UNEXPECTED",
            );
            continue;
        }
        const right = p.choices.flatMap((c, i) => (c.correct ? [i] : []));
        const wrong = p.choices.flatMap((c, i) => (c.correct ? [] : [i]));
        await g.gameTab(b.page, "Play");
        const results = {};
        if (right.length > 1) {
            results.oneRightOnly = await g.playRound(b.page, [right[0]]);
            await shot("play-wrong");
            await g.playTryAgain(b.page);
        }
        if (wrong.length) {
            results.allRightPlusOneWrong = await g.playRound(b.page, [
                ...right,
                wrong[0],
            ]);
            if (right.length === 1) await shot("play-wrong");
            await g.playTryAgain(b.page);
        }
        results.exactlyRight = await g.playRound(b.page, right);
        await shot("play-correct");
        await g.gameTab(b.page, "Start"); // never leave a page on Play: see showGameTool
        const expected =
            (results.oneRightOnly ?? "wrong") === "wrong" &&
            (results.allRightPlusOneWrong ?? "wrong") === "wrong" &&
            results.exactlyRight === "correct";
        console.log(
            p.pageId,
            JSON.stringify(results),
            expected ? "OK" : "UNEXPECTED",
        );
    }
    if (oldZoom) await g.setZoom(b.page, oldZoom);
} else if (command === "verify") {
    const pagesInFile = () => {
        const s = readFileSync(spec.bookHtm, "utf8");
        return spec.pages.map((p) => {
            const i = s.indexOf(`id="${p.pageId}"`);
            return (
                s
                    .slice(
                        s.lastIndexOf("<div", i),
                        s.indexOf('<div class="bloom-page', i),
                    )
                    .replace(/\s+/g, " ")
                    .replace(/ (data-)?title="[^"]*"/g, "")
                    // Bloom saves this mark of the element that was selected.
                    .replace(/ data-bloom-active="[^"]*"/g, "")
                    // the whitespace before the next page changes with Bloom's formatting
                    .trim()
            );
        });
    };
    await g.goToPage(b.page, spec.insertAfterPageId);
    const before = pagesInFile();
    await g
        .api(b.page, "workspace/openCollection", spec.collectionFile)
        .catch(() => {});
    await b.close().catch(() => {});
    const b2 = await g.openBook(port, spec.collectionFile, spec.bookId);
    for (const p of spec.pages) await g.goToPage(b2.page, p.pageId);
    await g.goToPage(b2.page, spec.insertAfterPageId);
    const after = pagesInFile();
    console.log(
        "unchanged after reopen:",
        before.map((x, i) => x === after[i]),
    );
    before.forEach((x, i) => {
        if (x === after[i]) return;
        let k = 0;
        while (x[k] === after[i][k]) k++;
        console.log(
            `page ${i + 1} first differs at:\n  before: ${x.slice(k - 80, k + 160)}\n  after:  ${after[i].slice(k - 80, k + 160)}`,
        );
    });
    for (const p of spec.pages) {
        await g.goToPage(b2.page, p.pageId);
        await g.showGameTool(b2.page);
        await g.gameTab(b2.page, "Start");
        if (p.pieces) {
            // The Game tool treats the page as a drag game when its palette offers draggables,
            // and every draggable still has its target.
            const palette = await b2.page
                .frame({ name: "toolbox" })
                .locator(`${g.gameToolPanel} [data-testid="palette-image"]`)
                .filter({ visible: true })
                .count();
            const linked = await g
                .pageFrame(b2.page)
                .evaluate(() =>
                    [...document.querySelectorAll("[data-draggable-id]")].every(
                        (d) =>
                            document.querySelector(
                                `[data-target-of="${d.getAttribute("data-draggable-id")}"]`,
                            ),
                    ),
                );
            console.log(
                p.pageId,
                `drag palette shows: ${palette === 2}; every piece has a target: ${linked}`,
            );
            continue;
        }
        const label =
            p.mode === "multiple" ? "One or more answers" : "One answer";
        const modeShown = await b2.page
            .frame({ name: "toolbox" })
            .getByRole("radio", { name: label, exact: true })
            .isChecked();
        const ch = g
            .pageFrame(b2.page)
            .locator(".bloom-canvas-element.game-choice")
            .nth(1);
        const isRight = async () =>
            (await ch.getAttribute("class")).includes("game-choice-correct");
        const was = await isRight();
        await ch.hover({ force: true });
        await ch.click({ position: { x: 20, y: 20 }, force: true });
        await g.waitFor(
            async () => (await isRight()) !== was,
            "the corner check did nothing",
            5000,
        );
        await ch.click({ position: { x: 20, y: 20 }, force: true });
        await g.waitFor(
            async () => (await isRight()) === was,
            "the second click did not undo it",
            5000,
        );
        console.log(
            p.pageId,
            `toolbox shows "${label}": ${modeShown}; corner check toggles: true`,
        );
    }
    await g.goToPage(b2.page, spec.insertAfterPageId);
    await b2.close();
    process.exit(0);
} else {
    throw new Error(`unknown command ${command}`);
}
await b.close();
