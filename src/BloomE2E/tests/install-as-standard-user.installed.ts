// Manual Test Case 7, "Install as Standard User": signed in as a standard user, with the culture set
// to es-MX, a person installs the newest Bloom, and it installs without an administrator's rights.
//
// This is the real thing: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"). The runner's own
// user is an administrator, so the test makes a local account that is only a member of Users and
// runs the install signed in as that account. It does not start Bloom: the bloomApp fixture would
// start the runner's user's Bloom, not that account's, so this file uses Playwright's own test.
//
// The runner already has .NET 8, as most computers that Bloom is installed on do. Without it,
// Microsoft's runtime installer would ask for an administrator's rights; Test Case 28
// (install-on-clean-windows.installed.ts) covers the install that has to install .NET.

import { expect, test } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    ILocalUserInstall,
    installPublishedAlphaAsLocalUser,
    kInstallTimeoutMs,
    kLocalUsers,
    removeLocalUser,
} from "../helpers/installedBloom";

let install: ILocalUserInstall;

test.beforeAll(async () => {
    // Making the account and its profile, then the download and the install.
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    install = await installPublishedAlphaAsLocalUser("standard", "es-MX");
    console.log(
        `As ${install.user}: exit code ${install.exitCode}, ${install.exe} version ${install.version}.\n${install.output.trim()}`,
    );
});

test.afterAll(() => removeLocalUser("standard"));

test("a standard user installs the newest Bloom without an administrator's rights [Test Case ID 7]", async () => {
    await test.step("The install ran as a standard user, with the culture es-MX", async () => {
        expect(
            install.user.endsWith(`\\${kLocalUsers.standard}`),
            install.user,
        ).toBe(true);
        expect(
            install.isAdministrator,
            "the account that installed Bloom should not be an administrator",
        ).toBe(false);
        expect(install.culture).toBe("es-MX");
    });

    await test.step("The newest version installed for that user", async () => {
        // The script fails when the installer fails, or installs a version other than the newest.
        expect(
            install.exitCode,
            `install-published-alpha.ps1 failed as ${install.user}:\n${install.output}\n` +
                "setup-standard-user-es-MX.log in the installed-bloom-logs artifact is the installer's log.",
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
            "the install should have added Bloom to that user's own Apps list (HKCU)",
        ).toMatch(/^Bloom/);
    });
});
