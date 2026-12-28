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
