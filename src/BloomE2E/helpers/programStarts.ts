// See what Bloom asked another program to open, without that program opening. Several commands end
// by opening a window of another program: a log in the program that opens .txt files
// (ProcessExtra.SafeStartInFront), a new file in File Explorer
// (ProcessExtra.ShowFileInExplorerInFront). Those windows are out of a test's reach, and they take
// the foreground from the developer. While recording is on (e2e/recordProgramStarts, under --e2e
// only), Bloom records each such call instead of making it.
//
// Recording is off unless a test turns it on, because some tests check the File Explorer window that
// Bloom really opens (helpers/fileExplorer.ts). The fixture's Bloom outlives a test, so a test that
// turns recording on turns it off again in a finally block.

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
        record ? "true" : "false",
        "text/plain",
    );
}

/** The calls that Bloom recorded since recording was turned on, oldest first. */
export async function getRecordedProgramStarts(
    page: Page,
): Promise<IRecordedProgramStart[]> {
    return apiGetJson<IRecordedProgramStart[]>(page, "e2e/recordProgramStarts");
}
