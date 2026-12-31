// Every command of the top bar's Help menu does what it says. Automates the manual test "Help Menu
// Commands" (Test Case ID 657): "Check behavior of each command in Help menu."
//
// The menu (HelpMenu.tsx) has four kinds of command:
// - "Help..." opens Bloom's help file at the topic for the tab showing. The Windows HTML Help
//   viewer shows it, which helpers/helpWindow.ts reads.
// - "More Help (Web)", "Ask a Question", "Request a Feature", "Release Notes (Web)" and
//   "BloomLibrary.org" hand a web address to the system browser, which no test can read, so the
//   test reads the address that Bloom handed over from Bloom's log (helpers/externalLinks.ts).
//   Whether the website then shows the page is not checked.
// - "Training Videos" opens a WinForms window of Bloom's that lists the videos
//   (WorkspaceView.ShowTrainingVideos), read through Win32 (helpers/trainingVideosWindow.ts).
// - "Report a Problem...", "Check For New Version", "Registration..." and "About Bloom..." open a
//   dialog or a message of Bloom's own, which the test finds over CDP.
//
// Check For New Version asks the fake update server that BLOOM_E2E_FAKE_UPDATES chooses
// (FakeUpdateSource in src/BloomExe/UpdateSource.cs), as update-check-up-to-date.spec.ts does, so
// the test starts Bloom with it. Nothing here presses Submit in the Report a Problem dialog, which
// would send a report to Bloom's servers.
//
// The help window, the system browser and the Training Videos window take the foreground, so the
// test runs only where Bloom may take it: on CI, or with BLOOM_E2E_DONT_DISTURB=0.

