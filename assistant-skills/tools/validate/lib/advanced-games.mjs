import { isPlaceholder, pageMillimeters } from "../../lib/pictures.mjs";
import { isTranslatedFrom } from "../../lib/source-languages.mjs";
import { parseHtml } from "./parse-html.mjs";

// The page settings and task rows read by bloom-player, and the marks written by Bloom's Game tool.
const booleanSettings = [
    "tryAgainKeepsPlayersWork",
    "offerShowAnswer",
    "keepPlayerOnPageUntilFinished",
    "shuffleOptions",
    "showCheckButton",
    "shuffleTasks",
    "showResultScreens",
    "showAnswerWhenTriesRunOut",
];
const stringSettings = [
    "addScoreTo",
    "goToPageWhenFinished",
    "playRecordingAtTaskStart",
];
const countSettings = ["allowTriesPerTask", "stopAfterTasks"];
// What the Game tool can show on a scripted page: the Theme menu, the button to edit its rounds, and the settings in GamePageAdvancedSettings.tsx.
const whatScriptCanUse = new Set([
    "theme",
    // The button "Edit Rounds".
    "rounds",
    "scoring",
    "allowTriesPerTask",
    "shuffleOptions",
    "tryAgainKeepsPlayersWork",
    "offerShowAnswer",
    "keepPlayerOnPageUntilFinished",
    "addScoreTo",
    "goToPageWhenFinished",
    // No setting: the page has no buttons.
    "judges-nothing",
]);
// These belong to the game that a page is in, and the book's record of its games holds them (kSettingsOfGame in bloom-player).
const settingsOfGame = [
    "scoring",
    "allowTriesPerTask",
    "tryAgainKeepsPlayersWork",
    "offerShowAnswer",
    "keepPlayerOnPageUntilFinished",
];
const waysToScore = ["anyTry", "firstTry", "fewerEachTry"];
const isObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInteger = (value) => Number.isInteger(value) && value >= 1;
const knownSettings = [
    ...booleanSettings,
    ...stringSettings,
    ...countSettings,
    "scoring",
];

// With any of these a finished page shows Next.
const settingsThatOfferNext = [
    ...settingsOfGame,
    "addScoreTo",
    "goToPageWhenFinished",
    "shuffleOptions",
];
/**
 * Whether the settings bring Next to a finished page without a script (pageSetsAnySetting in bloom-player). On a page
 * without Check, shuffleOptions does not, because the older games shuffled too and had no Next.
 */
export const setsAnySetting = (settings) =>
    settingsThatOfferNext.some(
        (name) =>
            settings[name] !== undefined &&
            !(name === "shuffleOptions" && settings.showCheckButton === false),
    );

/** Task values are numbers, words, booleans, lists of numbers or element ids, or a text in each language. */
function isTaskValue(value) {
    if (Array.isArray(value))
        return (
            value.every(Number.isFinite) ||
            value.every((item) => typeof item === "string")
        );
    if (isObject(value))
        return Object.values(value).every((text) => typeof text === "string");
    return (
        Number.isFinite(value) ||
        typeof value === "string" ||
        typeof value === "boolean"
    );
}

/** Parse each attribute separately so one mistake cannot hide an error in another. */
function readJson(page, attribute, add) {
    if (!(attribute in page.attrs)) return undefined;
    try {
        return JSON.parse(page.attrs[attribute]);
    } catch {
        add("game/configuration", `${attribute} is not valid JSON.`, page);
        return undefined;
    }
}

/** Check settings, of which Bloom uses those in `known`. */
function checkSettings(settings, known, say) {
    for (const key of Object.keys(settings))
        if (!known.includes(key))
            say(`Bloom does not use the game setting "${key}" here.`);
    for (const key of booleanSettings)
        if (key in settings && typeof settings[key] !== "boolean")
            say(`${key} must be true or false.`);
    for (const key of stringSettings)
        if (
            key in settings &&
            (typeof settings[key] !== "string" || !settings[key].length)
        )
            say(`${key} must be a non-empty string.`);
    if ("scoring" in settings && !waysToScore.includes(settings.scoring))
        say(`scoring must be one of ${waysToScore.join(", ")}.`);
    for (const key of countSettings)
        if (key in settings && !positiveInteger(settings[key]))
            say(`${key} must be a positive whole number.`);
}

