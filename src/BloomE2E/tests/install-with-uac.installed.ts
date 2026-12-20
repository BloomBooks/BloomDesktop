// Manual Test Case 11, "Install with UAC": signed in as an administrator, with the culture set to
// es-MX and User Account Control on, a person installs the newest Bloom, and the install completes.
//
// This is the real thing: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"). UAC is on there,
// but the runner's image lets administrators elevate without being asked, so the test first sets
// UAC to ask for consent on the secure desktop, as Windows does by default. The runner's own user
// runs elevated, so the test makes a local account in Administrators and runs the install signed
// in as that account, whose processes UAC does not elevate, as after a person signs in to Windows.
// It does not start Bloom: the bloomApp fixture would start the runner's user's Bloom, not that
// account's, so this file uses Playwright's own test.
//
// Not checked: a UAC prompt itself. The runner already has .NET 8, as most computers that Bloom is
// installed on do, so Bloom's installer asks for no elevation and UAC shows nothing. Without .NET 8,
// Microsoft's runtime installer would ask for elevation, and UAC would show its prompt on the secure
// desktop, which no script can answer.

import { expect, test } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    ILocalUserInstall,
    installPublishedAlphaAsLocalUser,
    IUacSettings,
    kInstallTimeoutMs,
    kLocalUsers,
    readUacSettings,
    removeLocalUser,
    restoreUacSettings,
    setDefaultUacPrompts,
} from "../helpers/installedBloom";

/** The integrity level of a process that UAC has not elevated (Medium). */
const kMediumIntegrity = "S-1-16-8192";

let uacBefore: IUacSettings | undefined;
let uacDuringInstall: IUacSettings;
let install: ILocalUserInstall;

test.beforeAll(async () => {
    // Making the account and its profile, then the download and the install.
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    uacBefore = await setDefaultUacPrompts();
    uacDuringInstall = await readUacSettings();
    console.log(
        `UAC before: ${JSON.stringify(uacBefore)}; during the install: ${JSON.stringify(uacDuringInstall)}.`,
    );
    install = await installPublishedAlphaAsLocalUser("administrator", "es-MX");
    console.log(
        `As ${install.user} (integrity ${install.integrityLevel}): exit code ${install.exitCode}, ${install.exe} version ${install.version}.\n${install.output.trim()}`,
    );
});

test.afterAll(async () => {
    // The UAC settings are the whole machine's, so they go back even when removing the account fails.
    try {
        await removeLocalUser("administrator");
    } finally {
        await restoreUacSettings(uacBefore);
    }
});

test("an administrator installs the newest Bloom with User Account Control on [Test Case ID 11]", async () => {
    await test.step("UAC was on, and set to ask an administrator for consent", async () => {
        expect(
            uacDuringInstall.EnableLUA,
            "UAC should be on (EnableLUA 1); turning it on takes a restart, which a runner cannot have",
        ).toBe(1);
        expect(uacDuringInstall.ConsentPromptBehaviorAdmin).toBe(5);
        expect(uacDuringInstall.PromptOnSecureDesktop).toBe(1);
    });

    await test.step("The install ran as an administrator that UAC had not elevated, with the culture es-MX", async () => {
        expect(
            install.user.endsWith(`\\${kLocalUsers.administrator}`),
            install.user,
        ).toBe(true);
        expect(
            install.hasAdministratorsGroup,
            "the account that installed Bloom should be an administrator",
        ).toBe(true);
        expect(
            install.isAdministrator,
            "UAC should have kept the administrator's rights out of the install's process",
        ).toBe(false);
        expect(install.integrityLevel).toBe(kMediumIntegrity);
        expect(install.culture).toBe("es-MX");
    });

    await test.step("The install completed: the newest version is installed for that account", async () => {
        // The script fails when the installer fails, or installs a version other than the newest.
        expect(
            install.exitCode,
            `install-published-alpha.ps1 failed as ${install.user}:\n${install.output}\n` +
                "setup-administrator-user-es-MX.log in the installed-bloom-logs artifact is the installer's log.",
        ).toBe(0);
        expect(
            install.exe,
            `Bloom should be installed in ${install.localAppData}`,
        ).not.toBeNull();
        expect(
            install
                .exe!.toLowerCase()
                .startsWith(install.localAppData.toLowerCase()),
            `${install.exe} should be in ${install.localAppData}`,
        ).toBe(true);
        expect(install.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(
            install.uninstallEntry,
            "the install should have added Bloom to that account's own Apps list (HKCU)",
        ).toMatch(/^Bloom/);
    });
});
