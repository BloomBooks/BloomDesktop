// Manual Test Case 22, "Automatic Update Shortcut Default": with the culture set to es-MX, a person
// installs Bloom, checks the shortcut icons that the install made, and on Bloom's first start
// reviews the Automatic Updates suggestion, which should default to automatic download.
//
// This file checks the shortcuts, for real: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml, which sets the culture to es-MX (README.md, "Testing an
// installed Bloom"). It first uninstalls whatever alpha an earlier file left, so the shortcuts that
// it reads are the ones that this install made.
//
// The Automatic Updates suggestion on a first start is not checked here: Bloom does not show it
// under --e2e (AUTOMATION-DEBT.md, "A first-install start cannot be tested"). That the dialog
// defaults to automatic download and saves the choice is checked by AutoUpdateSoftwareDialog.spec.tsx,
// and that a Bloom with no saved choice downloads an update without asking by
// update-default-is-automatic.spec.ts.

import { expect, test } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { getInstalledBloomExe } from "../fixtures/installedExe";
import {
    installedBloomVersion,
    installPublishedAlpha,
    kInstallTimeoutMs,
    readBloomShortcuts,
    uninstallBloomAlpha,
    windowsCulture,
} from "../helpers/installedBloom";
import * as Path from "node:path";

test.beforeAll(async () => {
    // The uninstall, then the download and the install.
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    await uninstallBloomAlpha();
    expect(
        await readBloomShortcuts(),
        "Velopack's uninstaller should have removed the shortcuts of the alpha that it uninstalled",
    ).toEqual([]);
    await installPublishedAlpha(0);
});

test("the install makes desktop and Start menu shortcuts that start Bloom and show its icon [Test Case ID 22]", async () => {
    const exe = getInstalledBloomExe()!;

    await test.step("Windows' culture is es-MX, as the case asks", async () => {
        expect(
            await windowsCulture(),
            "installed-bloom.yml should have set Windows' culture to es-MX",
        ).toBe("es-MX");
    });

    const shortcuts = await readBloomShortcuts();
    console.log(
        `Bloom's shortcuts after installing ${await installedBloomVersion()}:\n${JSON.stringify(shortcuts, null, 2)}`,
    );

    await test.step("There is a Bloom shortcut on the desktop and one in the Start menu", async () => {
        const inFolder = (folder: string) =>
            shortcuts.filter((shortcut) =>
                shortcut.path
                    .toLowerCase()
                    .includes(`\\${folder.toLowerCase()}\\`),
            );
        expect(
            inFolder("Desktop"),
            "the install should have put a Bloom shortcut on the desktop",
        ).toHaveLength(1);
        expect(
            inFolder("Start Menu"),
            "the install should have put a Bloom shortcut in the Start menu",
        ).toHaveLength(1);
        expect(shortcuts).toHaveLength(2);
    });

    for (const shortcut of shortcuts) {
        await test.step(`${Path.basename(shortcut.path)} in ${Path.basename(Path.dirname(shortcut.path))} starts the installed Bloom and shows Bloom's icon`, async () => {
            // A shortcut once pointed to ffmpeg.exe after an update (BL-15577).
            expect(shortcut.target.toLowerCase()).toBe(exe.toLowerCase());
            expect(shortcut.targetExists).toBe(true);
            expect(shortcut.workingDirectory.toLowerCase()).toBe(
                Path.dirname(exe).toLowerCase(),
            );
            expect(
                shortcut.showsBloomIcon,
                `the icon at "${shortcut.iconLocation}" (${shortcut.iconFile}) should be Bloom's own, src/BloomExe/bloom.ico`,
            ).toBe(true);
        });
    }
});
