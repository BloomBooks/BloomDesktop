// Journey test for a collection whose settings file Windows won't let Bloom change (BL-15282,
// BL-17274): a person changes Written Language 1 and clicks Restart while the .bloomCollection is
// read-only. The Collection Settings dialog stays open and says why the settings could not be
// saved, with a link to the help page on Windows file permissions, and nothing is saved or
// restarted. Once the file can be changed again, Restart saves the change and reopens the
// collection.

import * as fs from "node:fs";
import * as path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { findCollectionFile } from "../helpers/collection";
import {
    chooseCollectionSettingsLanguage,
    getCollectionSettingsDialog,
    getCollectionSettingsOkLabel,
    openCollectionSettings,
    readSavedLanguageSetting,
    restartFromCollectionSettings,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import { type IChooserLanguage } from "../helpers/languageChooser";
import { realClick } from "../helpers/realClick";

test.use({
    collectionSpec: { name: "read-only-settings", languages: ["en"] },
});

const kLanguage1 = "Written Language 1";
const kSpanish: IChooserLanguage = { search: "Spanish", code: "es" };
const kPermissionsHelpUrl =
    "https://docs.bloomlibrary.org/windows-file-permissions";

test("Restart with a read-only .bloomCollection keeps the dialog open with a link to help on file permissions [Test Case ID 715]", async ({
    page,
    bloomApp,
}) => {
    const settingsFile = findCollectionFile(bloomApp.collectionDir);
    const savedBefore = fs.readFileSync(settingsFile, "utf8");

    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Languages");
    await chooseCollectionSettingsLanguage(page, kLanguage1, kSpanish);
    await expect
        .poll(() => getCollectionSettingsOkLabel(page), {
            message: "a new first language needs a restart",
        })
        .toBe("Restart");

    // Answer the link's request here, so no browser opens on the machine running the test.
    const linkRequest = /\/bloom\/api\/link$/;
    const linksOpened: string[] = [];
    await page.route(linkRequest, async (route) => {
        linksOpened.push(route.request().postData() ?? "");
        await route.fulfill({ status: 200, body: "" });
    });

    fs.chmodSync(settingsFile, 0o444);
    try {
        const dialog = getCollectionSettingsDialog(page);
        await realClick(dialog.getByRole("button", { name: /^Restart$/i }));

        const message = page.getByTestId("collection-settings-save-failed");
        await expect(
            message,
            "the dialog did not say why it could not save",
        ).toBeVisible();
        // Windows's own message names the file that it would not let Bloom change.
        await expect(message).toContainText(path.basename(settingsFile));
        const link = message.getByRole("link", { name: kPermissionsHelpUrl });
        await expect(link).toBeVisible();
        await realClick(link);
        await expect
            .poll(() => linksOpened, {
                message: "clicking the link did not ask Bloom to open it",
            })
            .toEqual([kPermissionsHelpUrl]);

        // The dialog stays open with the change, so the person can Cancel or try again, and
        // nothing was saved.
        await expect(dialog).toBeVisible();
        await expect(
            dialog.getByRole("button", { name: /^Restart$/i }),
        ).toBeEnabled();
        expect(fs.readFileSync(settingsFile, "utf8")).toBe(savedBefore);
    } finally {
        fs.chmodSync(settingsFile, 0o666);
        await page.unroute(linkRequest);
    }

    // With the file writable again, Restart saves the change and reopens the collection.
    await restartFromCollectionSettings(bloomApp);
    expect(
        readSavedLanguageSetting(
            bloomApp.collectionDir,
            1,
            "LanguageIso639Code",
        ),
    ).toBe("es");
});
