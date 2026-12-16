// What the Bloom under test asked to open outside itself.
//
// Under --e2e, every request that Bloom makes through ProcessExtra to open something outside
// itself is recorded, and the test reads the record over the e2e/startedOutsideBloom hook
// (E2eTestingApi): a website it would send to the system browser, a file it would open in another
// program, a folder it shows in File Explorer, and a help topic. The requests that would start the
// system browser or another program (ProcessExtra.SafeStartInFront and StartInFront) start
// nothing, so a run opens no browser tab on the machine. ShowFileInExplorerInFront and
// HelpLauncher.Show still open File Explorer and the help viewer, which helpers/fileExplorer.ts and
// helpers/helpWindow.ts read.

import type { Page } from "@playwright/test";
import { apiGetJson, apiPost } from "./api";

/** One request that Bloom made to open something outside itself. */
export interface IStartedOutsideBloom {
    /** Which of Bloom's methods was asked. */
    method:
        | "SafeStartInFront"
        | "StartInFront"
        | "ShowFileInExplorerInFront"
        | "HelpLauncher.Show";
    /** What it was asked to open: an address, a file, a folder, a program or a help file. */
    target: string;
    /** The arguments for the program, or the help topic, when there were any. */
    arguments: string | null;
}

/**
 * Every request that Bloom has made to open something outside itself since it started, or since
 * the last forgetStartedOutsideBloom, oldest first. Bloom records a request before it would have
 * opened anything, so a test that has just clicked polls for the one it expects.
 */
export async function getStartedOutsideBloom(
    page: Page,
): Promise<IStartedOutsideBloom[]> {
    return apiGetJson<IStartedOutsideBloom[]>(page, "e2e/startedOutsideBloom");
}

/** Make Bloom forget the requests that it has recorded so far. */
export async function forgetStartedOutsideBloom(page: Page): Promise<void> {
    await apiPost(page, "e2e/startedOutsideBloom");
}
