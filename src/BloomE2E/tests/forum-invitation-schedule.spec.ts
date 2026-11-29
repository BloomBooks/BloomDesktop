// Bloom invites a person to its community forum, but not at once: a newly installed Bloom (no
// "ForumInvitationLastShown" in its user settings) only notes the day, and from then on the
// Forum Invitation dialog comes up at startup once every two weeks, until the person clicks
// "How to Join" (WorkspaceView.ShowForumInvitationDialogIfNeeded, forumInvitationDialog.tsx).
//
// Automates the manual test "Forum Invitation Dialog Schedule" (Test Case ID 99). The launch
// fixture gives each Bloom an empty user-settings folder of its own, which is how a newly
// installed Bloom starts, so the case's uninstall and install steps are not needed. Editing
// ForumInvitationLastShown in user.config between launches is the case's own way of making two
// weeks pass.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import { realClick } from "../helpers/realClick";
import {
    readSavedUserSetting,
    writeSavedUserSetting,
} from "../helpers/userSettings";

test.use({
    collectionSpec: { name: "forum-invitation-schedule", languages: ["en"] },
});

/** Where "How to Join" sends the person. */
const FORUM_URL = "https://docs.bloomlibrary.org/forum";

/**
 * A DateTime as Bloom's settings write it to user.config (.NET's invariant culture,
 * "MM/dd/yyyy HH:mm:ss", local time), parsed into a Date; undefined for anything else.
 */
function parseSettingsDate(text: string | undefined): Date | undefined {
    const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(
        text ?? "",
    );
    if (!match) return undefined;
    const [, month, day, year, hour, minute, second] = match.map(Number);
    return new Date(year, month - 1, day, hour, minute, second);
}

/** A Date written as Bloom's settings write a DateTime to user.config. */
function formatSettingsDate(date: Date): string {
    const two = (n: number) => String(n).padStart(2, "0");
    return (
        `${two(date.getMonth() + 1)}/${two(date.getDate())}/${date.getFullYear()} ` +
        `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
    );
}

function isSameDay(a: Date, b: Date): boolean {
    return a.toDateString() === b.toDateString();
}

/** The Forum Invitation dialog, found by its localized `title`. */
function forumInvitationDialog(page: Page, title: string) {
    return page.getByRole("dialog").filter({ hasText: title });
}

test("the Forum Invitation dialog waits two weeks, then comes up until the person asks how to join [Test Case ID 99]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    const folder = bloomApp.userSettingsDir;
    // Looked up now, while no dialog is open: Bloom answers the request slowly, or not at all,
    // while the invitation is up. The UI language is a user setting, so these hold for every
    // launch below.
    const title = await getUiString(
        page,
        "ForumInvitationDialog.BloomCommunityForum",
        "Bloom Community Forum",
    );
    const howToJoin = await getUiString(
        page,
        "ForumInvitationDialog.HowToJoin",
        "How to Join",
    );

    const firstNoted = (await step(
        "A newly installed Bloom notes the day and does not show the invitation",
        async () => {
            // Bloom saves the day in the same check that decides against the dialog, and in that
            // case it never queues the dialog, so once the day is saved the answer for this
            // launch is final.
            await expect
                .poll(
                    async () =>
                        parseSettingsDate(
                            await readSavedUserSetting(
                                folder,
                                "ForumInvitationLastShown",
                            ),
                        ) !== undefined,
                    {
                        timeout: 30000,
                        message:
                            "A newly installed Bloom never saved ForumInvitationLastShown.",
                    },
                )
                .toBe(true);
            const noted = parseSettingsDate(
                await readSavedUserSetting(folder, "ForumInvitationLastShown"),
            )!;
            expect(
                isSameDay(noted, new Date()),
                `Bloom noted ${noted.toString()}, not today, as the day it was installed.`,
            ).toBe(true);
            await expect(forumInvitationDialog(page, title)).toHaveCount(0);
            expect(
                await readSavedUserSetting(
                    folder,
                    "ForumInvitationAcknowledged",
                ),
            ).not.toBe("True");
            return noted;
        },
    ))!;

    await step(
        "Start Bloom again the same day: still no invitation",
        async () => {
            // restart() returns once the collection is listed, after the milestone that the dialog's
            // startup action waits for, and a dialog that Bloom decided to show is up by then.
            // Bloom gives no sign of having decided against it, so this looks at that point rather
            // than watching for a while.
            const shell = await bloomApp.restart();
            await expect(
                forumInvitationDialog(shell, title),
                "Bloom showed the Forum Invitation dialog again on the day it first noted.",
            ).toHaveCount(0);
            // Bloom saves the time whenever it shows the dialog.
            expect(
                await readSavedUserSetting(folder, "ForumInvitationLastShown"),
            ).toBe(formatSettingsDate(firstNoted));
        },
    );

    const thirdPage = (await step(
        "Make ForumInvitationLastShown two weeks old and start Bloom again: the invitation comes up",
        async () => {
            const twoWeeksAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
            const shell = await bloomApp.restart(() =>
                writeSavedUserSetting(
                    folder,
                    "ForumInvitationLastShown",
                    formatSettingsDate(twoWeeksAgo),
                ),
            );
            await expect(
                forumInvitationDialog(shell, title),
                "Bloom did not show the Forum Invitation dialog though it was last shown over two weeks ago.",
            ).toBeVisible({ timeout: 60000 });
            return shell;
        },
    ))!;

    await step(
        "Click How to Join: Bloom opens the forum's page and stops inviting",
        async () => {
            // The link request is answered here and never reaches Bloom, so no browser opens on
            // the machine running the test.
            const linkRequest = /\/bloom\/api\/link$/;
            const openedLinks: string[] = [];
            await thirdPage.route(linkRequest, async (route) => {
                openedLinks.push(route.request().postData() ?? "");
                await route.fulfill({ status: 200, body: "" });
            });
            try {
                const dialog = forumInvitationDialog(thirdPage, title);
                await realClick(
                    dialog.getByRole("button", {
                        name: howToJoin,
                        exact: true,
                    }),
                );
                await expect
                    .poll(() => openedLinks, {
                        message: "How to Join never asked Bloom to open a link",
                    })
                    .toEqual([FORUM_URL]);
                await expect(dialog).toHaveCount(0);
            } finally {
                await thirdPage.unroute(linkRequest);
            }

            await expect
                .poll(
                    () =>
                        readSavedUserSetting(
                            folder,
                            "ForumInvitationAcknowledged",
                        ),
                    {
                        timeout: 15000,
                        message:
                            "Bloom never saved ForumInvitationAcknowledged as True after How to Join.",
                    },
                )
                .toBe("True");
            const lastShown = parseSettingsDate(
                await readSavedUserSetting(folder, "ForumInvitationLastShown"),
            );
            expect(
                lastShown && isSameDay(lastShown, new Date()),
                `ForumInvitationLastShown is ${String(lastShown)}, not today, after Bloom showed the invitation.`,
            ).toBe(true);
        },
    );
});
