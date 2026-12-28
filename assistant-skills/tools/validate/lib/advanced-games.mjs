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
// What the Game tool can show on a scripted page: the Theme menu, and the settings in GamePageAdvancedSettings.tsx.
const whatScriptCanUse = new Set([
    "theme",
    "allowTriesPerTask",
    "shuffleOptions",
    "tryAgainKeepsPlayersWork",
    "offerShowAnswer",
    "keepPlayerOnPageUntilFinished",
    "addScoreTo",
    "goToPageWhenFinished",
]);
const isObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInteger = (value) => Number.isInteger(value) && value >= 1;
const knownSettings = new Set([
    ...booleanSettings,
    ...stringSettings,
    "allowTriesPerTask",
]);

/** Task values are numbers, words, booleans, or lists of numbers or element ids. */
function isTaskValue(value) {
    if (Array.isArray(value))
        return (
            value.every(Number.isFinite) ||
            value.every((item) => typeof item === "string")
        );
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

/** Check page settings and task data without loading or executing the book's JavaScript. */
export function checkGameConfiguration(page, pageIds, add) {
    const say = (message) => add("game/configuration", message, page);
    const settings = readJson(page, "data-game-settings", add);
    if (settings !== undefined) {
        if (!isObject(settings))
            say("data-game-settings must be a JSON object.");
        else {
            for (const key of Object.keys(settings))
                if (!knownSettings.has(key))
                    say(`Bloom does not use the game setting "${key}".`);
            for (const key of booleanSettings)
                if (key in settings && typeof settings[key] !== "boolean")
                    say(`${key} must be true or false.`);
            for (const key of stringSettings)
                if (
                    key in settings &&
                    (typeof settings[key] !== "string" || !settings[key].length)
                )
                    say(`${key} must be a non-empty string.`);
            if (
                "allowTriesPerTask" in settings &&
                !positiveInteger(settings.allowTriesPerTask)
            )
                say("allowTriesPerTask must be a positive whole number.");
            if (
                settings.goToPageWhenFinished &&
                !pageIds.has(settings.goToPageWhenFinished)
            )
                say(
                    `goToPageWhenFinished names no page: ${settings.goToPageWhenFinished}.`,
                );
        }
    }
    for (const name of (page.attrs["data-game-script-uses"] ?? "").split(/\s+/))
        if (name && !whatScriptCanUse.has(name))
            say(
                `data-game-script-uses names "${name}", which the Game Tool does not know, so it shows nothing for it. It knows ${[...whatScriptCanUse].join(", ")}.`,
            );
    const rows = readJson(page, "data-game-tasks", add);
    if (rows === undefined) return;
    if (!page.attrs["data-game-script"])
        say("Task rows need a page with a game script.");
    if (!Array.isArray(rows) || !rows.length) {
        say("data-game-tasks needs an array with at least one task.");
        return;
    }
    rows.forEach((row, index) => {
        const label = `Task ${index + 1}`;
        if (!isObject(row)) say(`${label} must be an object.`);
        else {
            if ("allowTries" in row && !positiveInteger(row.allowTries))
                say(`${label}: allowTries must be a positive whole number.`);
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
