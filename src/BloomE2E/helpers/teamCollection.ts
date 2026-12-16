// Making the open collection a Team Collection, and checking its books out and in, the way a
// person does: through the Team Collection page of Collection Settings and the status panel on the
// Collections tab.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { apiGet, apiGetJson, apiPost } from "./api";
import { waitForCollectionReady } from "./collection";
import {
    clickAndFollowRestart,
    openCollectionSettings,
    showCollectionSettingsPage,
} from "./collectionSettings";
import type { IBloomApp } from "../fixtures/bloomTest";
import { noteTestChangesRegistration } from "../fixtures/registrationFile";
import { registrationFileOf } from "./registration";
import { realClick } from "./realClick";
import { armFileChooser } from "./talkingBook";
import { slowed } from "../fixtures/slowMode";

/** Who a Bloom is registered to: a Team Collection knows each teammate by their email. */
export interface ITestUser {
    firstName: string;
    surname: string;
    email: string;
}

/** The user registerTestUser gives a Bloom unless told otherwise: User A of a two-user test. */
export const kTestUser: ITestUser = {
    firstName: "E2E",
    surname: "Tester",
    email: "e2e.tester@example.com",
};

/**
 * Give the Bloom showing `page`, which keeps its user settings in `userSettingsDir`, a registered
 * user with an email. Creating a Team Collection and checking a book out both need one, and the
 * registration dialog that otherwise asks for it is not what a test of either is about.
 */
export async function registerTestUser(
    page: Page,
    userSettingsDir: string,
    user: ITestUser = kTestUser,
): Promise<void> {
    noteTestChangesRegistration(registrationFileOf(userSettingsDir));
    await apiPost(
        page,
        "registration/userInfo",
        JSON.stringify({
            ...user,
            organization: "SIL",
            usingFor: "Testing",
            hadEmailAlready: false,
        }),
        "application/json",
    );
}

/** The Create a Team Collection button on the Team Collection page of Collection Settings. */
export function createTeamCollectionButton(page: Page) {
    return page.getByRole("button", {
        name: "Create a Team Collection",
        exact: true,
    });
}

/**
 * The Create a Team Collection dialog, found by its folder label: its checklist mentions
 * Collection Settings, so the settings dialog's helpers would match it too while it is open.
 */
export function createTeamCollectionDialog(page: Page) {
    return page
        .getByRole("dialog")
        .filter({ hasText: "LAN or Dropbox Folder:" });
}

/**
 * Make the open collection a Team Collection whose shared folder goes in `sharedFolder`, as a
 * person does: Collection Settings > Team Collection > Create a Team Collection, choose the folder,
 * tick the four checklist boxes, Create & Restart. Bloom copies every book of the collection into
 * the shared folder, checked in, then reopens the collection. Returns the new shell page once the
 * collection is ready again. Registers a user first, since Bloom will not create one without.
 *
 * The collection must be on a tier above Basic, with the "team-collections" experimental feature on.
 */
export async function createTeamCollection(
    bloomApp: IBloomApp,
    sharedFolder: string,
): Promise<Page> {
    await registerTestUser(bloomApp.page, bloomApp.userSettingsDir);
    const createAndRestart = await fillCreateTeamCollectionDialog(
        bloomApp.page,
        sharedFolder,
    );
    return clickAndFollowRestart(bloomApp, createAndRestart);
}

/**
 * Open Collection Settings > Team Collection > Create a Team Collection, choose `sharedFolder` and
 * tick the four checklist boxes, as createTeamCollection does, and return the Create & Restart
 * button, enabled, without pressing it.
 */
export async function fillCreateTeamCollectionDialog(
    page: Page,
    sharedFolder: string,
): Promise<Locator> {
    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Team Collection");
    await realClick(createTeamCollectionButton(page));
    const dialog = createTeamCollectionDialog(page);
    await expect(dialog).toBeVisible();

    await armFileChooser(page, sharedFolder);
    await realClick(dialog.getByRole("button", { name: /Choose Folder/i }));
    await expect(dialog.getByText(sharedFolder, { exact: true })).toBeVisible();
    const checkboxes = dialog.getByRole("checkbox");
    await expect(checkboxes).toHaveCount(4);
    for (const checkbox of await checkboxes.all()) await realClick(checkbox);
    const createAndRestart = dialog.getByRole("button", {
        name: /Create & Restart/i,
    });
    await expect(createAndRestart).toBeEnabled();
    return createAndRestart;
}

/** Whether Bloom says the selected book may be changed here (in a Team Collection: checked out to me). */
export async function isSelectedBookSaveable(page: Page): Promise<boolean> {
    const info = await apiGetJson<{ saveable: boolean }>(
        page,
        "app/selectedBookInfo",
    );
    return info.saveable;
}

