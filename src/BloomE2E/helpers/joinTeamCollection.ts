// Joining a Team Collection, as a person does who opens its "Join this Team Collection.JoinBloomTC"
// file: Bloom starts on that file, shows its Join dialog before any main window, and then opens the
// collection that joining made or found in Documents\Bloom.
//
// launchBloomOnJoinFile (fixtures/launchBloom.ts) starts that Bloom. The helpers here find its
// dialogs, press Join, follow it into the joined collection, and clean up after it.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import {
    expect,
    type Browser,
    type Locator,
    type Page,
} from "@playwright/test";
import { connectOverCdpWithRetry, findShellPage } from "../fixtures/bloomTest";
import {
    launchBloomOnJoinFile,
    type ILaunchedJoiningBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { applyRequestedViewport } from "../fixtures/viewport";
import { newCollectionParentFolder } from "./newCollectionWizard";
import type { ITestUser } from "./teamCollection";
import { kTeammateUser } from "./teammate";
import { copyFolder } from "./folders";

/** The file in a Team Collection's shared folder that a teammate opens to join it. */
export const kJoinFileName = "Join this Team Collection.JoinBloomTC";

/** The join file of the Team Collection in `sharedFolder`. */
export function joinFileIn(sharedFolder: string): string {
    return Path.join(sharedFolder, kJoinFileName);
}

/**
 * The folder where joining puts the local collection of a Team Collection named
 * `collectionName`: <name> under the Bloom folder of the Windows Documents folder, wherever
 * Windows keeps that (NewCollectionWizard.DefaultParentDirectoryForCollections).
 */
export function joinedCollectionFolder(collectionName: string): string {
    return Path.join(newCollectionParentFolder(), collectionName);
}

/** Whether a process with this pid is still running. */
export function isProcessRunning(pid: number): boolean {
    try {
        // Signal 0 sends nothing; it only checks that the process exists.
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM means it exists but is not ours to signal.
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/**
 * Wait for the page of `browser` that shows `selector`, as a dialog that Bloom opens in a window
 * of its own does, and return it.
 */
export async function findPageShowing(
    browser: Browser,
    selector: string,
    timeoutMs = slowed(60000),
): Promise<Page> {
    const pages = () =>
        browser
            .contexts()
            .flatMap((context) => context.pages())
            .filter((page) => !page.url().startsWith("devtools://"));
    let found: Page | undefined;
    try {
        await expect
            .poll(
                async () => {
                    for (const page of pages()) {
                        try {
                            if ((await page.locator(selector).count()) > 0) {
                                found = page;
                                return true;
                            }
                        } catch (error) {
                            // A page that closed while we asked is not the one; any other failure is real.
                            if (page.isClosed()) continue;
                            throw error;
                        }
                    }
                    return false;
                },
                { timeout: timeoutMs },
            )
            .toBe(true);
    } catch {
        const shown = await Promise.all(
            pages().map(async (page) =>
                (
                    await page
                        .locator("body")
                        .innerText({ timeout: slowed(2000) })
                        .catch(() => "(unreadable)")
                ).slice(0, 300),
            ),
        );
        throw new Error(
            `No page of Bloom's showed ${selector}. Its pages showed:\n` +
                (shown.map((text) => `- ${text}`).join("\n") || "(none)"),
        );
    }
    return found!;
}

/** What the Join dialog (JoinTeamCollectionDialog.tsx) says, and its button to go on. */
export interface IJoinDialog {
    page: Page;
    /** The dialog's title, e.g. 'Join the Bloom Team Collection "X" (experimental)'. */
    title: string;
    /** The dialog's text below the title. */
    text: string;
    /** The button that goes on: "Join", "Join and Merge" or "Open". */
    goOnButton: Locator;
}

/** What the "Syncing Team Collection" dialog said, once it was done. */
export interface ISyncReport {
    messages: string[];
}

/** A Bloom started on a Team Collection's join file, and the connection to its browser. */
export interface IJoiningBloom {
    launched: ILaunchedJoiningBloom;
    /** The connection to the browser of the dialogs, or of the joined collection once followed. */
    browser: Browser;
    /** The Join dialog, once Bloom shows it. */
    joinDialog: () => Promise<IJoinDialog>;
    /**
     * Wait until Bloom, once joining is done, has the collection in `collectionDir` open, and
     * return its shell page.
     */
    followToCollection: (collectionDir: string) => Promise<Page>;
    /**
     * Wait for the "Syncing Team Collection" dialog that Bloom shows, once joining has made or
     * found the collection in `collectionDir` and before its main window, when joining met
     * problems (it closes by itself otherwise). Read what it says once it is done, and press its
     * Close button. Call followToCollection after it.
     */
    closeSyncDialogWithProblems: (
        collectionDir: string,
    ) => Promise<ISyncReport>;
    /** Close the connection and kill that Bloom. */
    stop: () => Promise<void>;
}

/**
 * Start a Bloom on the join file of the Team Collection in `sharedFolder`, registered to
 * `registeredAs`: User B (kTeammateUser) when it is not given, and nobody when it is null. That
 * Bloom keeps its settings in a new folder of its own, so nobody else's registration reaches it.
 * With `asIfAnotherBloomRuns`, it finds its single-instance token taken, as when a person has Bloom
 * open (see ILaunchJoinOptions).
 */
export async function startJoiningBloom(
    sharedFolder: string,
    options: {
        asIfAnotherBloomRuns?: boolean;
        registeredAs?: ITestUser | null;
    } = {},
): Promise<IJoiningBloom> {
    const { registeredAs = kTeammateUser } = options;
    const launched = await launchBloomOnJoinFile(joinFileIn(sharedFolder), {
        experimentalFeatures: ["team-collections"],
        asIfAnotherBloomRuns: options.asIfAnotherBloomRuns,
        registeredAs: registeredAs ?? undefined,
    });
    let browser: Browser;
    try {
        browser = await connectOverCdpWithRetry(launched.cdpPort);
    } catch (error) {
        await launched.stop();
        throw error;
    }
    // The collection whose Bloom server and browser `joining.browser` is connected to, once joining
    // is done: the same process opens it on a server and a browser of its own.
    let connectedTo: string | undefined;
    const connectTo = async (collectionDir: string) => {
        if (connectedTo === collectionDir) return;
        const ports = await launched.followToCollection(collectionDir);
        await joining.browser.close();
        joining.browser = await connectOverCdpWithRetry(ports.cdpPort);
        connectedTo = collectionDir;
    };
    const joining: IJoiningBloom = {
        launched,
        browser,
        joinDialog: async () => {
            const page = await findPageShowing(joining.browser, "button");
            // The dialog's title and buttons are drawn once its strings are localized.
            const goOnButton = page
                .getByRole("button", { name: /^(Join|Join and Merge|Open)$/ })
                .first();
            await expect(goOnButton).toBeVisible({ timeout: slowed(30000) });
            const title = (await page.locator("h1").first().innerText()).trim();
            const text = (await page.locator("body").innerText()).trim();
            return { page, title, text, goOnButton };
        },
        followToCollection: async (collectionDir) => {
            await connectTo(collectionDir);
            const page = await findShellPage(
                joining.browser,
                launched.httpPort,
                launched,
            );
            await applyRequestedViewport(page);
            return page;
        },
        closeSyncDialogWithProblems: async (collectionDir) => {
            await connectTo(collectionDir);
            const page = await findPageShowing(
                joining.browser,
                '[data-testid="progress-box-log"]',
            );
            const closeButton = page.getByRole("button", {
                name: "Close",
                exact: true,
            });
            // The dialog offers Close only once the sync is done.
            await expect(
                closeButton,
                "The Syncing Team Collection dialog never finished",
            ).toBeVisible({ timeout: slowed(120000) });
            const messages = (
                await page
                    .getByTestId("progress-box-log")
                    .locator("p")
                    .allInnerTexts()
            ).map((message) => message.trim());
            await closeButton.click();
            return { messages };
        },
        stop: async () => {
            await joining.browser.close().catch(() => {});
            await launched.stop();
        },
    };
    return joining;
}

/**
 * Copy the book in `bookFolder` into `destinationParent` as `newName`, as a person copies a book
 * folder in File Explorer. With `newId`, the copy gets a book id of its own; otherwise it keeps
 * the original's. With `marker`, the copy's .htm file ends with a comment that holds it, which
 * tells the copy from the original, also inside the copy's .bloom file in a Team Collection.
 * Returns the copy's folder.
 */
export function copyBookFolder(
    bookFolder: string,
    destinationParent: string,
    newName: string,
    options: { newId?: boolean; marker?: string } = {},
): string {
    const copy = Path.join(destinationParent, newName);
    copyFolder(bookFolder, copy);
    // A Team Collection's files in a book folder belong to that collection, not to the copy.
    fs.rmSync(Path.join(copy, "TeamCollection.status"), { force: true });
    const oldName = Path.basename(bookFolder);
    const htmPath = Path.join(copy, `${newName}.htm`);
    if (oldName !== newName)
        fs.renameSync(Path.join(copy, `${oldName}.htm`), htmPath);
    if (options.newId) {
        const metaPath = Path.join(copy, "meta.json");
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
        const oldId = meta.bookInstanceId as string;
        const newId = crypto.randomUUID();
        meta.bookInstanceId = newId;
        fs.writeFileSync(metaPath, JSON.stringify(meta));
        fs.writeFileSync(
            htmPath,
            fs.readFileSync(htmPath, "utf8").split(oldId).join(newId),
        );
    }
    if (options.marker)
        fs.appendFileSync(
            htmPath,
            `
<!-- ${options.marker} -->
`,
            "utf8",
        );
    return copy;
}

/**
 * Delete the collection that joining made in Documents\Bloom, once the Bloom that had it open is
 * gone. Never throws: a leftover folder must not hide the test's own result.
 */
export function deleteJoinedCollection(collectionDir: string): void {
    try {
        fs.rmSync(collectionDir, {
            recursive: true,
            force: true,
            maxRetries: 5,
        });
    } catch (error) {
        console.warn(`Could not delete ${collectionDir}: ${error}`);
    }
}
