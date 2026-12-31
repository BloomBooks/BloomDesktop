#!/usr/bin/env node
// Measures where the words, pictures and answers of older game pages stand, for skills/games-modernize. It needs Node 20
// or later, and Microsoft Edge or Google Chrome. It only reads.

import path from "node:path";
import { listOption, runTool, ToolError } from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { openBook, withBrowser } from "./browser.mjs";
import { openBooks } from "./sources.mjs";

const kUsage = `Measures where things stand on older game pages (Comprehension Quiz, Choose Word from Image, Choose Image from Word).
skills/games-modernize/modernize-game.mjs runs it, so there is seldom a reason to run it yourself. It only reads.

  node old-game-places.mjs <book> [--pages <page id>,<page id>]

It prints JSON, in pixels from the corner of the page. Exit code: 0 done, 1 could not measure.`;

/**
 * Runs in the page: [{ id, width, height, question, picture, choices }] for the older game pages with these ids. Each
 * place is { left, top, width, height }, and that of a text also has `tallest`, its height in the language that needs most.
 */
function readPlaces(pageIds) {
    /* global document */
    const kShows = "bloom-visibility-code-on";
    return pageIds.flatMap((id) => {
        const page = document.getElementById(id);
        if (
            !page.matches(
                "[data-activity=simple-checkbox-quiz], [data-activity=simple-dom-choice]",
            )
        )
            return [];
        const corner = page.getBoundingClientRect();
        const place = (e) => {
            if (!e) return undefined;
            const r = e.getBoundingClientRect();
            return {
                left: r.left - corner.left,
                top: r.top - corner.top,
                width: r.width,
                height: r.height,
            };
        };
        const pictureIn = (e) =>
            e?.querySelector(".bloom-backgroundImage .bloom-imageContainer");
        const answers = [
            ...page.querySelectorAll(
                ".checkbox-and-textbox-choice, .player-button",
            ),
        ];
        // An answer that is empty in this language can have words in another.
        for (const answer of answers) answer.classList.remove("empty");
        const isQuiz = page.dataset.activity === "simple-checkbox-quiz";
        const textOf = (e) => e.querySelector(".bloom-translationGroup");
        const texts = isQuiz
            ? [
                  page.querySelector(
                      ".quiz > .bloom-translationGroup ~ .bloom-translationGroup",
                  ),
                  ...answers.map(textOf),
              ]
            : [page.querySelector(".word-to-match")];
        const found = texts.map(place);
        // The word to match stands in the middle of a tall box. A text on a canvas starts at the top of its own.
        const words = texts[0]?.querySelector(`.${kShows}`);
        if (isQuiz && words) {
            // The question stands a little in from the edge of its group.
            const { left, width } = place(words);
            Object.assign(found[0], { left, width });
        }
        if (!isQuiz && words?.textContent.trim()) {
            const range = document.createRange();
            range.selectNodeContents(words);
            const { top, height } = range.getBoundingClientRect();
            Object.assign(found[0], { top: top - corner.top, height });
        }
        const languages = new Set(
            texts.flatMap((g) =>
                [...(g?.children ?? [])]
                    .filter((b) => b.textContent.trim())
                    .map((b) => b.lang),
            ),
        );
        found.forEach((f) => f && (f.tallest = f.height));
        if (isQuiz)
            for (const lang of languages) {
                const boxes = texts.flatMap((g) => [...(g?.children ?? [])]);
                const before = boxes.map((b) => b.classList.contains(kShows));
                for (const b of boxes)
                    b.classList.toggle(kShows, b.lang === lang);
                texts.forEach((g, i) => {
                    if (g)
                        found[i].tallest = Math.max(
                            found[i].tallest,
                            g.getBoundingClientRect().height,
                        );
                });
                boxes.forEach((b, i) => b.classList.toggle(kShows, before[i]));
            }
        return [
            {
                id,
                width: corner.width,
                height: corner.height,
                question: found[0],
                picture: place(
                    pictureIn(
                        page.querySelector(".imageThenChoices > .bloom-canvas"),
                    ),
                ),
                choices: isQuiz
                    ? found.slice(1)
                    : answers.map((a) => place(pictureIn(a) ?? a)),
            },
        ];
    });
}

async function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    const places = await withBrowser(async (browser) => {
        const books = openBooks(given, path.join(browser.folder, "snapshot"));
        if (books.length !== 1)
            throw new ToolError("Name one book, not a collection.");
        const book = await openBook(browser, books[0].folder());
        const wanted = listOption(options, "pages");
        return book.tab.run(
            readPlaces,
            book.pages
                .map((p) => p.id)
                .filter((id) => !wanted || wanted.includes(id)),
        );
    });
    console.log(JSON.stringify(places));
}

await runTool(
    import.meta.url,
    kUsage,
    { pages: { type: "string" } },
    outsideSandbox(import.meta.url, main),
);
