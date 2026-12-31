// Manual Test Case 712, "BL-15283 - Localized Velopack dialogs": the dialogs of Bloom's installer
// appear in the user's language. BL-15283 had Bloom's fork of Velopack translate them, from the
// velopack.xlf files in DistFiles/localization; Spanish, Portuguese and French are translated.
//
// This is the real thing: the published alphas' installers, run on the Windows runner of
// .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"). An installer run
// over an installed Bloom shows its "already installed" dialog before it changes anything, as
// BL-15283's testing did ("just run the installer twice"): Repair over the same version, Update over
// an older one, Downgrade over a newer one. For each, with Windows' culture set to Spanish, French,
// Portuguese and English in turn, the test reads the dialog over UI Automation, checks every line
// of it against that language's velopack.xlf, and closes it as Cancel does.
//
// The installer takes its language from Windows' culture (the regional format), not from Bloom's
// UI language as the case's step says: Velopack runs before Bloom and cannot read Bloom's settings.
// So the test sets the culture.
//
// Not checked, and so still for a person: whether the translations read well; the uninstall
// dialog, which Windows' Apps list starts and which shows only when the uninstall has errors; and
// the "Installing update" window that Bloom's own update shows, whose text Velopack does not
// translate (apply_windows_impl.rs in the fork).

import { expect, test } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import {
    downloadPublishedAlphaInstaller,
    installAlphaSilently,
    installedBloomVersion,
    kInstallTimeoutMs,
    publishedAlphaVersions,
    setWindowsCulture,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    dialogShows,
    ISetupDialog,
    readAndCancelSetupDialog,
    velopackStrings,
} from "../helpers/velopackDialogs";

/** Each culture that the test runs the installer in, and the folder of its velopack.xlf. */
const kCultures = [
    { culture: "es-ES", language: "es" },
    { culture: "fr-FR", language: "fr" },
    // Velopack falls back from pt-BR to the pt translation, as a Brazilian user's Windows would.
    { culture: "pt-BR", language: "pt" },
    // English, so that a dialog that showed English whatever the culture fails the other three.
    { culture: "en-US", language: "en" },
];

/** How long an installer may take to show its dialog: it first reads its 110 MB bundle. */
const kDialogTimeoutMs = slowed(120000);

test.describe.configure({ mode: "serial" });

let originalCulture: string;
let newest: string;
let older: string;
const installers: Record<string, string> = {};

test.beforeAll(async () => {
    // Two downloads of about 110 MB.
    test.setTimeout(slowed(1200000));
    // installed-bloom.yml sets es-MX for the other test files; afterAll puts it back.
    originalCulture = await windowsCulture();
    [newest, older] = await publishedAlphaVersions();
    for (const version of [newest, older])
        installers[version] = await downloadPublishedAlphaInstaller(version);
});

test.afterAll(async () => {
    if (originalCulture) await setWindowsCulture(originalCulture);
});

/**
 * With Windows' culture set to `culture`, run the installer of `version` over the installed Bloom,
 * read its dialog, close it, and check every line of it against `language`'s velopack.xlf:
 * `expected` gives each string's id and the values of its placeholders.
 */
async function expectDialogInLanguage(
    version: string,
    culture: string,
    language: string,
    variant: string,
    installedVersion: string,
    expected: Record<string, Record<string, string>>,
) {
    await setWindowsCulture(culture);
    const logName = `setup-dialog-${variant}-${culture}.log`;
    const dialog = await readAndCancelSetupDialog(
        installers[version],
        logName,
        kDialogTimeoutMs,
    );
    expect(
        dialog,
        `the installer of ${version} showed no dialog within ${kDialogTimeoutMs} ms; ` +
            `see ${logName} in the installed-bloom-logs artifact`,
    ).toBeDefined();
    test.info().attach(`${variant} dialog in ${culture}`, {
        body: JSON.stringify(dialog, null, 2),
        contentType: "application/json",
    });
    const strings = velopackStrings(language);
    const english = velopackStrings("en");
    const shown = dialogText(dialog!);
    for (const [id, values] of Object.entries(expected)) {
        expect(
            strings[id],
            `${language}/velopack.xlf should have ${id}`,
        ).toBeDefined();
        expect(
            dialogShows(dialog!, strings[id], values),
            `in ${culture}, the ${variant} dialog should show ${id} from ${language}/velopack.xlf, ` +
                `"${strings[id]}" (English "${english[id]}"), but it shows:\n${shown}`,
        ).toBe(true);
    }
    // Closing the dialog is its Cancel, which leaves the installed Bloom as it was. Velopack takes a
    // dialog that fails to show as Repair, so this also catches an install that nobody asked for.
    expect(
        await installedBloomVersion(),
        `closing the ${variant} dialog in ${culture} should have left Bloom as it was`,
    ).toBe(installedVersion);
}

function dialogText(dialog: ISetupDialog): string {
    return [`title: ${dialog.title}`, ...dialog.texts].join("\n");
}

test("the installer's Update dialog is in Windows' language [Test Case ID 712]", async () => {
    // The install, then four dialogs.
    test.setTimeout(
        kInstallTimeoutMs + 4 * (kDialogTimeoutMs + slowed(120000)),
    );
    await test.step(`Bloom ${older} is installed`, async () => {
        await installAlphaSilently(installers[older], older, "setup-older.log");
    });
    for (const { culture, language } of kCultures) {
        await test.step(`The installer of ${newest}, in ${culture}, offers to update in ${language}`, async () => {
            await expectDialogInLanguage(
                newest,
                culture,
                language,
                "update",
                older,
                {
                    "templates.setup_title": { app_version: newest },
                    "dialogs.overwrite_repair.update_instruction": {},
                    "dialogs.overwrite_repair.update_content": {
                        old_version: older,
                        new_version: newest,
                    },
                    "buttons.update": { target_version: newest },
                    "buttons.cancel_backup_first": {},
                    "templates.install_directory_default": {},
                },
            );
        });
    }
});

test("the installer's Repair and Downgrade dialogs are in Windows' language [Test Case ID 712]", async () => {
    // The install, then eight dialogs.
    test.setTimeout(
        kInstallTimeoutMs + 8 * (kDialogTimeoutMs + slowed(120000)),
    );
    await test.step(`Bloom ${newest} is installed`, async () => {
        await installAlphaSilently(
            installers[newest],
            newest,
            "setup-newest.log",
        );
    });
    for (const { culture, language } of kCultures) {
        await test.step(`The installer of ${newest}, in ${culture}, offers to repair in ${language}`, async () => {
            await expectDialogInLanguage(
                newest,
                culture,
                language,
                "repair",
                newest,
                {
                    "templates.setup_title": { app_version: newest },
                    "dialogs.overwrite_repair.default_instruction": {},
                    "dialogs.overwrite_repair.default_content": {},
                    "buttons.repair": { app_version: newest },
                    "buttons.cancel_backup_first": {},
                    "templates.install_directory_default": {},
                },
            );
        });
        await test.step(`The installer of ${older}, in ${culture}, offers to downgrade in ${language}`, async () => {
            await expectDialogInLanguage(
                older,
                culture,
                language,
                "downgrade",
                newest,
                {
                    "templates.setup_title": { app_version: older },
                    "dialogs.overwrite_repair.downgrade_instruction": {},
                    "dialogs.overwrite_repair.downgrade_content": {
                        old_version: newest,
                    },
                    "buttons.downgrade": { target_version: older },
                    "buttons.cancel_backup_first": {},
                    "templates.install_directory_default": {},
                },
            );
        });
    }
});