/** Check the names, with spaces between, of what the Game Tool is to show for a script. */
function checkScriptUses(names, attribute, say) {
    for (const name of (names ?? "").split(/\s+/))
        if (name && !whatScriptCanUse.has(name))
            say(
                `${attribute} names "${name}", which the Game Tool does not know, so it shows nothing for it. It knows ${[...whatScriptCanUse].join(", ")}.`,
            );
}

/**
 * Check what a page itself says of its settings and tasks, without loading or executing the book's JavaScript. What its game
 * says is checked once, in readGames.
 */
export function checkGameConfiguration(page, pageIds, add) {
    const say = (message) => add("game/configuration", message, page);
    const settings = readJson(page, "data-game-settings", add);
    if (settings !== undefined) {
        if (!isObject(settings))
            say("data-game-settings must be a JSON object.");
        else {
            checkSettings(settings, knownSettings, say);
            if (
                settings.goToPageWhenFinished &&
                !pageIds.has(settings.goToPageWhenFinished)
            )
                say(
                    `goToPageWhenFinished names no page: ${settings.goToPageWhenFinished}.`,
                );
        }
    }
    checkScriptUses(
        page.attrs["data-game-script-uses"],
        "data-game-script-uses",
        say,
    );
    const rows = readJson(page, "data-game-tasks", add);
    if (rows === undefined) return;
    if (!page.attrs["data-game-script"])
        say("Task rows need a page with a game script.");
    if (!Array.isArray(rows) || !rows.length) {
        say("data-game-tasks needs an array with at least one task.");
        return;
    }
    checkRows(rows, say);
}

/** Check the tasks of a page, or the rounds of a level, which are the same. */
function checkRows(rows, say) {
    if (rows.length && rows.every((row) => row?.skip === true))
        say("Every task has skip, so the page has nothing to play.");
    rows.forEach((row, index) => {
        const label = `Task ${index + 1}`;
        if (!isObject(row)) say(`${label} must be an object.`);
        else {
            if ("allowTries" in row && !positiveInteger(row.allowTries))
                say(`${label}: allowTries must be a positive whole number.`);
            if ("skip" in row && typeof row.skip !== "boolean")
                say(`${label}: skip must be true or false.`);
            if ("values" in row && !isObject(row.values))
                say(`${label}: values must be an object of named values.`);
            else if (row.values) {
                for (const [name, value] of Object.entries(row.values))
                    if (!isTaskValue(value))
                        say(
                            `${label}: "${name}" is not a supported task value.`,
                        );
            }
        }
    });
}

/**
 * Read the games of the book by their ids, as the player does (gamesOfBook.ts in bloom-player), and check them. Returns undefined when
 * the record of them in the data div cannot be read.
 */
