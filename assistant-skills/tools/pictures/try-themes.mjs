#!/usr/bin/env node
// Shows a game page in several themes side by side, beside a page of the story, so that a person can choose one. It needs
// Node 20 or later, and Microsoft Edge or Google Chrome. It never changes a book.

import fs from "node:fs";
import path from "node:path";
import {
    checkOutputPlace,
    listOption,
    runTool,
    ToolError,
} from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { openBook, withBrowser } from "./browser.mjs";
import { judge, kVariables, readThemes } from "./check-theme.mjs";
import { choosePages, compose, figure, fileName } from "./page-pictures.mjs";
import { countColors, mostTypicalPage } from "./picture-colors.mjs";
import { openBooks } from "./sources.mjs";

const kLongSide = 470; // Two of these side by side can still be read in a narrow chat, and cost little to look at.
const kChoiceWidth = 300; // For a choice that shows about 100 pixels wide on a screen of high density.
const kUsage = `Makes one picture of a game page in 2 to 4 themes, beside a page of the story, for the person to choose from. It never
changes a book, so no lock is needed.

  node try-themes.mjs <book> --page <number or id> --theme "<name>:<theme color>,<page>,<words>" --theme ... --out <folder>

  --theme           a name for the person, and the three colors as #rrggbb: the header and buttons, the page, and the words.
                    More of the theme's variables may follow, such as ",--game-header-bg-color=#rrggbb"
  --beside <page>   the page of the story to show. Without it, the one whose picture has the most of the book's colors
  --json            the results as JSON

It also saves the game page alone in each theme, without a label, for the person to click. When every theme passes, it prints the lines
that show those as choices.

The themes are numbered in the picture, in the order in which you gave them. On a page of choices one answer shows as chosen. For each theme
it says whether it passes the checks of check-theme.mjs, or what fails and which color would do. Exit code: 0 all pass, 3 something is
too much alike, 1 could not do it.`;

const kNamed = [
    "--game-primary-color",
    "--game-secondary-color",
    "--game-text-color",
];

/** A theme as given on the command line: { name, lines }, where `lines` are [variable, color]. */
function readTheme(given) {
    const [, name, rest] = /^([^:]+):(.+)$/.exec(given) ?? [];
    const colors = rest?.split(",").map((c) => c.trim()) ?? [];
    const lines = colors.map((color, i) =>
        i < kNamed.length
            ? [kNamed[i], color]
            : color.split("=").map((s) => s.trim()),
    );
    if (
        lines.length < kNamed.length ||
        lines.some(
            ([variable, color]) =>
                !/^--game-[a-z-]+$/.test(variable) ||
                !/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color ?? ""),
        )
    )
        throw new ToolError(
            `"${given}" is not a theme. Write "<name>:<theme color>,<page>,<words>", with colors such as #rrggbb.`,
        );
    return { name: name.trim(), lines };
}

