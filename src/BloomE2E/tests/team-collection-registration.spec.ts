// Registering before creating or joining a Team Collection, from "Settings, creating and joining" of
// the manual test.
//
// A Team Collection needs every member's email. With nobody registered:
// - Create & Restart shows the Registration dialog. After ten seconds it offers "I'm stuck, I'll
//   finish this later", which closes it and creates nothing. Registering creates the Team
//   Collection.
// - Opening a Team Collection's join file shows the Registration dialog first. "I'm stuck" goes no
//   further: Bloom quits and nothing is joined.
//
// The test's Bloom keeps the registration in Registration.json in its own user-settings folder, so
// the test deletes that file to play User A, who has not registered, and the bloomTest fixture puts
// it back afterwards (fixtures/registrationFile.ts). User B's Bloom starts with a user-settings
// folder of its own that holds no registration.
//
// Automates part of the "Settings, creating and joining" steps (Dokimion TC97) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { noteTestChangesRegistration } from "../fixtures/registrationFile";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    clickAndFollowRestart,
    kEnterpriseSubscriptionCode,
} from "../helpers/collectionSettings";
import {
    deleteJoinedCollection,
    findPageShowing,
    isProcessRunning,
    joinedCollectionFolder,
    startJoiningBloom,
    type IJoiningBloom,
} from "../helpers/joinTeamCollection";
import { realClick } from "../helpers/realClick";
import { registrationFileOf } from "../helpers/registration";
import { clickBookTile, listEditableBooks } from "../helpers/collection";
import {
    bookTileAvatar,
    checkInSelectedBook,
    fillCreateTeamCollectionDialog,
    kTestUser,
    statusPanel,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// Joining makes the collection in Documents\Bloom under the Team Collection's name, so the name
// is one of this run's own.
const kCollectionName = `tc-registration-${process.pid}`;

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/** Press "I'm stuck" in the Registration dialog on `page` once it offers it, and wait for it to close. */
async function pressImStuck(page: Page): Promise<void> {
    const optOut = page.getByTestId("optOutButton");
    // The dialog offers it only after ten seconds.
    await expect(optOut).toBeVisible({ timeout: slowed(30000) });
    await realClick(optOut);
    // A joining Bloom quits, which closes the page.
    if (!page.isClosed())
        await expect(page.getByTestId("registerButton"))
            .toBeHidden()
            .catch((error) => {
                if (!page.isClosed()) throw error;
            });
}

test("Creating or joining a Team Collection asks someone who has not registered to register first [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(6 * 60 * 1000));
    const registrationFile = registrationFileOf(bloomApp.userSettingsDir);
    noteTestChangesRegistration(registrationFile);
    const joinedFolder = joinedCollectionFolder(kCollectionName);
    // The clean-up deletes this folder, so it must be one that this test would make.
    expect(
        fs.existsSync(joinedFolder),
        `Sanity check: ${joinedFolder} is not there yet`,
    ).toBe(false);
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-registration-"),
    );
    const sharedFolder = teamCollectionFolderIn(chosenFolder, kCollectionName);
    try {
        const createAndRestart = (await step(
            "With nobody registered, Create & Restart asks User A to register",
            async () => {
                await makeBookFromTemplate(bloomApp.page, "Basic Book");
                await switchTab(bloomApp.page, "collection");
                await bloomApp.restart(() =>
                    fs.rmSync(registrationFile, { force: true }),
                );
                const button = await fillCreateTeamCollectionDialog(
                    bloomApp.page,
                    chosenFolder,
                );
                await realClick(button);
                await expect(
                    bloomApp.page.getByTestId("registerButton"),
                ).toBeVisible();
                return button;
            },
        ))!;

        await step(
            '"I\'m stuck" closes the Registration dialog and creates nothing',
            async () => {
                await pressImStuck(bloomApp.page);
                expect(fs.readdirSync(chosenFolder)).toEqual([]);
                await expect(teamCollectionButton(bloomApp.page)).toHaveCount(
                    0,
                );
            },
        );

        await step(
            "Registering creates the Team Collection, with every book checked in",
            async () => {
                const page = bloomApp.page;
                await realClick(createAndRestart);
                for (const [field, value] of [
                    ["firstName", kTestUser.firstName],
                    ["surname", kTestUser.surname],
                    ["email", kTestUser.email],
                    ["organization", "SIL"],
                    ["usingFor", "Testing"],
                ])
                    await page
                        .getByTestId(field)
                        .locator("input, textarea")
                        .first()
                        .fill(value);
                const newPage = await clickAndFollowRestart(
                    bloomApp,
                    page.getByTestId("registerButton"),
                );
                await expect(teamCollectionButton(newPage)).toContainText(
                    "Team Collection",
                );
                const books = await listEditableBooks(newPage);
                expect(
                    fs.readdirSync(Path.join(sharedFolder, "Books")).sort(),
                ).toEqual(
                    books
                        .map(
                            (book) => `${Path.basename(book.folderPath)}.bloom`,
                        )
                        .sort(),
                );
                for (const book of books) {
                    await expect(bookTileAvatar(newPage, book.id)).toHaveCount(
                        0,
                    );
                    await clickBookTile(newPage, book.id);
                    await expect(statusPanel(newPage)).toContainText(
                        "This book is available for editing",
                    );
                }
            },
        );

        await step(
            "Checking in a new book shows that it is checking in, with its progress bar, until it is done",
            async () => {
                const page = bloomApp.page;
                const before = (await listEditableBooks(page)).map(
                    (book) => book.id,
                );
                await makeBookFromTemplate(page, "Basic Book");
                await switchTab(page, "collection");
                const added = (await listEditableBooks(page)).find(
                    (book) => !before.includes(book.id),
                )!;
                await clickBookTile(page, added.id);
                // The status panel says "Checking in..." in place of its title, above the progress
                // bar, for as long as Bloom reports progress. Note what it shows from the click
                // on, since a small book is checked in quickly.
                await page.evaluate(() => {
                    const shown: string[] = [];
                    (
                        window as unknown as { panelStates: string[] }
                    ).panelStates = shown;
                    new MutationObserver(() => {
                        const panel = document.querySelector(".status-panel");
                        const bar = panel?.querySelector(
                            '[data-testid="check-in-progress-bar"]',
                        );
                        const barShows =
                            !!bar && bar.getBoundingClientRect().width > 0;
                        const state = `${barShows ? "bar" : "no bar"}: ${panel?.textContent ?? ""}`;
                        if (shown[shown.length - 1] !== state)
                            shown.push(state);
                    }).observe(document.body, {
                        subtree: true,
                        childList: true,
                        characterData: true,
                        attributes: true,
                    });
                });
                await checkInSelectedBook(page);
                const shown = await page.evaluate(
                    () =>
                        (window as unknown as { panelStates: string[] })
                            .panelStates,
                );
                expect(
                    shown.some(
                        (state) =>
                            state.startsWith("bar:") &&
                            state.includes("Checking in..."),
                    ),
                    `The status panel should show "Checking in..." with its progress bar. It showed: ${JSON.stringify(shown)}`,
                ).toBe(true);
                await expect(statusPanel(page)).toContainText(
                    "This book is available for editing",
                );
                expect(
                    fs.existsSync(
                        Path.join(
                            sharedFolder,
                            "Books",
                            `${Path.basename(added.folderPath)}.bloom`,
                        ),
                    ),
                ).toBe(true);
            },
        );

        await step(
            'With nobody registered, opening the join file asks User B to register, and "I\'m stuck" goes no further',
            async () => {
                // User B's Bloom keeps its settings in a new folder of its own, so it starts with
                // no registration.
                let joining: IJoiningBloom | undefined;
                try {
                    joining = await startJoiningBloom(sharedFolder);
                    const page = await findPageShowing(
                        joining.browser,
                        '[data-testid="registerButton"]',
                    );
                    await pressImStuck(page);
                    const pid = joining.launched.bloomPid;
                    await expect
                        .poll(() => isProcessRunning(pid), {
                            message:
                                "Bloom should quit once the person is stuck",
                        })
                        .toBe(false);
                } finally {
                    await joining?.stop();
                }
                expect(fs.existsSync(joinedFolder)).toBe(false);
            },
        );
    } finally {
        deleteJoinedCollection(joinedFolder);
        fs.rmSync(chosenFolder, { recursive: true, force: true });
    }
});