export function readGames(dataDiv, add) {
    const record = dataDiv?.children.find(
        (el) => el.attrs["data-book"] === "games",
    );
    const games = new Map();
    const json = record?.text();
    if (!json) return games;
    const sayBroken = (message) => add("game/record", message, record);
    let list;
    try {
        list = JSON.parse(json);
    } catch {
        // What follows tells of it.
    }
    if (!Array.isArray(list)) {
        sayBroken(
            "The record of the book's games is not a JSON list, so none of them has its script, rounds and settings.",
        );
        return undefined;
    }
    for (const game of list) {
        if (!isObject(game) || !game.id || typeof game.id !== "string") {
            sayBroken("Each game is an object with an id.");
            continue;
        }
        const label = `Game "${game.name ?? game.id}"`;
        const say = (message) =>
            add("game/configuration", `${label}: ${message}`, record);
        const settings = isObject(game.settings) ? game.settings : {};
        const isLevel = (x) => isObject(x) && x.id && Array.isArray(x.rounds);
        const levels = [game.levels ?? []].flat().filter(isLevel);
        const [script, scriptUses] = [game.script, game.scriptUses].map((x) =>
            typeof x === "string" ? x : undefined,
        );
        if (games.has(game.id))
            sayBroken(`Two games have the id "${game.id}".`);
        if (
            settings !== (game.settings ?? settings) ||
            script !== game.script ||
            scriptUses !== game.scriptUses ||
            !Array.isArray(game.levels ?? []) ||
            levels.length !== (game.levels ?? []).length
        )
            sayBroken(
                `${label}: settings is an object, script and scriptUses are texts, and levels is a list of objects, each with an id and a list of rounds.`,
            );
        games.set(game.id, { settings, script, scriptUses, levels });
        checkSettings(settings, settingsOfGame, say);
        checkScriptUses(scriptUses, "scriptUses", say);
        levels.forEach((level, index) => {
            const sayOfLevel = (message) =>
                say(`Level ${index + 1}: ${message}`);
            if (levels.findIndex((x) => x.id === level.id) < index)
                sayOfLevel(
                    "An earlier level has the same id, so nothing starts this one.",
                );
            if (
                "shuffleRounds" in level &&
                typeof level.shuffleRounds !== "boolean"
            )
                sayOfLevel("shuffleRounds must be true or false.");
            if (
                "stopAfterRounds" in level &&
                !positiveInteger(level.stopAfterRounds)
            )
                sayOfLevel("stopAfterRounds must be a positive whole number.");
            checkRows(level.rounds, sayOfLevel);
        });
    }
    return games;
}

/** Check that the Game Media pages and rows that the levels and rounds name are there. `pagesById` has the pages of the book. */
export function checkGameMedia(pagesById, games, add) {
    for (const game of games.values())
        game.levels.forEach((level, index) => {
            const page = pagesById.get(level.mediaPage);
            const say = (message) =>
                add("game/configuration", `Level ${index + 1}: ${message}`, page);
            const names = level.rounds.map((r) => r?.media).filter(Boolean);
            if (!level.mediaPage) {
                if (names.length)
                    say("A round names a row (media), but the level names no Game Media page (mediaPage).");
                return;
            }
            if (!page?.has("bloom-game-media-page")) {
                say(`mediaPage "${level.mediaPage}" is no Game Media page of this book, so the rounds show the image of their page.`);
                return;
            }
            const rows = [...page.descendants()].map((e) => e.attrs["data-game-media-id"]);
            for (const name of names)
                if (!rows.includes(name))
                    say(`A round names the row "${name}", which its Game Media page does not have, so it takes any.`);
        });
}

/** Check the rows of a Game Media page. */
export function checkGameMediaPage(page, add) {
    if (!page.has("bloom-game-media-page")) return;
    const table = [...page.descendants()].find((e) => e.has("game-media-table"));
    const cells = (table?.children ?? []).filter((e) => e.has("bloom-cell"));
    const types = ["image", "text", "video"];
    const say = (message) => add("game/configuration", message, page);
    if (!page.has("bloom-hide-in-player"))
        say("A Game Media page needs the class bloom-hide-in-player, or readers see it.");
    if (
        !cells.length ||
        cells.length % 3 ||
        cells.some((cell, i) => cell.attrs["data-content-type"] !== types[i % 3])
    )
        say("Each row of a Game Media page has three cells: an image, a text and a video.");
    // Bloom gives an id to an empty row when the person opens the page.
    const hasImage = (cell) =>
        [...cell.descendants()].some((e) => e.attrs.src && !isPlaceholder(e.attrs.src));
    if (cells.some((cell, i) => (i % 3 ? "data-game-media-id" in cell.attrs : hasImage(cell) && !cell.attrs["data-game-media-id"])))
        say("The image cell of each row of a Game Media page needs a data-game-media-id, and no other cell has one.");
    const ids = cells.map((c) => c.attrs["data-game-media-id"]).filter(Boolean);
    if (new Set(ids).size < ids.length)
        say("Two rows of a Game Media page have the same data-game-media-id, so a round cannot tell them apart.");
}

