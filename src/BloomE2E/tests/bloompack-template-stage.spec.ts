// A template book that sets a decodable reader stage must start its new books on that stage, even
// when the template arrives in a Bloom Pack and the person last chose another stage with the
// arrows. The test makes a template with Template Starter and leaves its Decodable Reader on stage
// 3, then makes another book and chooses stage 2 there, so that 2 is the default stage for a new
// book. It packs the template into a Bloom Pack and installs the pack by opening it with Bloom, as
// a person does. After a restart, a book made from the installed template must start on the
// template's stage 3, not on the default 2.
//
// Automates the manual test "New Book Inherits Stage [Manual portion]" (Test Case ID 829), the
// step of Test Case ID 441 that needs a template from a Bloom Pack. reader-tool-stage-and-level.spec.ts
// tests the rest of Test Case ID 441.
//
// The test writes the Bloom Pack itself, as a zip of the collection's folder with the template in
// it, which is what Make Bloom Pack of Shell Books writes. bloompack-template-book.spec.ts (Test
// Case ID 603) tests making a pack through the collection menu, which ends in Windows' own Save As
// dialog and so runs only on CI; writing the pack here lets this test run on a developer's machine
// too.
//
// Bloom keeps installed collections in its per-user data, so the pack is installed with USERPROFILE
// moved to a folder of the test's, whose per-user data starts empty, and Bloom is restarted with
// the same folder. The person's own installed collections are never read or changed. The template
// leaves the editable collection during the restart, since the computer that installs a pack does
// not have it.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiGet, apiGetJson } from "../helpers/api";
import {
    makeBookFromSourceBookWithItsButton,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { installBloomPack } from "../helpers/bloomPackInstall";
import type { IBookInfo, ICollectionInfo } from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import { useKnownReaderStages } from "../helpers/readerSetup";
import {
    expandReaderTool,
    expectReaderToolToShow,
    getSavedReaderPhase,
    makeBasicBookWithReaderTool,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { writeZip, type IZipEntry } from "../helpers/spreadsheetEditing";
import { enableToolForBook } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "template-stage-pack", languages: ["en"] },
});

/** The stage that the template sets, and the stage chosen last with the arrows in another book. */
const kTemplateStage = 3;
const kDefaultStage = 2;

/** The book's meta.json in `folder`. */
function readMeta(folder: string): {
    bookInstanceId: string;
    /** Whether the book is a template, which starts new books (BookMetaData.IsSuitableForMakingShells). */
    suitableForMakingShells?: boolean;
} {
    return JSON.parse(fs.readFileSync(Path.join(folder, "meta.json"), "utf8"));
}

/** Every file under `folder`, as a zip entry named `prefix` and its path from `folder`. */
function zipEntriesOf(folder: string, prefix: string): IZipEntry[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? zipEntriesOf(
                  Path.join(folder, entry.name),
                  `${prefix}${entry.name}/`,
              )
            : [
                  {
                      name: `${prefix}${entry.name}`,
                      data: fs.readFileSync(Path.join(folder, entry.name)),
                  },
              ],
    );
}

