// Journey test for the Advanced page of the new (React) Collection Settings dialog in a Team
// Collection: once the collection is a Team Collection, its name cannot be changed there, and the
// page says why. (Renaming a collection that is not a Team Collection is in
// collection-settings-advanced.spec.ts.)

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    cancelCollectionSettings,
    getCollectionSettingsOkLabel,
    getCollectionSettingsText,
    getCollectionSettingsTextDescription,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    showCollectionSettingsPage,
    tryTypingInCollectionSettingsText,
} from "../helpers/collectionSettings";
import { createTeamCollection } from "../helpers/teamCollection";
import { setUiStateViaApi } from "../helpers/uiLanguage";

const kCollectionName = "team-collection-advanced";

// Creating a Team Collection needs Team Collections turned on, and a tier above Basic.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

test("the Advanced page will not let a Team Collection be renamed, and says why [Test Case ID 839]", async ({
    bloomApp,
}) => {
    // The Collection Settings helpers find pages, settings and buttons by their English names.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    // Before it is a Team Collection, the name can be changed and nothing explains otherwise.
    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Advanced");
    expect(await getCollectionSettingsText(page, "Collection Name")).toEqual({
        value: kCollectionName,
        enabled: true,
    });
    expect(
        await getCollectionSettingsTextDescription(page, "Collection Name"),
    ).toBeUndefined();
    await cancelCollectionSettings(page);

    const sharedFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-"),
    );
    try {
        const teamPage = await createTeamCollection(bloomApp, sharedFolder);

        await openCollectionSettings(teamPage);
        await showCollectionSettingsPage(teamPage, "Advanced");
        expect(
            await getCollectionSettingsText(teamPage, "Collection Name"),
        ).toEqual({ value: kCollectionName, enabled: false });

        // Typing into it, as a person might try, changes nothing.
        await tryTypingInCollectionSettingsText(
            teamPage,
            "Collection Name",
            "Renamed Books",
        );
        expect(
            (await getCollectionSettingsText(teamPage, "Collection Name"))
                .value,
        ).toBe(kCollectionName);
        expect(
            await getCollectionSettingsOkLabel(teamPage),
            "with no new name, OK should not turn into Restart",
        ).toBe("OK");

        expect(
            await getCollectionSettingsTextDescription(
                teamPage,
                "Collection Name",
            ),
        ).toBe(
            await getUiString(
                teamPage,
                "CollectionSettingsDialog.AdvancedTab.NoRenameTeamCollection",
                "The collection name cannot be changed because this is a Team Collection. Contact the Bloom team for more information.",
            ),
        );
        await cancelCollectionSettings(teamPage);
    } finally {
        fs.rmSync(sharedFolder, { recursive: true, force: true });
    }
});
