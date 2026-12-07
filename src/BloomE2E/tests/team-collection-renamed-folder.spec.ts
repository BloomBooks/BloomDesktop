// A Team Collection made from a collection whose folder was renamed, and a Bloom Pack made from a
// Team Collection, from the "Specific scenarios" of the manual test.
//
// - A collection whose folder was renamed in File Explorer makes its Team Collection under the
//   collection's name, not the folder's (BL-9907).
// - A Bloom Pack of a Team Collection's books leaves out the files that only the Team Collection
//   uses (BL-9939).
//
// Automates part of the "Specific scenarios" steps (Dokimion TC102 and TC103) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { readZip } from "../helpers/bulkBloomPub";
import {
    chooseFromCollectionMenu,
    openOtherCollection,
} from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    createTeamCollection,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-renamed-folder";
const kRenamedFolderName = "A folder renamed in Explorer";
// Bloom's FileAccessStartupCheck.kProbeFolderPrefix.
const kAccessCheckFolderPrefix = ".bloom-access-check-";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

test("A collection in a renamed folder makes its Team Collection under its own name, and a Bloom Pack of it leaves out the Team Collection's files [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(6 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-renamed-shared-"),
    );
    const renamedParent = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-renamed-"),
    );
    const renamedFolder = Path.join(renamedParent, kRenamedFolderName);
    try {
        await step(
            "The collection's folder has another name than the collection (BL-9907)",
            async () => {
                // Leave out the folder that Bloom's background write-access check makes in the
                // open collection: it is no part of it, and it can vanish mid-copy.
                fs.cpSync(bloomApp.collectionDir, renamedFolder, {
                    recursive: true,
                    filter: (source) =>
                        !Path.basename(source).startsWith(
                            kAccessCheckFolderPrefix,
                        ),
                });
                await openOtherCollection(bloomApp, renamedFolder);
                expect(Path.basename(bloomApp.collectionDir)).toBe(
                    kRenamedFolderName,
                );
            },
        );

        await step(
            "Making it a Team Collection names the shared folder after the collection",
            async () => {
                await makeBookFromTemplate(bloomApp.page, "Basic Book");
                await switchTab(bloomApp.page, "collection");
                await createTeamCollection(bloomApp, chosenFolder);
                expect(
                    fs.readdirSync(chosenFolder),
                    "the shared folder should take the collection's name, not the folder's",
                ).toEqual([
                    Path.basename(
                        teamCollectionFolderIn(chosenFolder, kCollectionName),
                    ),
                ]);
                await expect(teamCollectionButton(bloomApp.page)).toHaveText(
                    "Team Collection",
                );
            },
        );

        await step(
            "Make Bloom Pack of Shell Books leaves out the files that only the Team Collection uses (BL-9939)",
            async () => {
                const page = bloomApp.page;
                const collectionDir = bloomApp.collectionDir;
                const bookFolders = fs
                    .readdirSync(collectionDir, { withFileTypes: true })
                    .filter((entry) => entry.isDirectory())
                    .map((entry) => entry.name);
                const teamCollectionFiles = [
                    "TeamCollectionLink.txt",
                    "log.txt",
                    "lastCollectionFileSyncData.txt",
                ];
                for (const file of teamCollectionFiles)
                    expect(
                        fs.existsSync(Path.join(collectionDir, file)),
                        `Sanity check: the collection should have ${file}`,
                    ).toBe(true);
                expect(
                    bookFolders.some((folder) =>
                        fs.existsSync(
                            Path.join(
                                collectionDir,
                                folder,
                                "TeamCollection.status",
                            ),
                        ),
                    ),
                    "Sanity check: the book should have a TeamCollection.status file",
                ).toBe(true);

                const packPath = test
                    .info()
                    .outputPath("Team Collection.BloomPack");
                fs.mkdirSync(Path.dirname(packPath), { recursive: true });
                const foregroundBefore = await getForegroundWindow();
                const answered = page.waitForResponse(
                    (response) =>
                        response.request().method() === "POST" &&
                        new URL(response.url()).pathname.endsWith(
                            "/collections/makeShellBooksBloompack",
                        ),
                    { timeout: slowed(180000) },
                );
                await chooseFromCollectionMenu(page, [
                    "CollectionTab.MakeBloomPackOfShellBooks",
                ]);
                await answerSaveAsDialog(
                    bloomApp.bloomPid,
                    packPath,
                    slowed(60000),
                    foregroundBefore,
                );
                expect((await answered).ok()).toBe(true);

                const names = readZip(fs.readFileSync(packPath)).map(
                    (entry) => entry.name,
                );
                const bookFolder = bookFolders[0];
                expect(names, "the Bloom Pack should hold the book").toContain(
                    `${kRenamedFolderName}/${bookFolder}/${bookFolder}.htm`,
                );
                const leaked = names.filter((name) =>
                    [...teamCollectionFiles, "TeamCollection.status"].includes(
                        Path.basename(name),
                    ),
                );
                expect(
                    leaked,
                    "the Bloom Pack should hold none of the Team Collection's own files",
                ).toEqual([]);
            },
        );
    } finally {
        fs.rmSync(chosenFolder, { recursive: true, force: true });
        // Bloom has the copy open: a restart takes it back to the fixture's own collection, and
        // the copy can go while no Bloom holds it.
        await bloomApp.restart(() =>
            fs.rmSync(renamedParent, { recursive: true, force: true }),
        );
    }
});
