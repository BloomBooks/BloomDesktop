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

// The install is in beforeAll because the bloomApp fixture starts the installed Bloom before the
// test's body runs. So the check that the installer installed .NET is there too, where it says why
// Bloom could not start when it did not.
test.beforeAll(async () => {
    // Uninstalling .NET, then the installer's download and install of .NET as well as of Bloom.
    test.setTimeout(kInstallTimeoutMs + slowed(900000));
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    await uninstallBloomAlpha();
    removedRuntimes = await removeDotnet8Runtimes();
    console.log(
        `Took .NET 8 off the machine: uninstalled ${JSON.stringify(removedRuntimes.uninstalled)}, ` +
            `moved aside ${removedRuntimes.moves.length} version folders.`,
    );
    expect(
        installedDotnet8Runtimes(),
        "the machine should have no .NET 8 before Bloom's installer runs",
    ).toEqual([]);

    await installPublishedAlpha(0);

    const runtimes = installedDotnet8Runtimes();
    for (const framework of [
        "Microsoft.WindowsDesktop.App",
        "Microsoft.NETCore.App",
    ])
        expect(
            runtimes.some((runtime) => runtime.startsWith(`${framework} 8.`)),
            `Bloom's installer should have installed ${framework} 8 (installed now: ${JSON.stringify(runtimes)}). ` +
                "Its setup.log in the installed-bloom-logs artifact says what it ran.",
        ).toBe(true);
});

test.afterAll(() => restoreDotnetRuntimes(removedRuntimes));

test("the installer installs .NET on a Windows that lacks it, and Bloom runs [Test Case ID 28]", async ({
    bloomApp,
    step,
}) => {
    await step(
        "The installed Bloom starts and opens a collection",
        async () => {
            expect(await getBloomVersion(bloomApp.page)).toBe(
                await installedBloomVersion(),
            );
        },
    );
});