/** Check that the games and levels that a page and its buttons name are there. `pagesById` has the pages of the book. */
export function checkNamesOfGames(page, pagesById, games, add) {
    const gameOf = (one) => games.get(one.attrs["data-game"]);
    const id = page.attrs["data-game"];
    if (id && !gameOf(page))
        add("game/record", `The book has no game "${id}".`, page);
    else if (
        "data-played-by-script" in page.attrs &&
        !gameOf(page)?.script &&
        !page.attrs["data-game-script"]
    )
        add(
            "game/record",
            "The script of its game is to play this page, and there is none.",
            page,
        );
    for (const e of [page, ...page.descendants()]) {
        const level = e.attrs["data-game-level"];
        if (!level) continue;
        // A button starts a level of the page to which it leads.
        const link = e.attrs["data-href"] ?? e.attrs.href ?? "";
        const played = e === page ? page : pagesById.get(link.slice(1));
        const game = played && gameOf(played);
        if (game && !game.levels.some((one) => one.id === level))
            add(
                "game/configuration",
                `The game has no level "${level}", so its first level plays.`,
                e,
            );
    }
}

/**
 * Write on a page what its game says of it: the script, the settings and the rounds with which it plays (writeScriptsOnPages,
 * readSettingsObject and readTaskRows in bloom-player).
 */
export function writeGameOnPage(page, games) {
    const game = games.get(page.attrs["data-game"]);
    if (!game) return;
    const isPlayedByScript = "data-played-by-script" in page.attrs;
    if (game.script && isPlayedByScript) {
        page.attrs["data-game-script"] = game.script;
        page.attrs["data-game-script-uses"] = game.scriptUses ?? "";
    }
    const level =
        isPlayedByScript &&
        (game.levels.find((x) => x.id === page.attrs["data-game-level"]) ??
            game.levels[0]);
    if (level)
        page.attrs["data-game-tasks"] = JSON.stringify(
            level.rounds.length ? level.rounds : [{}],
        );
    let own;
    try {
        own = JSON.parse(page.attrs["data-game-settings"] || "{}");
    } catch {
        return; // Another rule tells of it.
    }
    const settings = { ...own };
    for (const name of settingsOfGame) {
        delete settings[name];
        if (game.settings?.[name] !== undefined)
            settings[name] = game.settings[name];
    }
    if (level) {
        settings.shuffleTasks = level.shuffleRounds === true;
        settings.stopAfterTasks = level.stopAfterRounds;
    }
    page.attrs["data-game-settings"] = JSON.stringify(settings);
}

/** The attributes of a page of a book, with what its game says of it. `html` is the text of the book's file. */
export function attributesInPlay(html, pageId) {
    const everything = [...parseHtml(html).root.descendants()];
    const withId = (id) => everything.find((el) => el.attrs.id === id);
    const page = withId(pageId);
    const games = readGames(withId("bloomDataDiv"), () => {});
    if (games) writeGameOnPage(page, games);
    return page.attrs;
}

// The themes in Bloom's gamesThemes.less, for a book whose folder does not have Bloom's game stylesheet yet.
export const builtInGameThemes = [
    "arctic-dawn",
    "blue-on-white",
    "cherry-blossom",
    "coral-reef",
    "garden-path",
    "pollinator",
    "red-on-white",
    "white-and-orange-on-blue",
];

/**
 * Check that the theme of a page has a rule, in one of Bloom's themes or in `stylesheets`, the texts of those that the
 * book uses.
 */
