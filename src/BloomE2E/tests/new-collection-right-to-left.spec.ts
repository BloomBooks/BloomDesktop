// A collection made by the New Collection wizard for a language in a right-to-left script is made
// with that language set right to left: the wizard's language chooser works out the setting from
// the script (languageData.ts getLanguageData), posts it with the language
// (newCollection/selectLanguage), and NewCollectionWizard.SelectLanguage keeps it for the
// collection that Finish makes.
//
// Automates the part of the manual test "New Language Picker [Manual portion]" (Test Case ID 863)
// that Bloom does after the language is chosen: "choose Arabic, then Arabic script. Expect the
// right-to-left setting of the new collection's language to end up turned on." Choosing Arabic in
// the wizard's language page waits for AUTOMATION-DEBT.md, "The New Collection wizard's language
// page is out of CDP's reach", so the test gives the language through the call that the page's
// chooser makes, with the setting that the chooser works out for Arabic in Arabic script.
// language-picker.spec.ts (Test Case ID 761) checks that the same chooser, in Collection Settings,
// turns right to left on for that script.
//
// The wizard makes its collections in the Bloom folder under the real Documents folder of whoever
// runs the test (AUTOMATION-DEBT.md, "The New Collection wizard has no folder of its own under
// `--e2e`"), so the test names its collection uniquely and deletes it at the end, after taking
// Bloom back to the collection it started in.

import * as fs from "node:fs";
import * as Path from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures/bloomTest";
import {
    followToOtherCollection,
    openCollectionChooser,
    openOtherCollection,
} from "../helpers/collection";
import {
    goToNewCollectionFinishPage,
    goToNewCollectionNamePage,
    newCollectionParentFolder,
    pressNewCollectionFinish,
    readNewCollectionWizard,
    startNewCollectionFromChooser,
    typeNewCollectionName,
} from "../helpers/newCollectionWizard";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "new-collection-rtl", languages: ["en"] },
});

/** The text of the element `name` in the collection settings file `settingsFile`. */
function readCollectionSetting(settingsFile: string, name: string): string {
    const xml = fs.readFileSync(settingsFile, "utf8");
    const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
    if (!match) throw new Error(`${settingsFile} has no <${name}>`);
    return match[1];
}

test("a new collection for Arabic in Arabic script is made right to left [Test Case ID 863]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // A cold Bloom launch and two changes of collection.
    testInfo.setTimeout(slowed(5 * 60 * 1000));
    const startingCollection = bloomApp.collectionDir;
    const parent = newCollectionParentFolder();
    const newName = `TC863 ${randomUUID().slice(0, 8)}`;
    const newFolder = Path.join(parent, newName);
    const newSettingsFile = Path.join(newFolder, `${newName}.bloomCollection`);
    expect(
        fs.existsSync(newFolder),
        `${newFolder} must not exist before the test`,
    ).toBe(false);
    let finishPressed = false;

    try {
        await step(
            "Other Collection, then Create New Collection, opens the wizard",
            async () => {
                await openCollectionChooser(bloomApp.page);
                await startNewCollectionFromChooser(bloomApp);
            },
        );

        await step(
            "Choose Arabic in Arabic script, which the chooser marks right to left",
            async () => {
                // false: a Bloom that has a collection open starts on the language page.
                await goToNewCollectionNamePage(
                    bloomApp,
                    "arb",
                    "Arabic",
                    false,
                    true,
                );
                await typeNewCollectionName(bloomApp, newName);
            },
        );

        await step(
            "Finish: the collection that Bloom makes has Arabic right to left",
            async () => {
                const finish = await goToNewCollectionFinishPage(bloomApp);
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
                expect(
                    readCollectionSetting(
                        newSettingsFile,
                        "Language1Iso639Code",
                    ),
                    "the new collection's first language should be Arabic",
                ).toBe("arb");
                expect(
                    readCollectionSetting(newSettingsFile, "IsLanguage1Rtl"),
                    "the new collection's first language should be right to left",
                ).toBe("true");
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
