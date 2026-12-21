// The book's toolbox settings as the tools restore from them. They live in this small module,
// rather than in toolbox.ts, so that a tool can save its state into them (readerToolsModel.ts
// does) without importing the whole toolbox.
import { postString } from "../../utils/bloomApi";
import type { IToolboxSettings } from "./toolbox";

let savedSettings: IToolboxSettings = {};

/**
 * The book's toolbox settings as last fetched from the server, with each tool state saved since
 * (saveToolState). A tool is handed these when it starts running, so that it can restore
 * whatever it saved in this book; see ITool.beginRestoreSettings and useToolLifecycle.ts.
 */
export function getSavedToolboxSettings(): IToolboxSettings {
    return savedSettings;
}

/** Called by toolbox.ts as each fetch of the book's toolbox settings arrives. */
export function setSavedToolboxSettings(settings: IToolboxSettings): void {
    savedSettings = settings;
}

/**
 * Save a tool's state in the book, and in the settings that getSavedToolboxSettings() returns.
 * A tool restores from those settings each time it starts running again on the same page (the
 * toolbox shown again, or the tool expanded again), and nothing fetches them again until the
 * page changes, so without this the tool would go back to the state that the book had when the
 * page loaded.
 */
export function saveToolState(toolId: string, state: string): void {
    savedSettings = { ...savedSettings, [toolId + "State"]: state };
    postString("editView/saveToolboxSetting", `state\t${toolId}\t${state}`);
}
