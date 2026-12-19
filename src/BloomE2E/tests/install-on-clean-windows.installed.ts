// Manual Test Case 28, "Install on Windows VM": on a Windows that has no Bloom and no .NET, with its
// culture set to es-MX, Bloom's installer installs .NET by itself, and Bloom then runs.
//
// This is the real thing: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml, which sets the culture to es-MX (README.md, "Testing an
// installed Bloom"). The runner comes with .NET 8, so the test takes it off first and puts it back
// at the end.
//
// The case's warning about Smart App Control is not checked: Windows Server has no Smart App
// Control, so that needs a real Windows 11 PC. Its usual cause, files that are not signed, is
// checked when TeamCity builds the installer (build/check-signatures.ps1).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedBloomVersion,
    installedDotnet8Runtimes,
    installPublishedAlpha,
    IRemovedRuntimes,
    kInstallTimeoutMs,
    removeDotnet8Runtimes,
    restoreDotnetRuntimes,
    uninstallBloomAlpha,
    windowsCulture,
} from "../helpers/installedBloom";
import { getBloomVersion } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "clean-install", languages: ["en"] },
});

let removedRuntimes: IRemovedRuntimes | undefined;

test.beforeAll(async () => {
    // The uninstall, then the installer's download and install of .NET as well as of Bloom.
    test.setTimeout(kInstallTimeoutMs + slowed(360000));
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    await uninstallBloomAlpha();
    removedRuntimes = removeDotnet8Runtimes();
    expect(
        installedDotnet8Runtimes(),
        "the machine should have no .NET 8 before Bloom's installer runs",
    ).toEqual([]);
    await installPublishedAlpha(0);
});

test.afterAll(() => restoreDotnetRuntimes(removedRuntimes));

test("the installer installs .NET on a Windows that lacks it, and Bloom runs [Test Case ID 28]", async ({
    bloomApp,
    step,
}) => {
    await step("Bloom's installer installed .NET 8", () => {
        const runtimes = installedDotnet8Runtimes();
        expect(runtimes).toContainEqual(
            expect.stringMatching(/^Microsoft\.WindowsDesktop\.App 8\./),
        );
        expect(runtimes).toContainEqual(
            expect.stringMatching(/^Microsoft\.NETCore\.App 8\./),
        );
    });

    await step(
        "The installed Bloom starts and opens a collection",
        async () => {
            expect(await getBloomVersion(bloomApp.page)).toBe(
                await installedBloomVersion(),
            );
        },
    );
});