/**
 * Check the selected book out with the Check out book button of the Team Collection status panel
 * on the Collections tab, and wait until Bloom says the book may be changed.
 */
export async function checkOutSelectedBook(page: Page): Promise<void> {
    expect(
        await isSelectedBookSaveable(page),
        "Sanity check: the book to check out should not already be changeable",
    ).toBe(false);
    await realClick(page.locator("button.checkout-button"));
    await expect
        .poll(() => isSelectedBookSaveable(page), {
            timeout: slowed(30000),
            message: "Bloom never said the book was checked out to me",
        })
        .toBe(true);
    await expect(
        page.locator("button.checkin-button"),
        "the status panel should offer to check the book in",
    ).toBeVisible();
}

/**
 * Type a comment in "What changes did you make?" of the selected book's status panel, and wait
 * until Bloom has it.
 */
export async function typeCheckInComment(
    page: Page,
    comment: string,
): Promise<void> {
    const box = statusPanel(page).locator("input[type=text]");
    await expect(box).toBeVisible();
    const posted = page.waitForResponse(
        (response) =>
            response.url().includes("teamCollection/checkinMessage") &&
            response.request().postData() === comment,
    );
    await box.fill(comment);
    await posted;
}

/**
 * Check the selected book in with the Check in book button of the Team Collection status panel on
 * the Collections tab, and wait until Bloom says the book may no longer be changed.
 */
export async function checkInSelectedBook(page: Page): Promise<void> {
    expect(
        await isSelectedBookSaveable(page),
        "Sanity check: the book to check in should be checked out to me",
    ).toBe(true);
    await realClick(page.locator("button.checkin-button"));
    await expect
        .poll(() => isSelectedBookSaveable(page), {
            timeout: slowed(60000),
            message: "Bloom never said the book was checked in",
        })
        .toBe(false);
    await expect(
        page.locator("button.checkout-button"),
        "the status panel should offer to check the book out",
    ).toBeVisible();
}

/**
 * The folder that Create a Team Collection makes inside the folder that a person chose: Bloom
 * names it after the collection, with " - TC" after the name.
 */
export function teamCollectionFolderIn(
    chosenFolder: string,
    collectionName: string,
): string {
    return Path.join(chosenFolder, `${collectionName} - TC`);
}

/**
 * A Bloom whose shell page a test can find again after Bloom rebuilds it, as reloading a
 * collection does: the fixture's bloomApp, or a teammate (helpers/teammate.ts).
 */
export interface IShellOwner {
    page: Page;
    reattachToShell: () => Promise<Page>;
}

/**
 * Wait until a sync with the Team Collection that started at `since` or later has run to its end
 * in the collection in `collectionDir`. Each sync writes to the Team Collection's log in the
 * collection folder (log.txt: one message per line, tab-separated, starting with the UTC time and
 * the kind) a "Reloaded" line as it starts and a "LogDisplayed" line when it runs to its end. A
 * sync that Bloom abandons, such as for a book that is still downloading, writes no
 * "LogDisplayed", so this times out on it. Bloom shows the collection, and says that it is ready,
 * before that sync ends.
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
                return start >= 0 && kinds.includes("LogDisplayed", start);
            },
            {
                intervals: [250],
                timeout: slowed(60000),
                message: `Bloom's sync with the Team Collection never ended (see ${logPath}).`,
            },
        )
        .toBe(true);
}

/**
 * Click a button that makes Bloom reload the collection, such as Reload on the status panel or
 * Reload Collection in the Team Collection dialog. Bloom rebuilds the shell page, so this waits
 * for the old page to close, finds the new one (app.page from here on) and returns it once the
 * collection is ready again.
 */
export async function clickAndFollowReload(
    app: IShellOwner,
    button: Locator,
): Promise<Page> {
    const pageClosed = app.page.waitForEvent("close", {
        timeout: slowed(60000),
    });
    // Pre-handled, so that a click that fails for another reason cannot surface later as an
    // unhandled rejection charged to some other test.
    pageClosed.catch(() => undefined);
    // Bloom can tear the page down before Playwright finishes its click; a "closed" error means
    // that the click landed.
    await realClick(button).catch((error) => {
        if (!/closed/i.test(String(error))) throw error;
    });
    await pageClosed;
    const newPage = await app.reattachToShell();
    await waitForCollectionReady(newPage);
    return newPage;
}

/**
 * Poll `read` until it gives `expected`, in a Bloom that has to notice what a teammate did in the
 * shared folder. Bloom handles such changes one at a time, one for each WinForms Idle event
 * (TeamCollection.HandleRemoteBookChangesOnIdle), and Idle comes only after a message reaches
 * Bloom's UI thread. A person's mouse over the window makes plenty, but the off-screen window of
 * an e2e run gets few, so each poll first asks Bloom something that it answers on its UI thread
 * (e2e/shellUrl), which makes sure that another Idle comes.
 */
