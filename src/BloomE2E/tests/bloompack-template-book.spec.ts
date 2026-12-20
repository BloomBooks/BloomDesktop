// A template book that travels in a Bloom Pack must still start new books on the computer that
// installs the pack. The test makes a template with Template Starter, gives it a page of its own
// under a label of its own, makes a Bloom Pack of Shell Books of the template's collection, and
// installs the pack by opening it with Bloom, as a person does. After a restart, Bloom must list the
// template among the source collections (Sources For New Books); a book made from it there must be
// a new, blank book in the editable collection; and that book's Add Page dialog must offer the
// template's page, which then goes into the book.
//
// Automates the manual test "BloomPack Template Book" (Test Case ID 603).
//
// Bloom keeps installed collections in its per-user data, so the pack is installed with USERPROFILE
// moved to a folder of the test's, whose per-user data starts empty, and Bloom is restarted with
// the same folder. The person's own installed collections are never read or changed. The template
// leaves the editable collection during the restart, since the computer that installs a pack does
// not have it.
//
// Making the pack ends in Windows' own Save As dialog, which Windows brings to the front whatever
// --dont-disturb says, and Bloom then shows the pack in File Explorer, so this test runs only where
// Bloom may take the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0. See "Collection menu
// commands open Notepad and File Explorer" in AUTOMATION-DEBT.md.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import {
    addPageFromDialog,
    getAddPageDialogGroups,
    openAddPageDialog,
} from "../helpers/addPageDialog";
import { readPagesOnDisk } from "../helpers/bookHtml";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromSourceBookWithItsButton,
    makeBookFromTemplate,
    renameTemplatePage,
    typeInGroup,
} from "../helpers/bookMaking";
import { installBloomPack } from "../helpers/bloomPackInstall";
import { readZip } from "../helpers/bulkBloomPub";
import {
    chooseFromCollectionMenu,
    type IBookInfo,
    type ICollectionInfo,
} from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "template-pack", languages: ["en"] },
});

/** The collection menu's Make Bloom Pack of Shell Books, by its test id (its localization id). */
const kMakeShellBloomPack = "CollectionTab.MakeBloomPackOfShellBooks";

/**
 * The template's title, which is also its folder name and the Add Page dialog's heading for its
 * pages. Add Page offers a book's pages only when its folder name has "Template" in it, and
 * Template Starter names every new template "My Template", which a developer's machine can
 * already hold, so the test gives its template a name of its own.
 */
const kTemplateTitle = "TC603 Pack Template";

/** The Basic Book page that the template is made of, and the label that its author gives it. */
const kBasicBookPage = "Just Text";
const kTemplatePageLabel = "TC603 Pack Page";

/** The book's meta.json in `folder`. */
function readMeta(folder: string): {
    bookInstanceId: string;
    /** Whether the book is a template, which starts new books (BookMetaData.IsSuitableForMakingShells). */
    suitableForMakingShells?: boolean;
} {
    return JSON.parse(fs.readFileSync(Path.join(folder, "meta.json"), "utf8"));
}

/** The files under `folder`, by their path from it with forward slashes. */
function listFiles(folder: string, prefix = ""): string[] {
    return fs
        .readdirSync(folder, { withFileTypes: true })
        .flatMap((entry) =>
            entry.isDirectory()
                ? listFiles(
                      Path.join(folder, entry.name),
                      `${prefix}${entry.name}/`,
                  )
                : [`${prefix}${entry.name}`],
        );
}

