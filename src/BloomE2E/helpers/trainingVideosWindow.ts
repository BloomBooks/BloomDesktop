// Read the window that Help > Training Videos opens. Bloom shows its list of training videos
// (infoPages/TrainingVideos-<lang>.htm) in a WinForms window of its own, a ShowReleaseNotesDialog
// that holds an Internet Explorer control (WorkspaceView.ShowTrainingVideos). CDP cannot see that
// window, so it is read through Win32, as helpWindow.ts reads Bloom's help window.
//
// The window takes the foreground, so a test that uses this skips under launchWithDontDisturb().

import { expect } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    closeHtmlWindowsTitled,
    type IHelpWindow,
    listHtmlWindowsTitled,
} from "./helpWindow";

/** What the Training Videos window showed. */
export interface ITrainingVideosShown {
    /** How many links its page has, each a video or a list of videos to watch in a browser. */
    videoLinks: number;
}

/**
 * Do `open` (choosing Help > Training Videos), wait until Bloom shows a window titled
 * `windowTitle` (the command's label in the UI language) with its page fully loaded, close that
 * window as a person does with its close box, and return what the page showed. There must be no
 * such window open before.
 */
export async function openTrainingVideosAndReadPage(
    pid: number,
    windowTitle: string,
    open: () => Promise<void>,
): Promise<ITrainingVideosShown> {
    expect(
        await listHtmlWindowsTitled(pid, windowTitle),
        `a "${windowTitle}" window was already open`,
    ).toEqual([]);
    await open();
    const isLoaded = (w: IHelpWindow) =>
        w.visible && w.readyState === "complete" && w.problem === "";
    let lastSeen: IHelpWindow[] = [];
    try {
        await expect
            .poll(
                async () => {
                    lastSeen = await listHtmlWindowsTitled(pid, windowTitle);
                    return lastSeen.some(isLoaded);
                },
                {
                    message: `Help > Training Videos did not open a "${windowTitle}" window with its page loaded`,
                    timeout: slowed(30000),
                },
            )
            .toBe(true);
    } catch (error) {
        // The window is modal, so close whatever opened, but report the failure to open it, not a
        // failure to close.
        await closeHtmlWindowsTitled(pid, windowTitle).catch(() => undefined);
        (error as Error).message += `\nLast seen: ${JSON.stringify(lastSeen)}`;
        throw error;
    }
    await closeHtmlWindowsTitled(pid, windowTitle);
    return { videoLinks: lastSeen.find(isLoaded)!.linkCount };
}