/** Runs in the page: which pages have a theme, and which show a picture of the story. */
function describePages() {
    /* global document */
    return [...document.querySelectorAll(".bloom-page")].map((page) => ({
        id: page.id,
        isGame: page.matches("[data-activity], .bloom-interactive-page"),
        isMatter: page.matches("[data-xmatter-page]"),
        hasPicture: [
            ...page.querySelectorAll("img, .bloom-imageContainer"),
        ].some(
            (e) =>
                e.getClientRects().length &&
                !e.closest(".branding, .licenseImage") &&
                (e.localName === "img"
                    ? e.naturalWidth && !/placeHolder\.png/.test(e.src)
                    : /url\(/.test(e.style.backgroundImage)),
        ),
    }));
}

/** Runs in the page: gives a page its theme, and shows it as a reader sees it who has chosen an answer. */
function dress(id, theme, css) {
    /* global document */
    const page = document.getElementById(id);
    const style = document.createElement("style");
    style.textContent = `${css}\nimg[src*="placeHolder.png"]{display:none!important}`;
    document.head.append(style);
    document.body.classList.add("hidePlaceHolders");
    for (const c of [...page.classList])
        if (c.startsWith("game-theme-")) page.classList.remove(c);
    page.classList.add(`game-theme-${theme}`);
    const check = page.querySelector(".check-button");
    if (
        check &&
        !/"showCheckButton"\s*:\s*false/.test(page.dataset.gameSettings)
    )
        for (const [name, value] of [
            ["display", "block"],
            ["opacity", "1"],
        ])
            check.style.setProperty(name, value, "important");
    page.querySelector(".game-choice")?.classList.add("game-choice-selected");
    const box = page.querySelector(".checkbox-and-textbox-choice > input");
    if (box) box.checked = true;
}

const oneLine = ({ failures, changes }) => {
    if (!failures.length) return "passes all checks";
    const said = failures
        .slice(0, 3)
        .map(
            (f) =>
                `${f.check} (${(Math.floor(f.contrast * 100) / 100).toFixed(2)} to 1, needs ${f.needs})`,
        );
    const lines = changes.map((c) => `${c.variable}: ${c.color};`);
    return `TOO MUCH ALIKE: ${said.join(", ")}${failures.length > 3 ? ` and ${failures.length - 3} more` : ""}. ${lines.length ? `This mends it: ${lines.join(" ")}` : "Choose other colors."}`;
};

/** The lines with which an AI shows the themes as pictures to choose from in Bloom's Assistant panel. */
export const choiceLines = (themes) =>
    [
        "<!--choose-->",
        ...themes.map(
            ({ name, choice }) =>
                `- ![${name.replace(/[[\]]/g, "")}](<${choice.replaceAll("\\", "/")}>)`,
        ),
    ].join("\n");

async function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    const themes = (options.theme ?? []).map(readTheme);
    if (themes.length < 2 || themes.length > 4)
        throw new ToolError("Give 2 to 4 themes, each with its own --theme.");
    if (!options.page)
        throw new ToolError("Say with --page which page is the game.");
    if (!options.out)
        throw new ToolError(
            "Say with --out in which folder to put the picture",
        );
    const out = checkOutputPlace(path.join(options.out, "x.png")).slice(0, -6);
    fs.mkdirSync(out, { recursive: true });

    const result = await withBrowser(async (browser) => {
        const books = openBooks(given, path.join(browser.folder, "snapshot"));
        if (books.length !== 1)
            throw new ToolError("Name one book, not a collection.");
        const book = await openBook(browser, books[0].folder());
        const game = choosePages(book, listOption(options, "page"))[0];
        const about = await book.tab.run(describePages);
        const at = book.pages.indexOf(game);
        if (!about[at].isGame)
            throw new ToolError(
                `${game.name} is not a game page, so it has no theme.`,
            );
        const isStory = (_, i) =>
            about[i].hasPicture && !about[i].isGame && !about[i].isMatter;
        let beside;
        if (options.beside)
            beside = choosePages(book, listOption(options, "beside"))[0];
        else {
            const typical = mostTypicalPage(await book.tab.run(countColors));
            beside =
                book.pages.find((p) => p.id === typical && p !== game) ??
                book.pages.find(isStory) ??
                book.pages[0];
        }

        const picture = async (page, label) => {
            const scale = kLongSide / Math.max(page.width, page.height);
            return {
                png: await book.tab.photograph(page, scale),
                width: page.width * scale,
                height: page.height * scale,
                label,
            };
        };
        const cells = [await picture(beside, beside.name)];
        const found = [];
        for (const [i, { name, lines }] of themes.entries()) {
            const slug = `try-${i + 1}`;
            const css = `.bloom-page.game-theme-${slug}{${lines.map((l) => l.join(":")).join(";")}}`;
            await book.tab.run(dress, game.id, slug, css);
            const [read] = await book.tab.run(
                readThemes,
                [game.id],
                kVariables,
            );
            // The colors in the name keep a picture that is in the chat already from changing.
            const colors = lines.map(([, color]) => color.slice(1)).join("-");
            const choice = path.join(
                out,
                `theme-${game.id.slice(0, 8)}-${colors}.png`,
            );
            fs.writeFileSync(
                choice,
                await book.tab.photograph(game, kChoiceWidth / game.width),
            );
            found.push({
                number: i + 1,
                name,
                choice,
                ...judge(read, () => game.name),
            });
            cells.push(await picture(game, `${i + 1}  ${name}`));
        }
        const wide = Math.ceil(2 * Math.max(...cells.map((c) => c.width)) + 16);
        const file = await compose(
            browser,
            `<main style="width:${wide}px">${cells.map(figure).join("")}</main>`,
            path.join(
                out,
                `${fileName(`${books[0].name} ${game.name} themes`)}.png`,
            ),
        );
        return { picture: file, beside: beside.name, themes: found };
    });
    const isAllRight = result.themes.every((t) => !t.failures.length);
    if (options.json) console.log(JSON.stringify(result, null, 1));
    else {
        for (const theme of result.themes)
            console.log(`${theme.number} ${theme.name}: ${oneLine(theme)}`);
        console.log(`Beside ${result.beside}: ${result.picture}`);
        console.log(
            isAllRight
                ? `To let the person choose:\n${choiceLines(result.themes)}`
                : "Correct the colors and run this again. It then prints the lines that let the person choose.",
        );
    }
    return isAllRight ? 0 : 3;
}

await runTool(
    import.meta.url,
    kUsage,
    {
        page: { type: "string" },
        beside: { type: "string" },
        theme: { type: "string", multiple: true },
        out: { type: "string" },
        json: { type: "boolean" },
    },
    outsideSandbox(import.meta.url, main),
);