export function checkGameTheme(page, stylesheets, add) {
    const names = [
        ...[...page.classes]
            .filter((name) => name.startsWith("game-theme-"))
            .map((name) => name.slice("game-theme-".length)),
        // When Bloom shows a page whose theme has no rule, it moves the name here and shows the page in blue.
        page.attrs["data-missing-game-theme"],
    ].filter(Boolean);
    for (const name of new Set(names))
        if (
            !builtInGameThemes.includes(name) &&
            !stylesheets.some((css) => hasThemeRule(css, name))
        )
            add(
                "game/theme",
                `No stylesheet of the book or its collection has a rule for this page's theme, "${name}".`,
                page,
            );
}
const hasThemeRule = (css, name) =>
    [
        ...css
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .matchAll(/\.game-theme-([\w-]+)[^{}]*\{/g),
    ].some((match) => match[1] === name);

/** Check the drag marks that control how many matching pieces a target can take. */
export function checkTargetMarks(target, add) {
    const holds = target.attrs["data-target-holds"];
    const count = target.attrs["data-target-count"];
    const say = (message) => add("game/targets", message, target);
    if (
        holds !== undefined &&
        holds !== "any" &&
        !(/^[0-9]+$/.test(holds) && Number(holds) >= 1)
    )
        say('data-target-holds needs "any" or a positive whole number.');
    if (count === undefined) return;
    if (holds === undefined)
        say("data-target-count needs data-target-holds on the same target.");
    if (!/^[0-9]+$/.test(count))
        say("data-target-count needs a whole number of zero or more.");
    else if (Number(count) > Number(holds))
        say("The target needs more pieces than it can hold.");
}

const pixelsOf = (element, name) =>
    Number(
        new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([\\d.]+)px`).exec(
            element.attrs.style ?? "",
        )?.[1],
    ) || undefined;
/** What a thing in a drawer must not be, and why its name says so. */
const notInDrawer = [
    [(e) => e.has("game-drawer"), "a drawer"],
    [(e) => "data-target-of" in e.attrs, "a target"],
    [(e) => e.has("bloom-backgroundImage"), "the background of the page"],
    [(e) => e.has("bloom-passive-element"), "the header of the page"],
    [
        (e) => e.has("drag-item-correct") || e.has("drag-item-wrong"),
        "a part of the Correct or Wrong screen",
    ],
    [
        (e) => e.has("drag-item-order-sentence"),
        "the sentence of an Order Words page",
    ],
    [
        (e) =>
            /`style`\s*:\s*`(?!none`)[^`]+`/.test(e.attrs["data-bubble"] ?? ""),
        "a speech bubble",
    ],
];

/** What the options of a drawer can be. Bloom writes no default. */
const drawerOptions = {
    "data-drawer-controls": /^(scrollbar|buttons)$/,
    "data-drawer-swipe": /^false$/,
    "data-drawer-ends": /^(stack|leave)$/,
    "data-drawer-rows": /^[2-6]$/,
    "data-drawer-use": /^(tap|drag)$/,
    "data-drawer-used": /^(stay|leave)$/,
    "data-drawer-cards": /^false$/,
    "data-drawer-background": /^none$/,
};

/** Check the drawers of a page, which hold more things than fit: docs/scripted-games/drawer.md. `parts` are all elements of the page. */
export function checkDrawers(parts, add) {
    const say = (message, element) => add("game/drawer", message, element);
    const drawers = parts.filter((e) => e.has("game-drawer"));
    const things = parts.filter((e) => "data-in-drawer" in e.attrs);
    const ids = drawers.map((d) => d.attrs["data-drawer-id"]);
    for (const drawer of drawers) {
        const id = drawer.attrs["data-drawer-id"];
        if (!id) say("This drawer has no data-drawer-id.", drawer);
        else if (ids.indexOf(id) !== drawers.indexOf(drawer))
            say(`Two drawers on the page have the id "${id}".`, drawer);
        else if (!things.some((t) => t.attrs["data-in-drawer"] === id))
            say(`Nothing is in the drawer "${id}".`, drawer);
        if (!drawer.parent?.has("bloom-canvas"))
            say("A drawer stands directly in a .bloom-canvas.", drawer);
        if (!drawer.children.some((c) => c.has("game-drawer-tray")))
            say("The drawer has no game-drawer-tray.", drawer);
        for (const [name, allowed] of Object.entries(drawerOptions)) {
            const value = drawer.attrs[name];
            if (value !== undefined && !allowed.test(value))
                say(`${name} cannot be "${value}".`, drawer);
        }
        if ("data-drawer-stack-look" in drawer.attrs)
            say(
                "data-drawer-stack-look is only for trying things out. Take it out.",
                drawer,
            );
        const ends = drawer.attrs["data-drawer-ends"];
        if (
            drawer.attrs["data-drawer-swipe"] === "false" &&
            !drawer.attrs["data-drawer-controls"] &&
            ends === "leave"
        )
            say(
                'With data-drawer-ends="leave", without swiping and without data-drawer-controls, nothing on the drawer shows how to scroll it.',
                drawer,
            );
        const page = drawer.closest((e) => e.has("bloom-page"));
        if (
            ends === "stack" &&
            page?.attrs["data-activity"] === "multiple-choice" &&
            page.attrs["data-show-choice-markers"] !== "false"
        )
            say(
                'The stacks at the ends of the drawer cover the circles beside the answers. Set data-show-choice-markers="false" on the page, or take data-drawer-ends="stack" off the drawer.',
                drawer,
            );
    }
    for (const thing of things) {
        const id = thing.attrs["data-in-drawer"];
        const drawer = drawers.find((d) => d.attrs["data-drawer-id"] === id);
        for (const [test, name] of notInDrawer)
            if (test(thing)) say(`${name} cannot be in a drawer.`, thing);
        if (!drawer) {
            say(`No drawer on the page has the id "${id}".`, thing);
            continue;
        }
        if (thing.parent !== drawer.parent)
            say(
                "A thing stands beside its drawer, in the same canvas and not inside it.",
                thing,
            );
        else if (parts.indexOf(thing) < parts.indexOf(drawer))
            say("The drawer must come before its things.", drawer);
        const [width, height] = [
            pixelsOf(drawer, "width"),
            pixelsOf(drawer, "height"),
        ];
        const isColumn = height > width;
        const side = isColumn ? "width" : "height";
        const isPicture = [...thing.descendants()].some((e) => e.tag === "img");
        const cardMark =
            thing.attrs["data-show-as-card"] ??
            drawer.attrs["data-drawer-cards"];
        // A card is drawn 9 pixels around the picture.
        const own =
            pixelsOf(thing, side) +
            (isPicture && cardMark !== "false" ? 18 : 0);
        if (own > (isColumn ? width : height))
            say(
                `The thing is ${own}px ${isColumn ? "wide" : "high"} and its drawer ${isColumn ? width : height}px, so its edges are cut off.`,
                thing,
            );
    }
    for (const part of parts) {
        if (part.has("game-drawer-control") || part.has("game-item-ghost"))
            say(
                "Bloom makes this part of a drawer anew each time. Take it out.",
                part,
            );
        if (
            "data-show-as-card" in part.attrs &&
            ![...part.descendants()].some((e) => e.tag === "img")
        )
            say("Only a picture can show as a card.", part);
    }
}

/** Note what a translator of a game could not change by typing other words: see skills/games/translating.md. */
export function checkForTranslators(page, parts, add) {
    const say = (message, element) =>
        add("game/one-language-only", message, element);
    const wordsIn = (element) =>
        [...element.descendants()]
            .filter(
                (e) =>
                    e.has("bloom-editable") && isTranslatedFrom(e.attrs.lang),
            )
            .map((e) => e.text().trim())
            .filter(Boolean);
    const tiles = parts
        .filter((e) => e.attrs["data-draggable-id"])
        .map(wordsIn);
    if (
        tiles.length > 2 &&
        tiles.every(
            (words) =>
                words.length && words.every((w) => /^\p{L}\p{M}*$/u.test(w)),
        )
    )
        say(
            "Readers spell a word with letter tiles here. An Order Words page, with the letters and a space between them, can be translated by typing.",
            page,
        );
    const isSource = parts.some(
        (e) =>
            e.has("bloom-editable") &&
            isTranslatedFrom(e.attrs.lang) &&
            e.text().trim(),
    );
    const typed = parts.find(
        (e) =>
            e.attrs["data-game-role"] === "answer" &&
            /\p{L}/u.test(e.attrs["data-game-value"] ?? ""),
    );
    if (isSource && typed)
        say(
            `Readers type "${typed.attrs["data-game-value"]}" here, and Bloom shows a translator no box to change the right words.`,
            typed,
        );
}

const kWaysToGetAttention = [
    "gentle-pulse",
    "strong-pulse",
    "wiggle",
    "tapping-hand",
    "dragging-hand",
];
/** Check what asks for the reader's attention: docs/scripted-games/get-attention.md. */
export function checkAttention(page, add) {
    const say = (message, element) => add("game/attention", message, element);
    const kMark = "data-get-attention";
    const parts = [page, ...page.descendants()];
    const marked = parts.filter((e) => kMark in e.attrs);
    const canBeDragged = (e) => {
        if ("data-draggable-id" in e.attrs) return true;
        const id = e.attrs["data-in-drawer"];
        const drawer = parts.find((d) => d.attrs["data-drawer-id"] === id);
        return id && drawer && drawer.attrs["data-drawer-use"] !== "tap";
    };
    for (const e of marked) {
        const way = e.attrs[kMark];
        if (!kWaysToGetAttention.includes(way))
            say(
                `"${way}" is none of the ways: ${kWaysToGetAttention.join(", ")}. Leave the attribute out for a thing that does nothing of this kind.`,
                e,
            );
        if (e.has("game-drawer") || "data-target-of" in e.attrs)
            say("A drawer or a target cannot ask for attention.", e);
        else if (!e.has("bloom-canvas-element"))
            say("Put it on the canvas element, not on what is in it.", e);
        else if (way === "dragging-hand" && !canBeDragged(e))
            say(
                "Nobody can drag this, so no hand shows. tapping-hand is for a thing to tap.",
                e,
            );
    }
    if (marked.length && !page.attrs["data-activity"])
        say("This page is not a game, so nothing happens.", marked[0]);
    if (marked.length > 2)
        say(
            `${marked.length} things ask for attention here. Keep it for the one that the page waits for.`,
            page,
        );
    for (const e of parts.filter((x) => x.has("game-hand")))
        say("Bloom adds the hand in play. Take it out.", e);
}

const kButtonPlaces = {
    start: "data-game-buttons",
    wrong: "data-game-buttons-wrong",
    correct: "data-game-buttons-correct",
};
/** The four sides that a button's style names, without what does not matter: "right:2% top:3%". */
const sidesOf = (style) =>
    [...(style ?? "").matchAll(/(left|right|top|bottom)\s*:\s*([^;!]+)/g)]
        .map(([, side, value]) => [side, value.replace(/\s+/g, "")])
        .filter(([, value]) => value !== "auto")
        .map((pair) => pair.join(":"))
        .sort()
        .join(" ");

/** Next asks for attention when the page is finished. */
function checkButtonsAttention(page, parts, settings, say) {
    const way = page.attrs["data-next-button-animation"];
    if (way === undefined) return;
    const allowed = kWaysToGetAttention.filter((w) => !w.endsWith("-hand"));
    if (!allowed.includes(way))
        say(
            `data-next-button-animation="${way}" does nothing. It can be ${allowed.join(", ")}.`,
        );
    if (!parts.some((e) => e.has("check-button") && e.has("game-button")))
        return say("This page has no Next that could ask for attention.");
    const uses = (page.attrs["data-game-script-uses"] ?? "").split(/\s+/);
    const isScripted = "data-game-script" in page.attrs;
    // Another rule tells of settings that cannot be read.
    if (!settings) return;
    if (
        uses.includes("judges-nothing") ||
        (!isScripted && !setsAnySetting(settings))
    )
        say(
            "This page never shows Next, so nothing asks for attention. Next comes with a setting of the page or its game, such as allowTriesPerTask, or with a script that judges the answers.",
        );
}

/** Check where the row of buttons of a game page stands: docs/scripted-games/game-buttons.md. */
export function checkButtons(page, add) {
    const say = (message, element = page) =>
        add("game/buttons", message, element);
    const parts = [...page.descendants()];
    for (const e of parts)
        if (
            e.has("game-buttons-object") ||
            e.has("game-finished-buttons") ||
            "data-pressed" in e.attrs
        )
            say("Bloom makes this part of the buttons anew. Take it out.", e);
    let settings;
    try {
        settings = JSON.parse(page.attrs["data-game-settings"] || "{}") ?? {};
    } catch {
        // Another rule tells of it.
    }
    checkButtonsAttention(page, parts, settings, say);
    const given = Object.entries(kButtonPlaces).filter(
        ([, name]) => name in page.attrs,
    );
    if (!given.length) return;
    const buttonOf = (name) =>
        parts.find((e) => e.has(name) && e.has("game-button"));
    const check = buttonOf("check-button");
    if (!check)
        return say(`This page has no buttons that ${given[0][1]} could move.`);
    const places = {};
    for (const [state, name] of given) {
        const match =
            /^(left|center|right) (\d+(?:\.\d+)?)% (top|bottom) (\d+(?:\.\d+)?)%$/.exec(
                page.attrs[name],
            );
        if (!match || match[2] > 100 || match[4] > 100)
            say(
                `${name}="${page.attrs[name]}" is no place. Write one such as "right 4.5% bottom 2%".`,
            );
        else
            places[state] = {
                side: match[1],
                along: Number(match[2]),
                edge: match[3],
                away: Number(match[4]),
            };
    }

    // What an older player knows.
    const hasShowAnswer = settings?.offerShowAnswer !== false;
    const checkStyle = (name, place, on) => {
        const button = buttonOf(name);
        if (!button || !place) return;
        const { side, along, edge, away } = place;
        const at = on
            ? `calc(${along}%${on < 0 ? "-" : "+"}${Math.abs(on)}px)`
            : `${along}%`;
        const wanted = [
            `${side === "right" ? "right" : "left"}:${at}`,
            `${edge}:${away}%`,
        ]
            .sort()
            .join(" ");
        if (sidesOf(button.attrs.style) !== wanted)
            say(
                `The style of the ${name} places it elsewhere than the page says. It should have ${wanted.replace(" ", " and ")}.`,
                button,
            );
    };
    const wrong = places.wrong ?? places.start;
    const isCenter = wrong?.side === "center";
    const isRight = wrong?.side === "right";
    checkStyle(
        "check-button",
        places.start,
        places.start?.side === "center" ? -25 : 0,
    );
    if (hasShowAnswer) {
        let [first, second] = isRight ? [60, 0] : [0, 60];
        if (isCenter) [first, second] = [-55, 5];
        checkStyle("try-again-button", wrong, first);
        checkStyle("show-correct-button", wrong, second);
    } else checkStyle("try-again-button", wrong, isCenter ? -25 : 0);

    // What the row covers. English words make it some 200 pixels wide.
    const sizeClass = [...page.classes].find((c) =>
        /(Portrait|Landscape)$/.test(c),
    );
    const mm = sizeClass && pageMillimeters(sizeClass);
    if (!mm) return;
    const [width, height] = [mm.width, mm.height].map((n) => (n / 25.4) * 96);
    const rowOf = ({ side, along, edge, away }, wide) => {
        const x = (along / 100) * width;
        const y = (away / 100) * height;
        let left = x;
        if (side === "right") left = width - x - wide;
        if (side === "center") left = x - wide / 2;
        return [left, edge === "top" ? y : height - y - 36, wide, 36];
    };
    const warnOf = (place, wide, things, name) => {
        if (!place) return;
        const [x, y, w, h] = rowOf(place, wide);
        if (x < -1 || y < -1 || x + w > width + 1 || y + h > height + 1)
            say(`${name} would stand partly off the page.`);
        const under = things.find((e) => {
            const [left, top, wide, high] = [
                "left",
                "top",
                "width",
                "height",
            ].map((side) => pixelsOf(e, side) ?? 0);
            return (
                Math.min(x + w, left + wide) - Math.max(x, left) > 4 &&
                Math.min(y + h, top + high) - Math.max(y, top) > 4
            );
        });
        if (under) say(`${name} covers a part of this.`, under);
    };
    const targets = parts.filter((e) => "data-target-of" in e.attrs);
    const choices = parts.filter(
        (e) =>
            (e.has("game-choice") || "data-draggable-id" in e.attrs) &&
            !("data-in-drawer" in e.attrs),
    );
    if (settings?.showCheckButton !== false)
        warnOf(places.start, 50, [...targets, ...choices], "Check");
    if (!("data-game-script" in page.attrs)) {
        const answers = choices.filter((e) => e.has("game-choice"));
        for (const state of ["wrong", "correct"])
            warnOf(
                places[state] ?? places.start,
                200,
                [...targets, ...answers],
                "Play again and Next",
            );
    }
}
