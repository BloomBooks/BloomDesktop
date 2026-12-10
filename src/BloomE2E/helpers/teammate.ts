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
import { expect, type Browser, type Page } from "@playwright/test";
import {
    connectOverCdpWithRetry,
    findShellPage,
    type IBloomApp,
} from "../fixtures/bloomTest";
import {
    launchBloom,
    type ICollectionSpec,
    type ILaunchedBloom,
} from "../fixtures/launchBloom";
import {
    describeProblems,
    startProblemDialogWatcher,
    type IBloomProblem,
} from "../fixtures/problemDialogWatcher";
import { slowed } from "../fixtures/slowMode";
import { applyRequestedViewport } from "../fixtures/viewport";
import {
    addPage,
    editBook,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "./bookMaking";
import { readPagesOnDisk } from "./bookHtml";
import { readZip } from "./bulkBloomPub";
import {
    clickBookTile,
    listEditableBooks,
    waitForCollectionReady,
    type IBookInfo,
} from "./collection";
import { confirmRemovePageDialog, openRemovePageDialog } from "./pageList";
import {
    createTeamCollection,
    registerTestUser,
    teamCollectionFolderIn,
    type ITestUser,
} from "./teamCollection";
import { switchTab } from "./workspace";
import { copyFolder } from "./folders";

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
    /** The process id of the teammate's Bloom, for driving its native windows. */
    readonly bloomPid: number;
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
 * Collection's settings. The teammate opens the collection twice: the first start registers the
 * user, and the second opens the collection as that user. Each start syncs the collection with the
 * Team Collection as it opens it, copying in the books that the teammate lacks; the first start may
 * copy none, since it opens the collection disconnected until the user is registered. Returns once
 * the second start's sync has ended, so that the teammate's collection holds every book.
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
        const page = await findShellPage(browser, launched!);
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
        const firstStart = await attach();
        await registerTestUser(
            firstStart,
            launched.userSettingsDir,
            options.user ?? kTeammateUser,
        );
        // restart() kills Bloom. Killed in the middle of copying a book in, the first start would
        // leave a book folder with some of its files and no TeamCollection.status, which the second
        // start takes for a new local book with the same name as one in the Team Collection. Bloom
        // says the collection is ready only once its startup sync has ended.
        await waitForCollectionReady(firstStart);
        const restartedAt = new Date();
        await launched.restart();
        const page = await attach();
        // The second start shows the collection before its sync has copied every book in. A book
        // listed while it is still being copied can show under an id of Bloom's own making, so a
        // test that reads the books then sees one of them missing.
        await waitForTeamCollectionSyncSince(
            launched.collectionDir,
            restartedAt,
        );
        const teammate: ITeammate = {
            page,
            collectionDir: launched.collectionDir,
            // launchBloom updates the pid in place when Bloom restarts.
            get bloomPid() {
                return launched!.bloomPid;
            },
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
        copyFolder(source, destination, {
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

/**
 * Wait until a sync with the Team Collection that started at `since` or later has ended in the
 * collection in `collectionDir`. Each sync writes to the Team Collection's log in the collection
 * folder (log.txt: one message per line, tab-separated, starting with the UTC time and the kind) a
 * "Reloaded" line as it starts and a "LogDisplayed" line as it ends.
 */
export async function waitForTeamCollectionSyncSince(
    collectionDir: string,
    since: Date,
): Promise<void> {
    const logPath = Path.join(collectionDir, "log.txt");
    await expect
        .poll(
            () => {
                if (!fs.existsSync(logPath)) return false;
                const kinds = fs
                    .readFileSync(logPath, "utf8")
                    .split(/\r?\n/)
                    .map((line) => line.split("\t"))
                    .filter(([time]) => new Date(time) >= since)
                    .map(([, kind]) => kind);
                const start = kinds.lastIndexOf("Reloaded");
                return (
                    start >= 0 && kinds.indexOf("LogDisplayed", start) > start
                );
            },
            {
                timeout: slowed(60000),
                message: `The teammate's sync with the Team Collection never ended (see ${logPath}).`,
            },
        )
        .toBe(true);
}

/** Two books in a Team Collection that User A made and User B joined. */
export interface ITeamCollectionWithTeammate {
    teammate: ITeammate;
    bookA: IBookInfo;
    bookB: IBookInfo;
}

/**
 * Set up the start of a two-user Team Collection test: User A (the fixture's Bloom, whose
 * collection is named `collectionName`) makes two Basic Books and turns the collection into a
 * Team Collection in `chosenFolder`, and User B joins it. Returns User B and the two books, as
 * User A's Bloom lists them, with User B's Bloom showing book B selected. When this fails once User
 * B is running, it stops User B, first keeping User B's log and collection in `evidenceDir`.
 */
export async function makeTeamCollectionWithTeammate(
    bloomApp: IBloomApp,
    chosenFolder: string,
    collectionName: string,
    evidenceDir: string,
): Promise<ITeamCollectionWithTeammate> {
    await makeBookFromTemplate(bloomApp.page, "Basic Book");
    await makeBookFromTemplate(bloomApp.page, "Basic Book");
    await switchTab(bloomApp.page, "collection");
    await createTeamCollection(bloomApp, chosenFolder);
    const teammate = await startTeammate(
        teamCollectionFolderIn(chosenFolder, collectionName),
        { name: collectionName, languages: ["en"] },
        { experimentalFeatures: ["team-collections"] },
    );
    try {
        const [bookA, bookB] = await listEditableBooks(bloomApp.page);
        expect(
            (await listEditableBooks(teammate.page))
                .map((book) => book.id)
                .sort(),
            "Sanity check: User B has both books",
        ).toEqual([bookA.id, bookB.id].sort());
        // A Bloom with no book selected does not refresh its tiles when a teammate checks a
        // book out or in (BL-17355), so User B selects one first, as a person at work would have.
        await clickBookTile(teammate.page, bookB.id);
        return { teammate, bookA, bookB };
    } catch (error) {
        await teammate.stop(evidenceDir);
        throw error;
    }
}

/**
 * End a two-user test: stop User B and delete the shared folder. When the test did not pass,
 * first keep what explains a transfer that went wrong (the shared folder, and User B's log and
 * collection) in the test's output folder, `teammate/`, since the fixture keeps only User A's.
 * Problem dialogs that User B's Bloom raised fail a test that would otherwise pass, and are
 * printed beside the error of one that failed already.
 */
export async function stopTeammateAfterTest(
    teammate: ITeammate | undefined,
    chosenFolder: string,
    passed: boolean,
    outputPath: string,
): Promise<void> {
    const evidenceDir = passed ? undefined : outputPath;
    if (evidenceDir)
        copyWhatCanBeRead(
            chosenFolder,
            Path.join(evidenceDir, "shared-folder"),
        );
    const problems = (await teammate?.stop(evidenceDir)) ?? [];
    fs.rmSync(chosenFolder, { recursive: true, force: true });
    if (problems.length > 0) {
        const description = `User B's Bloom: ${describeProblems(problems)}`;
        if (passed) throw new Error(description);
        console.error(description);
    }
}

/** The same book in the teammate's own collection folder. */
export function teammatesCopy(teammate: ITeammate, book: IBookInfo): IBookInfo {
    return {
        ...book,
        folderPath: Path.join(
            teammate.collectionDir,
            Path.basename(book.folderPath),
        ),
    };
}

const kTextBoxes = ".bloom-translationGroup:not(.bloom-imageDescription)";

/**
 * Change a book the way a person does when they work on it, in the Edit tab: add three pages,
 * type `text` on the first content page, and remove the last page. Leaves the Collections tab
 * showing. The book must be checked out to this Bloom's user.
 */
export async function changeBookPages(
    page: Page,
    book: IBookInfo,
    text: string,
): Promise<void> {
    await editBook(page, book.folderPath);
    await addPage(page, "Basic Text & Image", 3);
    const pages = await getContentPages(page);
    await goToPage(page, pages[0].id);
    await typeInGroup(page, kTextBoxes, "en", text);
    await goToPage(page, pages[pages.length - 1].id);
    await openRemovePageDialog(page);
    await confirmRemovePageDialog(page);
    await switchTab(page, "collection");
}

/** The ids of a book's pages, in order, as its file on disk has them. */
export async function pageIdsOnDisk(
    page: Page,
    bookFolder: string,
): Promise<string[]> {
    return (await readPagesOnDisk(page, bookFolder)).map((p) => p.id);
}

/** The text of a book's file on disk. */
export function bookFileText(bookFolder: string): string {
    const name = fs
        .readdirSync(bookFolder)
        .find((file) => file.endsWith(".htm"));
    if (!name) throw new Error(`No .htm file in ${bookFolder}`);
    return fs.readFileSync(Path.join(bookFolder, name), "utf8");
}
