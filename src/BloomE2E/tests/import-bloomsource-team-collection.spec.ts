// Importing a .bloomSource into a Team Collection. Imported for editing, the book joins the
// collection checked out here. Imported again while it is checked out, Bloom says the book is
// already here and offers both to replace it and to add a new copy. Once the book is checked in,
// Bloom still says so, but Replace is greyed out, with a note that every book must be checked out.
//
// Automates the Team Collection steps of the manual test "Import/Export BloomSource Files" (Test
// Case ID 800); import-bloomsource.spec.ts has the rest. The .bloomSource is written by the test
// as Bloom's Save as Single File writes it (see helpers/bloomSource.ts), from a book of the
// collection given an id of its own, so that it is a new book when first imported.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    cancelImport,
    chooseImport,
    expectImportShown,
    makeBloomSourceFile,
    startImport,
} from "../helpers/bloomSource";
import {
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { clickBookTile, listEditableBooks } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    checkInSelectedBook,
    createTeamCollection,
    isSelectedBookSaveable,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: "import-bloomsource-team-collection",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

const kTitle = "Shared book";

/** The ids of the books in the collection, sorted. */
async function bookIds(page: Page): Promise<string[]> {
    return (await listEditableBooks(page)).map((b) => b.id).sort();
}

test("in a Team Collection, Replace is offered for an imported book only while it is checked out [Test Case ID 800]", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    const bloomSource = testInfo.outputPath(`${kTitle}.bloomSource`);
    const importedId = randomUUID();
    const sharedFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-bloomsource-"),
    );
    try {
        let firstId = "";
        await step("Make a book and a .bloomSource of it", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", kTitle);
            await switchTab(page, "collection");
            const folder = await findBookFolder(page, kTitle);
            firstId = (await listEditableBooks(page))[0].id;
            makeBloomSourceFile(
                folder,
                bloomApp.collectionDir,
                bloomSource,
                importedId,
            );
        });

        let tcPage = page;
        await step("Make the collection a Team Collection", async () => {
            tcPage = await createTeamCollection(bloomApp, sharedFolder);
        });

        await step("Import the .bloomSource for editing", async () => {
            const dialog = await startImport(tcPage, bloomSource);
            expect(
                dialog.choices,
                "Sanity check: the book should not be in the collection yet",
            ).toEqual(["edit", "derivative"]);
            await chooseImport(tcPage, "edit");
            await expect
                .poll(() => bookIds(tcPage), {
                    timeout: 60000,
                    message: "the imported book should join the collection",
                })
                .toEqual([firstId, importedId].sort());
            await expectImportShown(tcPage, importedId);
            expect(
                await isSelectedBookSaveable(tcPage),
                "the imported book should be checked out here",
            ).toBe(true);
        });

        await step(
            "Import it again: Bloom says it is already here, and offers both choices",
            async () => {
                const dialog = await startImport(tcPage, bloomSource);
                expect(dialog).toEqual({
                    choices: ["replace", "addCopy"],
                    disabledChoices: [],
                    saysSomeAreAlreadyHere: true,
                    saysAllMustBeCheckedOut: false,
                });
                await cancelImport(tcPage);
            },
        );

        await step(
            "Check the book in and import it again: Replace is greyed out, with a note that every book must be checked out",
            async () => {
                await clickBookTile(tcPage, importedId);
                await checkInSelectedBook(tcPage);
                const dialog = await startImport(tcPage, bloomSource);
                expect(dialog).toEqual({
                    choices: ["replace", "addCopy"],
                    disabledChoices: ["replace"],
                    saysSomeAreAlreadyHere: true,
                    saysAllMustBeCheckedOut: true,
                });
                await cancelImport(tcPage);
                expect(
                    await bookIds(tcPage),
                    "Cancel should import nothing",
                ).toEqual([firstId, importedId].sort());
            },
        );
    } finally {
        fs.rmSync(sharedFolder, { recursive: true, force: true });
    }
});