export async function pollWhileBloomCatchesUp<T>(
    page: Page,
    read: () => Promise<T>,
    expected: T,
    message: string,
    timeout = slowed(60000),
): Promise<void> {
    await expect
        .poll(
            async () => {
                await apiGet(page, "e2e/shellUrl").catch(() => undefined);
                return read();
            },
            { timeout, message },
        )
        .toEqual(expected);
}

/**
 * The Team Collection button in the top bar. Its label says the Team Collection's state: "Team
 * Collection", "Updates Available", "Problems Encountered" or "Disconnected".
 */
export function teamCollectionButton(page: Page): Locator {
    return page.getByTestId("team-collection-button");
}

/**
 * The avatar on a book's tile in the collection, which a Team Collection shows while the book is
 * checked out, with the initials of the first name of whoever has it checked out (the test users
 * have no picture).
 */
export function bookTileAvatar(page: Page, bookId: string): Locator {
    return page.locator(`[data-book-id="${bookId}"] .avatar`);
}

/** The Team Collection status panel under the selected book's preview. */
export function statusPanel(page: Page): Locator {
    return page.locator(".status-panel");
}

/** One row of a Team Collection history table, as the table shows it. */
export interface IHistoryRow {
    /** The book's title; only the Team Collection dialog's table, which lists every book, has it. */
    title?: string;
    who: string;
    what: string;
    comment: string;
}

/**
 * The rows of a history table: the History tab of the book preview (one book), or that of the
 * Team Collection dialog (every book, with a Title column), newest first, as Bloom lists them.
 */
export async function readHistoryTable(table: Locator): Promise<IHistoryRow[]> {
    const rows = await table.locator("tbody tr").all();
    const result: IHistoryRow[] = [];
    for (const row of rows) {
        const cells = (await row.locator(":scope > td").allInnerTexts()).map(
            (text) => text.trim(),
        );
        // The book's table: When, avatar, Who, What, Comment. The dialog's adds a thumbnail and
        // the Title after When.
        const [who, what, comment] = cells.slice(-3);
        result.push(
            cells.length > 5
                ? { title: cells[2], who, what, comment }
                : { who, what, comment },
        );
    }
    return result;
}

/**
 * Wait until a history table's newest row has `expected` (some or all of its columns). The table
 * shows as soon as it opens and fills in when Bloom answers its request for the history, so a
 * single read can find it still empty.
 */
export async function expectHistoryToStartWith(
    table: Locator,
    expected: Partial<IHistoryRow>,
    message: string,
): Promise<void> {
    await expect
        .poll(async () => (await readHistoryTable(table))[0], {
            timeout: slowed(15000),
            message,
        })
        .toEqual(expect.objectContaining(expected));
}

/** Show the History tab of the selected book's preview, and return its table. */
export async function showSelectedBookHistory(page: Page): Promise<Locator> {
    const tab = page.getByRole("tab", { name: "History", exact: true });
    await realClick(tab);
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const table = page.getByRole("tabpanel").locator("table");
    await expect(table).toBeVisible();
    return table;
}

/** Show the Preview tab of the selected book's pane again, after its History tab. */
export async function showSelectedBookPreview(page: Page): Promise<void> {
    const tab = page.getByRole("tab", { name: "Preview", exact: true });
    await realClick(tab);
    await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Open the Team Collection dialog with the top bar's Team Collection button, and return it. */
export async function openTeamCollectionDialog(page: Page): Promise<Locator> {
    await realClick(teamCollectionButton(page));
    const dialog = teamCollectionDialog(page);
    await expect(dialog).toBeVisible();
    return dialog;
}

/** The Team Collection dialog, which the top bar's Team Collection button opens. */
export function teamCollectionDialog(page: Page): Locator {
    return page
        .getByRole("dialog")
        .filter({ has: page.getByRole("tab", { name: "History" }) })
        .filter({ hasText: "Team Collection" });
}

/** Show the Status or History tab of the open Team Collection dialog. */
export async function showTeamCollectionDialogTab(
    dialog: Locator,
    tab: "Status" | "History",
): Promise<void> {
    const tabLocator = dialog.getByRole("tab", { name: tab, exact: true });
    await realClick(tabLocator);
    await expect(tabLocator).toHaveAttribute("aria-selected", "true");
}

/** The text of the Status tab of the open Team Collection dialog. */
export async function statusTabText(dialog: Locator): Promise<string> {
    await showTeamCollectionDialogTab(dialog, "Status");
    return dialog.getByRole("tabpanel").innerText();
}

/** Close the Team Collection dialog with its Close button. */
export async function closeTeamCollectionDialog(
    dialog: Locator,
): Promise<void> {
    await realClick(dialog.getByRole("button", { name: "Close", exact: true }));
    await expect(dialog).toBeHidden();
}
