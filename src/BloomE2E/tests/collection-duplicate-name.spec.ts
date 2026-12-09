// The New Collection wizard will not make a collection with the name of one that is already there.
// On its name page it checks the folder that the name would make under Documents\Bloom, and when
// there is one it says "There is already a collection with that name, at <folder>. Please pick a
// unique name." and keeps Next disabled (CollectionNameControl).
//
// Automates the manual test "Duplicate Collection Name Blocked" (Test Case ID 654). The wizard is a
// WinForms dialog, which the test drives through UI Automation (helpers/newCollectionWizard.ts). The
// collection's language, which the wizard asks for before the name, is given through the call that
// the wizard's language chooser makes, since the language is not what this case tests.
//
// The wizard has only one place for new collections, the Bloom folder under the real Documents
// folder of whoever runs the test, so the "other collection" is made there, under a name no one
// else uses, and deleted at the end.

import * as fs from "node:fs";
import * as Path from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures/bloomTest";
import { writeNewCollection } from "../fixtures/launchBloom";
import { fingerprintFolder } from "../helpers/files";
import {
    cancelNewCollectionWizard,
    getNameCheckLine,
    goToNewCollectionNamePage,
    newCollectionParentFolder,
    readNewCollectionWizard,
    startNewCollectionFromChooser,
    typeNewCollectionName,
} from "../helpers/newCollectionWizard";
import { slowed } from "../fixtures/slowMode";

test.use({
    startAtChooser: true,
    // The collection the fixture makes for a chooser test to open; this test does not open it.
    collectionSpec: { name: "collection-duplicate-name", languages: ["en"] },
});

test("the New Collection wizard refuses the name of a collection that exists [Test Case ID 654]", async ({
    chooserApp,
    step,
}, testInfo) => {
    // A cold Bloom launch is charged to this, the file's only test.
    testInfo.setTimeout(slowed(5 * 60 * 1000));
    const page = chooserApp.page;

    const parent = newCollectionParentFolder();
    const suffix = randomUUID().slice(0, 8);
    const existingName = `TC654 Existing ${suffix}`;
    const unusedName = `TC654 Unused ${suffix}`;
    const unusedFolder = Path.join(parent, unusedName);
    // The collection that the new one will try to share a name with.
    const existingFolder = writeNewCollection(parent, {
        name: existingName,
        languages: ["en"],
    });
    try {
        const existingBefore = fingerprintFolder(existingFolder);
        expect(
            fs.existsSync(unusedFolder),
            `${unusedFolder} must not exist before the test`,
        ).toBe(false);

        await step(
            "Start a new collection from the Choose Collection dialog",
            async () => startNewCollectionFromChooser(chooserApp),
        );
        await step("Choose English and go on to the name page", async () =>
            goToNewCollectionNamePage(chooserApp, "en", "English"),
        );

        await step(
            "Type a name no collection has, which the wizard accepts",
            async () => {
                await typeNewCollectionName(chooserApp, unusedName);
                expect(await readNewCollectionWizard(chooserApp)).toEqual({
                    open: true,
                    name: unusedName,
                    nameCheck: await getNameCheckLine(
                        page,
                        "accepted",
                        Path.join(
                            unusedFolder,
                            `${unusedName}.bloomCollection`,
                        ),
                    ),
                    nextEnabled: true,
                });
            },
        );

        await step(
            "Type the name of the collection that exists, which the wizard refuses",
            async () => {
                await typeNewCollectionName(chooserApp, existingName);
                expect(await readNewCollectionWizard(chooserApp)).toEqual({
                    open: true,
                    name: existingName,
                    nameCheck: await getNameCheckLine(
                        page,
                        "taken",
                        existingFolder,
                    ),
                    nextEnabled: false,
                });
            },
        );

        await step("Cancel the wizard", async () =>
            cancelNewCollectionWizard(chooserApp),
        );
        expect(
            fingerprintFolder(existingFolder),
            "the collection that was there should be as it was, file for file",
        ).toEqual(existingBefore);
        expect(
            fs.existsSync(unusedFolder),
            "cancelling should make no collection",
        ).toBe(false);
    } finally {
        fs.rmSync(existingFolder, { recursive: true, force: true });
    }
});
