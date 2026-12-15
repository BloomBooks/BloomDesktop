// See what Bloom asked another program to open, without that program opening. Several commands end
// by opening a window of another program: a log in the program that opens .txt files
// (ProcessExtra.SafeStartInFront), a new file in File Explorer
// (ProcessExtra.ShowFileInExplorerInFront). Those windows are out of a test's reach, and they take
// the foreground from the developer. While recording is on (e2e/recordProgramStarts, under --e2e
// only), Bloom records each such call instead of making it.
//
// Recording is off unless a test turns it on, because some tests check the File Explorer window that
// Bloom really opens (helpers/fileExplorer.ts). The fixture's Bloom outlives a test, so a spec that
// turns recording on turns it off again in test.afterEach.

import type { Page } from "@playwright/test";
import { apiGetJson, apiPost } from "./api";

/** One call that Bloom recorded instead of opening another program. */
export interface IRecordedProgramStart {
    /** "start" for SafeStartInFront (open a file, folder or URL), "showInExplorer" for ShowFileInExplorerInFront. */
    kind: "start" | "showInExplorer";
    /** The file, folder, URL or command that Bloom was asked to open. */
    target: string;
}

/**
 * Turn recording on (Bloom records the calls instead of opening other programs) or off (Bloom opens
 * them again). Either way, what Bloom recorded until now is dropped.
 */
export async function recordProgramStarts(
    page: Page,
    record: boolean,
): Promise<void> {
    await apiPost(
        page,
        "e2e/recordProgramStarts",
        JSON.stringify(record),
        "application/json",
    );
}

/**
 * The calls that Bloom recorded since recording was turned on or since the last call to this, oldest
 * first. Bloom forgets them as it answers, so the next call sees only what came after; recording
 * stays on.
 */
export async function takeRecordedProgramStarts(
    page: Page,
): Promise<IRecordedProgramStart[]> {
    return apiGetJson<IRecordedProgramStart[]>(page, "e2e/recordProgramStarts");
}
