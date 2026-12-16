// A user who already has a collection open can make a new one: Other Collection, then Create New
// Collection, then the New Collection wizard, and Bloom opens the collection it made
// (WorkspaceView.CreateNewCollection). Since Bloom has opened a collection before, the wizard
// skips its welcome page and starts on the language page (NewCollectionWizard.CreateNewCollection).
//
// Automates the manual test "Create Collection After Setup" (Test Case ID 648, whose steps are
// Dokimion's TC57). As that case does, the test first changes Bloom's UI language to Tamil, so that
// the collection chooser, the wizard and the collection it opens are all in Tamil.
//
// The wizard is a WinForms dialog, which the test drives through UI Automation
// (helpers/newCollectionWizard.ts). Its language page is out of reach, so the collection's
// language is given through the call that the page's language chooser makes (AUTOMATION-DEBT.md,
// "The New Collection wizard's language page is out of CDP's reach").
//
// The wizard makes its collections in the Bloom folder under the real Documents folder of whoever
// runs the test (AUTOMATION-DEBT.md, "The New Collection wizard has no folder of its own under
// `--e2e`"), so the test names its collection uniquely and deletes it at the end, after taking
// Bloom back to the collection it started in.

import * as fs from "node:fs";
import * as Path from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    followToOtherCollection,
    openCollectionChooser,
    openOtherCollection,
} from "../helpers/collection";
import {
    getNameCheckLine,
    goToNewCollectionFinishPage,
    goToNewCollectionNamePage,
    newCollectionParentFolder,
    pressNewCollectionFinish,
    readNewCollectionWizard,
    startNewCollectionFromChooser,
    typeNewCollectionName,
} from "../helpers/newCollectionWizard";
import {
    chooseUiLanguage,
    getCurrentUiLanguageTag,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "create-after-setup", languages: ["en"] },
});

/** The text of the element `name` in the collection settings file `settingsFile`. */
function readCollectionSetting(settingsFile: string, name: string): string {
    const xml = fs.readFileSync(settingsFile, "utf8");
    const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
    if (!match) throw new Error(`${settingsFile} has no <${name}>`);
    return match[1];
}

test("with a collection open, Other Collection makes a new collection and opens it, in the UI language chosen [Test Case ID 648]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // A cold Bloom launch, a UI language change and two changes of collection.
    testInfo.setTimeout(slowed(6 * 60 * 1000));
    const startingCollection = bloomApp.collectionDir;
    const parent = newCollectionParentFolder();
    const newName = `TC648 ${randomUUID().slice(0, 8)}`;
    const newFolder = Path.join(parent, newName);
    const newSettingsFile = Path.join(newFolder, `${newName}.bloomCollection`);
    expect(
        fs.existsSync(newFolder),
        `${newFolder} must not exist before the test`,
    ).toBe(false);
    let finishPressed = false;

    try {
        await step("Change Bloom's UI language to Tamil", async () => {
            await chooseUiLanguage(bloomApp, "ta");
            expect(await getCurrentUiLanguageTag(bloomApp.page)).toBe("ta");
        });

        await step(
            "Other Collection, then Create New Collection, opens the wizard",
            async () => {
                await openCollectionChooser(bloomApp.page);
                await startNewCollectionFromChooser(bloomApp);
            },
        );

        await step(
            "Choose Tamil as the collection's language; the name page proposes a Tamil name for it",
            async () => {
                // false: a Bloom that has a collection open starts on the language page.
                await goToNewCollectionNamePage(bloomApp, "ta", "Tamil", false);
                const pattern = await getUiString(
                    bloomApp.page,
                    "NewCollectionWizard.NewBookPattern",
                    "{0} Books",
                );
                expect(
                    pattern,
                    "the proposed name's pattern should be in Tamil",
                ).not.toBe("{0} Books");
                expect(
                    (await readNewCollectionWizard(bloomApp)).name,
                    "the wizard should propose the language's name in the UI language's pattern",
                ).toBe(pattern.replace("{0}", "Tamil"));
            },
        );

        await step("Give the collection a name of its own", async () => {
            await typeNewCollectionName(bloomApp, newName);
            expect(await readNewCollectionWizard(bloomApp)).toEqual({
                open: true,
                name: newName,
                nameCheck: await getNameCheckLine(
                    bloomApp.page,
                    "accepted",
                    newSettingsFile,
                ),
                nextEnabled: true,
            });
        });

        await step(
            "Finish: Bloom makes the collection and opens it, still in Tamil",
            async () => {
                const finish = await goToNewCollectionFinishPage(bloomApp);
                // followToOtherCollection waits until Bloom reports the new collection open and
                // ready.
                await followToOtherCollection(
                    bloomApp,
                    newSettingsFile,
                    async () => {
                        finishPressed = true;
                        await pressNewCollectionFinish(bloomApp, finish);
                    },
                );
                expect(
                    (await readNewCollectionWizard(bloomApp)).open,
                    "the wizard should have closed",
                ).toBe(false);
                expect(bloomApp.collectionDir).toBe(newFolder);
                expect(
                    readCollectionSetting(
                        newSettingsFile,
                        "Language1Iso639Code",
                    ),
                    "the new collection's first language should be the one chosen",
                ).toBe("ta");
                expect(
                    await getCurrentUiLanguageTag(bloomApp.page),
                    "the new collection should open in the UI language chosen before",
                ).toBe("ta");
                // The language Bloom has selected is not enough: the new workspace must show it.
                const otherCollection = await getUiString(
                    bloomApp.page,
                    "CollectionTab.Open/CreateCollectionButton",
                    "Other Collection",
                );
                expect(
                    otherCollection,
                    "Other Collection should have a Tamil translation",
                ).not.toBe("Other Collection");
                await expect(
                    bloomApp.page.getByRole("button", {
                        name: otherCollection,
                        exact: true,
                    }),
                    "the new collection's workspace should show Other Collection in Tamil",
                ).toBeVisible({ timeout: slowed(30000) });
            },
        );
    } finally {
        // Bloom must not have the new collection open while it is deleted.
        if (bloomApp.collectionDir === newFolder) {
            await openOtherCollection(bloomApp, startingCollection);
        } else if (finishPressed) {
            // Bloom may have opened the new collection without the test seeing it ready, so
            // bloomApp.collectionDir was never moved; a restart reopens the starting collection.
            await bloomApp.restart();
        }
        fs.rmSync(newFolder, { recursive: true, force: true });
    }
});
