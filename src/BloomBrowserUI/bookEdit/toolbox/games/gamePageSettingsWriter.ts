import {
    GamePageSettings,
    kDefaultGamePageSettings,
    kGameSettingsAttribute,
    readGamePageSettings,
} from "bloom-player";

import { getGameOfPage } from "./gamesOfBook";

// Reading and writing, for the Game tool, the settings that a game page carries for the code that
// plays it (data-game-settings, read in play by bloom-player's readGamePageSettings). Every write
// goes through setGamePageSetting, so that a change to how the settings are stored touches this
// module and readGamePageSettings only.

// The settings that the Game tool's Advanced controls show and write.
export type WritableGamePageSettings = Omit<
    GamePageSettings,
    "pageSetsAnySetting"
> & {
    // Whether the page has a Check button. Without it, each tap on a choice, or each piece dropped in a place, says at
    // once whether it is right. A bloom-player that does not know this setting shows the Check button.
    showCheckButton: boolean;
    // What the reader gets for a question that took more than one try. bloom-player's readGamePageSettings explains each.
    scoring: string;
    // The two that a scripted game's rounds have (EditRoundsDialog.tsx). bloom-player reads them with the rounds.
    shuffleTasks: boolean;
    // Undefined: every round is played.
    stopAfterTasks: number | undefined;
};

const kDefaultSettings = {
    ...kDefaultGamePageSettings,
    showCheckButton: true,
    scoring: "anyTry",
    shuffleTasks: false,
    stopAfterTasks: undefined,
};

// The page's settings for the controls. A page whose settings bloom-player cannot read shows the
// defaults, and the first change drops what made them unreadable (setGamePageSetting).
export function readWritableGamePageSettings(
    page: HTMLElement,
): WritableGamePageSettings {
    let settings: GamePageSettings;
    try {
        settings = readGamePageSettings(page);
    } catch (e) {
        console.error(e);
        settings = { ...kDefaultSettings };
    }
    const { pageSetsAnySetting: _, ...writable } = settings;
    const named = {
        ...readSettingsObject(page),
        ...getGameOfPage(page)?.settings,
    };
    return {
        ...writable,
        showCheckButton: named.showCheckButton !== false,
        scoring: (named.scoring as string) ?? kDefaultSettings.scoring,
        shuffleTasks: named.shuffleTasks === true,
        stopAfterTasks: named.stopAfterTasks as number | undefined,
    };
}

// Sets one setting on the page. A setting at its default is removed rather than written, and a
// page that names no setting has no data-game-settings attribute, so that a page whose author
// changed nothing plays as game pages did before these settings existed. Keys that the page carries
// and this code does not write (the settings of later work, or of a script) are kept.
export function setGamePageSetting<K extends keyof WritableGamePageSettings>(
    page: HTMLElement,
    name: K,
    value: WritableGamePageSettings[K],
): void {
    const settings = readSettingsObject(page);
    if (
        value === kDefaultSettings[name] ||
        value === undefined ||
        value === ""
    ) {
        delete settings[name];
    } else {
        settings[name] = value;
    }
    dropUnreadableSettings(settings);
    if (Object.keys(settings).length === 0) {
        page.removeAttribute(kGameSettingsAttribute);
    } else {
        page.setAttribute(kGameSettingsAttribute, JSON.stringify(settings));
    }
}

// A setting whose value bloom-player cannot read would make it ignore every setting of the page,
// and the controls show the defaults for it, so it goes.
function dropUnreadableSettings(settings: Record<string, unknown>): void {
    if (isReadable(settings)) {
        return;
    }
    Object.keys(kDefaultSettings).forEach((key) => {
        if (key in settings && !isReadable({ [key]: settings[key] })) {
            delete settings[key];
        }
    });
}

// Whether bloom-player's readGamePageSettings accepts these settings.
function isReadable(settings: Record<string, unknown>): boolean {
    const probe = document.createElement("div");
    probe.setAttribute(kGameSettingsAttribute, JSON.stringify(settings));
    try {
        readGamePageSettings(probe);
        return true;
    } catch {
        return false;
    }
}

// The page's settings as the JSON object it carries. A page whose attribute is not a JSON object
// starts afresh: the Game tool is where an author puts it right.
function readSettingsObject(page: HTMLElement): Record<string, unknown> {
    const json = page.getAttribute(kGameSettingsAttribute);
    if (!json) {
        return {};
    }
    try {
        const parsed = JSON.parse(json);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch {
        // fall through
    }
    console.error(
        `Replacing ${kGameSettingsAttribute} that was not a JSON object: ${json}`,
    );
    return {};
}
