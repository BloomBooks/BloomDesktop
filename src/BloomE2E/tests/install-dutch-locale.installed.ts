// Manual Test Case 689, "Dutch Locale Install Error": Bloom's installer once failed on a computer
// set to Dutch. With the culture set to nl-NL, the newest Bloom installs without an error.
//
// This is the real thing: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"). Set-Culture
// changes one account's culture, so the test makes a local account, sets that account's culture to
// nl-NL and installs signed in as it, as install-as-standard-user.installed.ts does with es-MX.
// The installer has no Dutch translation, so what it shows is in English; the test checks that it
// installs and logs no error, not its words.
//
// Windows' own display language in Dutch needs a language pack and a new sign-in, which this test
// does not do: that part of the case stays manual. Test Case 689's other part, Bloom asking which
// language to use when it has no translation for the one wanted, is
// ui-language-without-translation.spec.ts.

import { expect, test } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    ILocalUserInstall,
    installPublishedAlphaAsLocalUser,
    kInstallTimeoutMs,
    removeLocalUser,
} from "../helpers/installedBloom";

let install: ILocalUserInstall;

test.beforeAll(async () => {
    // Making the account and its profile, then the download and the install.
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    install = await installPublishedAlphaAsLocalUser("standard", "nl-NL");
    console.log(
        `As ${install.user}: exit code ${install.exitCode}, ${install.exe} version ${install.version}.\n${install.output.trim()}`,
    );
});

test.afterAll(() => removeLocalUser("standard"));

test("the newest Bloom installs without an error on a computer set to Dutch [Test Case ID 689]", async () => {
    await test.step("The install ran with the culture nl-NL", async () => {
        expect(install.culture).toBe("nl-NL");
    });

    await test.step("The newest version installed", async () => {
        // The script fails when the installer fails, or installs a version other than the newest.
        expect(
            install.exitCode,
            `install-published-alpha.ps1 failed as ${install.user}:\n${install.output}\n` +
                "setup-standard-user-nl-NL.log in the installed-bloom-logs artifact is the installer's log.",
        ).toBe(0);
        expect(
            install.exe,
            `Bloom should be installed in ${install.localAppData}`,
        ).not.toBeNull();
        expect(install.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(
            install.uninstallEntry,
            "the install should have added Bloom to the Apps list",
        ).toMatch(/^Bloom/);
    });

    await test.step("The installer logged no error", async () => {
        expect(
            install.setupLog,
            "the installer wrote no setup.log",
        ).not.toBeNull();
        test.info().attach("setup.log", {
            body: install.setupLog!,
            contentType: "text/plain",
        });
        // Velopack marks an error in its log with "[ERROR]".
        const errors = install
            .setupLog!.split(/\r?\n/)
            .filter((line) => line.includes("[ERROR]"));
        expect(errors, "the installer's log should hold no error").toEqual([]);
    });
});
