// A teammate for a Team Collection test: a second Bloom, on the same computer, whose own collection
// is joined to the Team Collection that the test's Bloom made. It plays User B of the manual cases,
// which had two people on two computers sharing a Dropbox folder: the two Blooms share the Team
// Collection's folder, each sees what the other checks out, in or deletes there, and each is
// registered to its own user, which is who a Team Collection says has a book checked out.
//
// Both Blooms run at once, as two people's would. An e2e launch skips Bloom's one-instance-only
// token, and each Bloom's browser keeps its own data folder (named after its port), so each answers
// CDP on its own port.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { connectOverCdpWithRetry, findShellPage } from "../fixtures/bloomTest";
import {
    launchBloom,
    type ICollectionSpec,
    type ILaunchedBloom,
} from "../fixtures/launchBloom";
import {
    startProblemDialogWatcher,
    type IBloomProblem,
} from "../fixtures/problemDialogWatcher";
import { applyRequestedViewport } from "../fixtures/viewport";
import { readZip } from "./bulkBloomPub";
import { registerTestUser, type ITestUser } from "./teamCollection";

/** User B of a two-user test: the teammate's Bloom is registered to them. */
export const kTeammateUser: ITestUser = {
    firstName: "Second",
    surname: "Teammate",
    email: "second.teammate@example.com",
};

/** The teammate's Bloom, with its shell page. Stop it before the test ends. */
export interface ITeammate {
    /** The teammate's shell page. A restart replaces it, so read it from here each time. */
    page: Page;
    /** The teammate's collection folder. */
    collectionDir: string;
    /** The teammate's Bloom log, which a failing test can keep as evidence. */
    logPath: string;
    /**
     * Find the teammate's shell page again after Bloom rebuilt it in the same process, as
     * reloading the collection does (helpers/teamCollection.ts clickAndFollowReload). Updates
     * `page` and returns it.
     */
    reattachToShell: () => Promise<Page>;
    /**
     * Close the CDP connection, kill the teammate's Bloom and delete its folder. Returns the
     * problem dialogs that the teammate's Bloom raised (and that were closed) while it ran, which
     * should fail the test. With `evidenceDir`, first copies the teammate's log and collection
     * there, for a test that failed.
     */
    stop: (evidenceDir?: string) => Promise<IBloomProblem[]>;
}

/**
 * Make `collectionDir` a local collection joined to the Team Collection in `sharedFolder`, as
 * joining one does (FolderTeamCollection.SetupMinimumLocalCollectionFilesForRepo): a link file
 * naming the shared folder, and the collection files that the shared folder keeps in "Other
 * Collection Files.zip" in place of the folder's own. Bloom fetches the books when it opens it.
 */
export function linkToTeamCollection(
    collectionDir: string,
    sharedFolder: string,
): void {
    for (const file of fs.readdirSync(collectionDir))
        if (file.endsWith(".bloomCollection"))
            fs.rmSync(Path.join(collectionDir, file));
    const zipPath = Path.join(
        sharedFolder,
        "Other",
        "Other Collection Files.zip",
    );
    for (const entry of readZip(fs.readFileSync(zipPath))) {
        if (entry.name.endsWith("/")) continue;
        const target = Path.join(collectionDir, entry.name);
        fs.mkdirSync(Path.dirname(target), { recursive: true });
        fs.writeFileSync(target, entry.content);
    }
    fs.writeFileSync(
        Path.join(collectionDir, "TeamCollectionLink.txt"),
        sharedFolder,
        "utf8",
    );
}

/**
 * Start the teammate: a second Bloom on a collection of its own joined to the Team Collection in
 * `sharedFolder`, registered to `user`. `collectionSpec` names the teammate's folder, which should
 * have the Team Collection's name, as joining gives it; its languages are replaced by the Team
 * Collection's settings. The teammate opens the collection twice: Bloom leaves a Team Collection
 * disconnected while nobody is registered, so the first start registers the user, and the second
 * connects and fetches the books. Returns once the teammate's shell page is ready.
 */
export async function startTeammate(
    sharedFolder: string,
    collectionSpec: ICollectionSpec,
    options: {
        experimentalFeatures?: string[];
        user?: ITestUser;
    } = {},
): Promise<ITeammate> {
    let launched: ILaunchedBloom | undefined;
    let browser: Browser | undefined;
    // Watches the teammate's Bloom for problem dialogs, as the fixture watches User A's: read the
    // connection at each scan, since attach() replaces it.
    const watcher = startProblemDialogWatcher(() => browser);
    const attach = async (): Promise<Page> => {
        await browser?.close();
        browser = await connectOverCdpWithRetry(launched!.cdpPort);
        const page = await findShellPage(browser, launched!.httpPort);
        await applyRequestedViewport(page);
        return page;
    };
    try {
        launched = await launchBloom({
            collectionSpec,
            experimentalFeatures: options.experimentalFeatures,
            // A temp folder of its own, so that it keeps a log of its own: two Blooms writing one
            // %TEMP%\SIL\Bloom\Log.txt would overwrite each other's.
            tempFolderName: "teammate-temp",
            prepareCollection: (dir) => linkToTeamCollection(dir, sharedFolder),
        });
        await registerTestUser(await attach(), options.user ?? kTeammateUser);
        await launched.restart();
        const teammate: ITeammate = {
            page: await attach(),
            collectionDir: launched.collectionDir,
            logPath: Path.join(launched.tempDir!, "SIL", "Bloom", "Log.txt"),
            reattachToShell: async () => {
                teammate.page = await attach();
                return teammate.page;
            },
            stop: async (evidenceDir) => {
                await watcher.scanNow();
                const problems = watcher.takeProblems();
                watcher.stop();
                await browser?.close();
                if (evidenceDir) {
                    copyWhatCanBeRead(
                        teammate.logPath,
                        Path.join(evidenceDir, "Log.txt"),
                    );
                    copyWhatCanBeRead(
                        teammate.collectionDir,
                        Path.join(evidenceDir, "collection"),
                    );
                }
                await launched?.stop();
                return problems;
            },
        };
        return teammate;
    } catch (error) {
        watcher.stop();
        await browser?.close();
        await launched?.stop();
        throw error;
    }
}

/**
 * Copy a file or folder for a failed test's evidence, leaving out any file that another process
 * holds open (on Windows accessSync checks only attributes, so this really opens each file).
 * Never throws: evidence is best effort and must not hide the test's own error.
 */
export function copyWhatCanBeRead(source: string, destination: string): void {
    try {
        if (!fs.existsSync(source)) return;
        fs.cpSync(source, destination, {
            recursive: true,
            errorOnExist: false,
            filter: (path) => {
                if (fs.statSync(path).isDirectory()) return true;
                try {
                    fs.closeSync(fs.openSync(path, "r"));
                    return true;
                } catch {
                    console.warn(`Left out of the evidence (locked?): ${path}`);
                    return false;
                }
            },
        });
    } catch (error) {
        console.warn(`Could not copy ${source} as evidence: ${error}`);
    }
}