test("a template book in a Bloom Pack installs, shows under Sources For New Books, and starts books that offer its pages [Test Case ID 603]", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    test.skip(
        launchWithDontDisturb(),
        "Windows gives Bloom's Save As dialog the foreground whatever --dont-disturb says; run with BLOOM_E2E_DONT_DISTURB=0, as CI does.",
    );
    // Bloom starts three times: the test's own, the one that installs the pack, and the restart.
    test.setTimeout(slowed(600000));
    const collectionName = Path.basename(bloomApp.collectionDir);

    const templateFolder = await step(
        "Make a template with Template Starter, with one labelled page",
        async () => {
            await makeBookFromTemplate(page, "Template Starter");
            // The template's title is the "Template Title" box of its "About" page. Leaving that
            // page saves it, and Bloom then renames the folder to match; wait for that before
            // adding a page, so the rename does not land in the middle of the add.
            const pages = await getPages(page);
            const aboutPage = pages.find((p) => p.caption === "About");
            expect(
                aboutPage,
                `Template Starter made a book with no "About" page. Its pages: ` +
                    pages.map((p) => p.caption).join(", "),
            ).toBeDefined();
            await goToPage(page, aboutPage!.id);
            await typeInGroup(page, ".title", "en", kTemplateTitle);
            await goToPage(page, pages[0].id);
            const folder = await findBookFolder(page, kTemplateTitle);
            expect(
                Path.basename(folder),
                "Bloom did not rename the template's folder to match its new title",
            ).toBe(kTemplateTitle);

            await addPage(page, kBasicBookPage, 1, "Basic Book");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "Sanity check: the template should have the one page added to it",
            ).toBe(1);
            await goToPage(page, contentPages[0].id);
            await renameTemplatePage(page, kTemplatePageLabel);
            // Leave the page, so that its label is written before the pack is made.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            expect(
                cover,
                "the template has no front matter page",
            ).toBeDefined();
            await goToPage(page, cover!.id);
            await expect
                .poll(
                    async () =>
                        (await readPagesOnDisk(page, folder)).map(
                            (p) => p.label,
                        ),
                    {
                        timeout: slowed(30000),
                        message:
                            "the template's file never held its labelled page",
                    },
                )
                .toContain(kTemplatePageLabel);
            expect(
                readMeta(folder).suitableForMakingShells,
                "Sanity check: Template Starter should have made a template book",
            ).toBe(true);
            await switchTab(page, "collection");
            return folder;
        },
    );
    if (!templateFolder) throw new Error("No template was made.");
    const templateName = Path.basename(templateFolder);

    const packPath = testInfo.outputPath("Template.BloomPack");
    const pack = new Map<string, Buffer>();
    await step(
        "Make a Bloom Pack of Shell Books of the template's collection",
        async () => {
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
            await chooseFromCollectionMenu(page, [kMakeShellBloomPack]);
            await answerSaveAsDialog(
                bloomApp.bloomPid,
                packPath,
                slowed(60000),
                foregroundBefore,
            );
            expect(
                (await answered).ok(),
                "Bloom should have made the Bloom Pack",
            ).toBe(true);
            expect(
                fs.existsSync(packPath),
                `Bloom should have written ${packPath}`,
            ).toBe(true);
            for (const entry of readZip(fs.readFileSync(packPath)))
                pack.set(entry.name, entry.content);
            // A Bloom Pack of a collection holds the collection's folder, with its books inside.
            for (const file of [`${templateName}.htm`, "meta.json"])
                expect(
                    pack.has(`${collectionName}/${templateName}/${file}`),
                    `The Bloom Pack should hold the template's ${file}; it holds ${[...pack.keys()].join(", ")}`,
                ).toBe(true);
        },
    );

    const profile = makeDownloadProfile(testInfo.outputPath("profile"));
    const installedCollections = Path.join(
        profile.environment.USERPROFILE,
        "AppData",
        "Local",
        "SIL",
        "Bloom",
        "Collections",
    );
    const installedFolder = Path.join(installedCollections, collectionName);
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
        // Every file of the pack is in the installed collection, as the pack holds it.
        expect(
            fs.existsSync(installedTemplate),
            `Installing should have put the template in ${installedFolder}`,
        ).toBe(true);
        const installedFiles = new Set(
            listFiles(installedFolder).map((f) => `${collectionName}/${f}`),
        );
        for (const [name, content] of pack) {
            if (name.endsWith("/")) continue;
            expect(
                installedFiles.has(name),
                `The installed collection should hold ${name}`,
            ).toBe(true);
            expect(
                fs.readFileSync(
                    Path.join(installedCollections, ...name.split("/")),
                ),
                `${name} should be installed as the pack holds it`,
            ).toEqual(content);
        }
    });

    let installedCollection: ICollectionInfo | undefined;
    await step(
        "After a restart, Bloom lists the installed template under Sources For New Books",
        async () => {
            // The computer that installs a pack does not have the template that it was made
            // from, so the template leaves the editable collection while Bloom is down.
            // Otherwise Add Page shows both copies of the template's pages under one heading.
            page = await bloomApp.restart(
                () =>
                    fs.rmSync(templateFolder, {
                        recursive: true,
                        force: true,
                    }),
                { environment: profile.environment },
            );
            expect(
                fs.existsSync(templateFolder),
                "Sanity check: the template should have left the editable collection",
            ).toBe(false);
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
            const listed = await apiGetJson<IBookInfo[]>(
                page,
                `collections/books?collection-id=${encodeURIComponent(installedCollection!.id)}`,
            );
            expect(
                listed.map((b) => Path.basename(b.folderPath)),
                "The installed collection should offer the template",
            ).toEqual([templateName]);
        },
    );

    const bookFolder = await step(
        "Make a book from the installed template: it is a new, blank book in the editable collection",
        async () => {
            // A person selects the template under Sources For New Books and clicks the book
            // pane's button. The installed collection has the editable collection's name, so the
            // template is found by the installed collection's id.
            const listed = await apiGetJson<IBookInfo[]>(
                page,
                `collections/books?collection-id=${encodeURIComponent(installedCollection!.id)}`,
            );
            const template = listed.find(
                (b) => Path.basename(b.folderPath) === templateName,
            );
            expect(
                template,
                "Sanity check: the installed collection should still offer the template",
            ).toBeDefined();
            const folder = await makeBookFromSourceBookWithItsButton(
                page,
                installedCollection!.id,
                template!.folderPath,
            );
            expect(
                Path.resolve(Path.dirname(folder)).toLowerCase(),
                "The new book should be in the editable collection",
            ).toBe(Path.resolve(bloomApp.collectionDir).toLowerCase());
            expect(
                readMeta(folder).bookInstanceId,
                "The new book should be a book of its own",
            ).not.toBe(readMeta(installedTemplate).bookInstanceId);
            expect(
                (await getContentPages(page)).map((p) => p.caption),
                "A book made from a template starts with no content pages",
            ).toEqual([]);
            return folder;
        },
    );
    if (!bookFolder) throw new Error("No book was made from the template.");

    await step(
        "The new book's Add Page offers the installed template's page, which goes into the book",
        async () => {
            await openAddPageDialog(page);
            const groups = await getAddPageDialogGroups(page);
            const group = groups.find(
                (g) =>
                    Path.resolve(g.templateBookFolder).toLowerCase() ===
                    Path.resolve(installedTemplate).toLowerCase(),
            );
            expect(
                group,
                `Add Page should offer the installed template's pages. Groups: ${groups
                    .map((g) => `${g.title} (${g.templateBookFolder})`)
                    .join(", ")}`,
            ).toBeDefined();
            expect(
                group!.pages.map((p) => p.label),
                "Add Page should offer the template's page under its label",
            ).toEqual([kTemplatePageLabel]);

            await addPageFromDialog(page, kTemplatePageLabel, templateName);
            expect(
                (await getContentPages(page)).length,
                "the page added from the template did not reach the book",
            ).toBe(1);
            // A page Bloom adds records, last in its lineage, the id of the template page it was
            // made from.
            const templatePage = (
                await readPagesOnDisk(page, installedTemplate)
            ).find((p) => p.label === kTemplatePageLabel);
            expect(
                templatePage,
                `the installed template's file has no "${kTemplatePageLabel}" page`,
            ).toBeDefined();
            await expect
                .poll(
                    async () =>
                        (await readPagesOnDisk(page, bookFolder))
                            .filter(
                                (p) =>
                                    p.lineage[p.lineage.length - 1] ===
                                    templatePage!.id,
                            )
                            .map((p) => p.label),
                    {
                        timeout: slowed(30000),
                        message:
                            "the book's file never held a page made from the installed template's page",
                    },
                )
                .toEqual([kTemplatePageLabel]);
        },
    );
});