import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import { getAddressesStartedOutsideBloom } from "../helpers/externalLinks";
import { openHelpAndReadTopic } from "../helpers/helpWindow";
import { withReportAProblemDialog } from "../helpers/problemReport";
import {
    getRegistration,
    type IRegistration,
    withRegistration,
} from "../helpers/registration";
import { openTrainingVideosAndReadPage } from "../helpers/trainingVideosWindow";
import {
    chooseCheckForNewVersionFromHelpMenu,
    chooseHelpFromHelpMenu,
    chooseRegistrationFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";
import type { Page } from "@playwright/test";

test.use({
    collectionSpec: { name: "help-menu-commands", languages: ["en"] },
});

// The update server that answers Check For New Version with "nothing newer", and the setting that
// lets a developer build check at all (update-check-up-to-date.spec.ts says more).
const kUpToDateUpdateServer = {
    BLOOM_E2E_UPDATES_AS_RELEASE: "1",
    BLOOM_E2E_FAKE_UPDATES: "upToDate",
};

// Made up for this test, so the Registration dialog showing it shows that it reads what Bloom holds.
const kRegistrant: IRegistration = {
    firstName: "Hilda",
    surname: "Helpmenu",
    email: "hilda.helpmenu@example.com",
    organization: "Bloom E2E Help Menu",
    usingFor: "Checking the Help menu's Registration command",
};

/** A Help menu command, by the localization id and English text of its label. */
interface IHelpMenuCommand {
    l10nKey: string;
    english: string;
}

/** A command that hands a web address to the system browser, and the address it must hand over. */
interface IWebCommand extends IHelpMenuCommand {
    address: RegExp;
}

// The web addresses come from HelpMenu.tsx, or, for a "urlType:" command, from UrlLookup, which
// asks Bloom's server and falls back on src/BloomExe/Resources/current-service-urls.json; the
// patterns allow a trailing slash that the server's list might add.
const kWebCommands: IWebCommand[] = [
    {
        l10nKey: "HelpMenu.OnlineHelpMenuItem",
        english: "More Help (Web)",
        address: /^https:\/\/docs\.bloomlibrary\.org\/?$/,
    },
    {
        l10nKey: "HelpMenu.AskAQuestionMenuItem",
        english: "Ask a Question",
        address: /^https:\/\/community\.software\.sil\.org\/c\/bloom\/?$/,
    },
    {
        l10nKey: "HelpMenu.MakeASuggestionMenuItem",
        english: "Request a Feature",
        address:
            /^https:\/\/community\.software\.sil\.org\/c\/bloom\/featurerequests\/?$/,
    },
    {
        l10nKey: "HelpMenu.ReleaseNotesWebMenuItem",
        english: "Release Notes (Web)",
        address: /^https:\/\/docs\.bloomlibrary\.org\/Release-Notes\/?$/,
    },
    {
        l10nKey: "HelpMenu.WebSiteMenuItem",
        english: "BloomLibrary.org",
        // Help > BloomLibrary.org always goes to the real site, never the sandbox.
        address: /^https:\/\/bloomlibrary\.org\/?$/,
    },
];

const kTrainingVideos: IHelpMenuCommand = {
    l10nKey: "HelpMenu.trainingVideos",
    english: "Training Videos",
};

const kAbout: IHelpMenuCommand = {
    l10nKey: "HelpMenu.CreditsMenuItem",
    english: "About Bloom...",
};

// Every command of the menu, in the order that it lists them. The test checks that the menu offers
// exactly these, so a command added later fails this test until the test checks it too.
const kAllCommands: IHelpMenuCommand[] = [
    { l10nKey: "HelpMenu.DocumentationMenuItem", english: "Help..." },
    kWebCommands[0],
    kTrainingVideos,
    kWebCommands[1],
    kWebCommands[2],
    {
        l10nKey: "HelpMenu.ReportAProblemToolStripMenuItem",
        english: "Report a Problem...",
    },
    kWebCommands[3],
    {
        l10nKey: "HelpMenu.CheckForNewVersionMenuItem",
        english: "Check For New Version",
    },
    { l10nKey: "HelpMenu.RegistrationMenuItem", english: "Registration..." },
    kWebCommands[4],
    kAbout,
];

/** The label of `command` in Bloom's UI language. */
function labelOf(page: Page, command: IHelpMenuCommand): Promise<string> {
    return getUiString(page, command.l10nKey, command.english);
}

/** Open the Help menu and choose `command`; returns once the menu has closed. */
async function chooseFromHelpMenu(
    page: Page,
    command: IHelpMenuCommand,
): Promise<void> {
    const label = await labelOf(page, command);
    await page.locator("#helpMenuButton").click();
    const entry = page.getByRole("menuitem", { name: label, exact: true });
    await entry.click();
    await expect(
        entry,
        `the Help menu stayed open after ${command.english}`,
    ).toBeHidden();
}

test("Each command of the Help menu does what it says [Test Case ID 657]", async ({
    bloomApp,
    problemDialogWatcher,
    step,
}) => {
    test.skip(
        launchWithDontDisturb(),
        "Bloom's help window, the system browser and the Training Videos window take the " +
            "foreground, so this runs only where Bloom may take it: on CI, or with " +
            "BLOOM_E2E_DONT_DISTURB=0.",
    );
    test.setTimeout(slowed(240000));

    const page = (await step(
        "Start Bloom with an update server that has nothing newer",
        () =>
            bloomApp.restart(undefined, {
                environment: kUpToDateUpdateServer,
            }),
    ))!;
    const pid = bloomApp.bloomPid;

    await step(
        "The menu offers every command that this test checks",
        async () => {
            const expected: string[] = [];
            for (const command of kAllCommands)
                expected.push(await labelOf(page, command));
            await page.locator("#helpMenuButton").click();
            const entries = page.getByRole("menuitem");
            await expect(
                entries,
                "the Help menu should list exactly the commands that this test checks, in order",
            ).toHaveText(expected);
            await page.keyboard.press("Escape");
            await expect(
                entries,
                "Escape should close the Help menu",
            ).toHaveCount(0);
        },
    );

    await step(
        "Help... opens the help file at the Collections tab's topic",
        async () => {
            const shown = await openHelpAndReadTopic(
                pid,
                () => chooseHelpFromHelpMenu(page),
                "Help > Help... on the Collections tab",
            );
            expect(shown.helpFile, "the help file that Help... opened").toBe(
                "Bloom.chm",
            );
            expect(
                shown.title,
                `the title of the topic that Help... opened (${shown.topic})`,
            ).toMatch(/Collections tab/i);
        },
    );

    for (const command of kWebCommands) {
        await step(`${command.english} opens its website`, async () => {
            const startedBefore =
                getAddressesStartedOutsideBloom(bloomApp).length;
            await chooseFromHelpMenu(page, command);
            await expect
                .poll(
                    () =>
                        getAddressesStartedOutsideBloom(bloomApp).slice(
                            startedBefore,
                        ),
                    {
                        timeout: slowed(30000),
                        message: `Help > ${command.english} did not have Bloom open ${command.address} in the system browser`,
                    },
                )
                .toEqual([expect.stringMatching(command.address)]);
        });
    }

    await step(
        "Training Videos shows the list of training videos",
        async () => {
            const shown = await openTrainingVideosAndReadPage(
                pid,
                await labelOf(page, kTrainingVideos),
                () => chooseFromHelpMenu(page, kTrainingVideos),
            );
            expect(
                shown.videoLinks,
                "the Training Videos window should list videos to watch",
            ).toBeGreaterThan(0);
        },
    );

    await step(
        "Report a Problem... opens the Report a Problem dialog",
        async () => {
            await withReportAProblemDialog(
                page,
                problemDialogWatcher,
                async (dialog) => {
                    await expect(
                        dialog.locator(".problem-dialog"),
                        "the Report a Problem dialog should show",
                    ).toBeVisible();
                },
            );
        },
    );

    await step(
        "Check For New Version says that Bloom is up to date",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                page.getByText(
                    await getUiString(
                        page,
                        "CollectionTab.UpToDate",
                        "Your Bloom is up to date.",
                    ),
                    { exact: true },
                ),
                "Bloom should say that it is up to date",
            ).toBeVisible({ timeout: slowed(30000) });
        },
    );

    await step(
        "Registration... shows the registration that Bloom holds",
        async () => {
            await withRegistration(page, kRegistrant, async () => {
                await chooseRegistrationFromHelpMenu(page);
                // By role, because a multiline field also holds a hidden textarea that MUI sizes
                // the visible one with.
                for (const [field, value] of Object.entries(kRegistrant))
                    await expect(
                        page.getByTestId(field).getByRole("textbox"),
                        `the Registration dialog's ${field} should show what Bloom holds`,
                    ).toHaveValue(value);
                // The dialog closes only through Register, which saves the same registration.
                await page.getByTestId("registerButton").click();
                await expect(
                    page.getByTestId("registerButton"),
                    "Register should close the Registration dialog",
                ).toBeHidden();
                expect(
                    await getRegistration(page),
                    "Register should keep the registration that the dialog showed",
                ).toEqual(kRegistrant);
            });
        },
    );

    await step("About Bloom... shows which Bloom this is", async () => {
        const version = await getBloomVersion(page);
        await chooseFromHelpMenu(page, kAbout);
        const title = (
            await getUiString(page, "AboutDialog.AboutBloom", "About {0}")
        ).replace("{0}", "Bloom");
        const dialog = page.getByRole("dialog");
        await expect(
            dialog.getByText(title, { exact: true }),
            "About Bloom... should open the About dialog",
        ).toBeVisible();
        await expect(
            dialog.getByText(version, { exact: true }),
            "the About dialog should show the version of the Bloom running",
        ).toBeVisible();
        await dialog
            .getByRole("button", {
                name: await getUiString(page, "Common.Close", "Close"),
                exact: true,
            })
            .click();
        await expect(
            dialog,
            "Close should close the About dialog",
        ).toBeHidden();
    });
});