test("a book made from a template installed from a Bloom Pack starts on the template's decodable stage [Test Case ID 829]", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    // Bloom starts three times: the test's own, the one that installs the pack, and the restart.
    test.setTimeout(slowed(600000));
    const collectionName = Path.basename(bloomApp.collectionDir);

    const templateFolder = await step(
        `Make a template whose Decodable Reader is on stage ${kTemplateStage}`,
        async () => {
            const folder = await makeBookFromTemplate(page, "Template Starter");
            expect(
                readMeta(folder).suitableForMakingShells,
                "Sanity check: Template Starter should have made a template book",
            ).toBe(true);
            // The template's stage must exist in the collection that uses it. Setting the stages
            // needs a current book.
            await useKnownReaderStages(page);
            await enableToolForBook(page, folder, "decodableReader");
            await expandReaderTool(page, "decodableReader");
            await waitForReaderToolToRestore(page, "decodableReader", folder);
            await setReaderPhase(page, "decodableReader", kTemplateStage);
            await expect
                .poll(
                    async () => getSavedReaderPhase(folder, "decodableReader"),
                    {
                        timeout: slowed(30000),
                        message: `the template's meta.json never held stage ${kTemplateStage}`,
                    },
                )
                .toBe(kTemplateStage);
            return folder;
        },
    );
    if (!templateFolder) throw new Error("No template was made.");
    const templateName = Path.basename(templateFolder);

    await step(
        `Choose stage ${kDefaultStage} in another book, so that a new book would start there`,
        async () => {
            await makeBasicBookWithReaderTool(page, "decodableReader");
            await setReaderPhase(page, "decodableReader", kDefaultStage);
            await switchTab(page, "collection");
        },
    );

    const packPath = testInfo.outputPath("Template.BloomPack");
    await step(
        "Write a Bloom Pack of the template's collection with the template in it",
        async () => {
            expect(
                await getSavedReaderPhase(templateFolder, "decodableReader"),
                `Sanity check: the template should still be on stage ${kTemplateStage} after another book chose ${kDefaultStage}`,
            ).toBe(kTemplateStage);
            fs.mkdirSync(Path.dirname(packPath), { recursive: true });
            fs.writeFileSync(
                packPath,
                writeZip(
                    zipEntriesOf(
                        templateFolder,
                        `${collectionName}/${templateName}/`,
                    ),
                ),
            );
        },
    );

    const profile = makeDownloadProfile(testInfo.outputPath("profile"));
    const installedFolder = Path.join(
        profile.environment.USERPROFILE,
        "AppData",
        "Local",
        "SIL",
        "Bloom",
        "Collections",
        collectionName,
    );
    const installedTemplate = Path.join(installedFolder, templateName);
    await step("Install the pack by opening it with Bloom", async () => {
        const installed = await installBloomPack(packPath, profile.environment);
        // The box's words are in Bloom's UI language, which a fresh Bloom takes from Windows. Of
        // its messages, only the one that says the collection is ready to use names the
        // collection (BloomPackInstallDialog.BloomPackInstalled); the error messages do not.
        expect(
            installed.message,
            "The Bloom Pack Installation box should say that the collection is ready to use",
        ).toContain(collectionName);
        expect(
            await getSavedReaderPhase(installedTemplate, "decodableReader"),
            `The installed template should be on stage ${kTemplateStage}`,
        ).toBe(kTemplateStage);
    });

    let installedCollection: ICollectionInfo | undefined;
    await step(
        "After a restart, Bloom lists the installed template under Sources For New Books",
        async () => {
            page = await bloomApp.restart(
                () =>
                    fs.rmSync(templateFolder, {
                        recursive: true,
                        force: true,
                    }),
                { environment: profile.environment },
            );
            const folder = Path.resolve(installedFolder).toLowerCase();
            // Bloom reads the source collections in the background after the collection opens,
            // and lists one only once it has read its books.
            await expect
                .poll(
                    async () => {
                        installedCollection = (
                            await apiGetJson<ICollectionInfo[]>(
                                page,
                                "collections/list",
                            )
                        ).find(
                            (c) => Path.resolve(c.id).toLowerCase() === folder,
                        );
                        return !!installedCollection;
                    },
                    {
                        timeout: slowed(60000),
                        message: `Bloom should list the collection installed in ${installedFolder}`,
                    },
                )
                .toBe(true);
            expect(
                (await apiGet(page, "readers/io/defaultStage")).body,
                `Sanity check: after the restart, a new book should still start on stage ${kDefaultStage} by default`,
            ).toBe(String(kDefaultStage));
        },
    );

    await step(
        `A book made from the installed template starts on the template's stage ${kTemplateStage}, not the default ${kDefaultStage}`,
        async () => {
            const listed = await apiGetJson<IBookInfo[]>(
                page,
                `collections/books?collection-id=${encodeURIComponent(installedCollection!.id)}`,
            );
            const template = listed.find(
                (b) => Path.basename(b.folderPath) === templateName,
            );
            expect(
                template,
                `The installed collection should offer the template; it offers ${listed
                    .map((b) => Path.basename(b.folderPath))
                    .join(", ")}`,
            ).toBeDefined();
            // The installed collection has the editable collection's name, so the template is
            // found by the installed collection's id.
            const bookFolder = await makeBookFromSourceBookWithItsButton(
                page,
                installedCollection!.id,
                template!.folderPath,
            );
            expect(
                Path.resolve(Path.dirname(bookFolder)).toLowerCase(),
                "The new book should be in the editable collection",
            ).toBe(Path.resolve(bloomApp.collectionDir).toLowerCase());
            expect(
                readMeta(bookFolder).bookInstanceId,
                "The new book should be a book of its own",
            ).not.toBe(readMeta(installedTemplate).bookInstanceId);

            await expandReaderTool(page, "decodableReader");
            await expectReaderToolToShow(
                page,
                "decodableReader",
                kTemplateStage,
                `A book made from the template should start on the template's stage ${kTemplateStage}, ` +
                    `not on the stage last chosen with the arrows (${kDefaultStage}), nor on stage 1.`,
            );
            expect(
                await getSavedReaderPhase(bookFolder, "decodableReader"),
                `The new book should keep the template's stage ${kTemplateStage}`,
            ).toBe(kTemplateStage);
        },
    );
});
