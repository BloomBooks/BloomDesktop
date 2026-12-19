// A Bloom Pack of Shell Books carries books to people who translate them into their own language.
// The test makes a book in an English collection, makes a Bloom Pack of Shell Books of that
// collection, and installs the pack by opening it with Bloom, as a person does. Then it turns the
// collection into one whose language is French, as the collection of a translator on another
// computer is, and makes a book from the installed shell. In the new book the shell's English must
// be offered as the source to translate from (in the text box's source bubble), the French box must
// be empty and take typing, and the saved book must hold the French beside the shell's English.
//
// Automates the manual test "BloomPack Shells Translate" (Test Case ID 604).
//
// Bloom keeps installed collections in its per-user data, so the pack is installed with USERPROFILE
// moved to a folder of the test's, whose per-user data starts empty, and Bloom is restarted with
// the same folder. The person's own installed collections are never read or changed.
//
// Making the pack ends in Windows' own Save As dialog, which Windows brings to the front whatever
// --dont-disturb says, and Bloom then shows the pack in File Explorer, so this test runs only where
// Bloom may take the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0. See "Collection menu
// commands open Notepad and File Explorer" in AUTOMATION-DEBT.md.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    launchWithDontDisturb,
    makeCollectionXml,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    getContentPages,
    getPages,
    goToPage,
    makeBasicBookWithText,
    makeBookFromSourceBookWithItsButton,
    typeInGroup,
} from "../helpers/bookMaking";
import { installBloomPack } from "../helpers/bloomPackInstall";
import { readZip } from "../helpers/bulkBloomPub";
import {
    chooseFromCollectionMenu,
    type ICollectionInfo,
} from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { getShownBoxes, getSourceBubble } from "../helpers/sourceBubbles";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "shells-translate", languages: ["en"] },
});

/** The collection menu's Make Bloom Pack of Shell Books, by its test id (its localization id). */
const kMakeShellBloomPack = "CollectionTab.MakeBloomPackOfShellBooks";

/** The shell book's title; its text page says the title and a period. */
const kTitle = "Shell to translate";
const kShellText = `${kTitle}.`;

/** What the translator types on the text page of the book made from the shell. */
const kFrenchText = "Coquille à traduire.";

/** The text group of a "Just Text" page. */
const kTextGroup = ".bloom-translationGroup";

/** The book's meta.json in `folder`. */
function readMeta(folder: string): { bookInstanceId: string } {
    return JSON.parse(fs.readFileSync(Path.join(folder, "meta.json"), "utf8"));
}

test("a shell book installed from a Bloom Pack offers its English as the source to translate from, and takes the translation [Test Case ID 604]", async ({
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

    let shellFolder = "";
    await step("Make a book with English text", async () => {
        shellFolder = await makeBasicBookWithText(page, kTitle);
        await switchTab(page, "collection");
    });
    const shellBookName = Path.basename(shellFolder);

    const packPath = testInfo.outputPath("Shells to translate.BloomPack");
    await step(
        "Make a Bloom Pack of Shell Books of the collection",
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
            const packed = readZip(fs.readFileSync(packPath)).map(
                (entry) => entry.name,
            );
            expect(
                packed,
                "Sanity check: the Bloom Pack should hold the shell book",
            ).toContain(
                `${collectionName}/${shellBookName}/${shellBookName}.htm`,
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
    await step("Install the pack by opening it with Bloom", async () => {
        const installed = await installBloomPack(packPath, profile.environment);
        // Of the box's messages, only the one that says the collection is ready to use names the
        // collection (BloomPackInstallDialog.BloomPackInstalled); the error messages do not.
        expect(
            installed.message,
            "The Bloom Pack Installation box should say that the collection is ready to use",
        ).toContain(collectionName);
        expect(
            fs.existsSync(Path.join(installedFolder, shellBookName)),
            `Installing should have put the shell book in ${installedFolder}`,
        ).toBe(true);
    });

    let installedCollection: ICollectionInfo | undefined;
    await step(
        "Restart Bloom in a collection whose language is French",
        async () => {
            // A translator's collection is in their own language, and their computer does not have
            // the book that the shell was made from. So while Bloom is down the collection's
            // Language 1 becomes French (with English as Language 2) and the original book goes.
            page = await bloomApp.restart(
                () => {
                    const settingsFile = fs
                        .readdirSync(bloomApp.collectionDir)
                        .find((name) => name.endsWith(".bloomCollection"))!;
                    fs.writeFileSync(
                        Path.join(bloomApp.collectionDir, settingsFile),
                        makeCollectionXml(["fr", "en"]),
                        "utf8",
                    );
                    fs.rmSync(shellFolder, { recursive: true, force: true });
                },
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
        },
    );

    let translation = "";
    let textPageId = "";
    await step("Make a book from the installed shell", async () => {
        translation = await makeBookFromSourceBookWithItsButton(
            page,
            installedCollection!.id,
            Path.join(installedFolder, shellBookName),
        );
        expect(
            Path.resolve(Path.dirname(translation)).toLowerCase(),
            "The new book should be in the editable collection",
        ).toBe(Path.resolve(bloomApp.collectionDir).toLowerCase());
        expect(
            readMeta(translation).bookInstanceId,
            "The new book should be a book of its own",
        ).not.toBe(
            readMeta(Path.join(installedFolder, shellBookName)).bookInstanceId,
        );
        const contentPages = await getContentPages(page);
        expect(
            contentPages.length,
            "The new book should have the shell's text page",
        ).toBe(1);
        textPageId = contentPages[0].id;
        await goToPage(page, textPageId);
    });

    await step(
        "The text page offers the shell's English as the source, and its French box is empty",
        async () => {
            const shown = await getShownBoxes(page, kTextGroup);
            expect(
                shown.find((box) => box.lang === "fr"),
                "The text page should show an empty French box to translate into",
            ).toEqual({ lang: "fr", text: "" });
            const bubble = await getSourceBubble(page, kTextGroup, "fr");
            expect(
                bubble.shown,
                "The French box should show a source bubble",
            ).toBe(true);
            expect(
                bubble.texts,
                "The source bubble should offer the shell's English text",
            ).toContainEqual({ lang: "en", text: kShellText });
        },
    );

    await step(
        "The translation is typed in French and saved beside the shell's English",
        async () => {
            await typeInGroup(page, kTextGroup, "fr", kFrenchText);
            // Leave the text page (back to the cover) so Bloom saves what was typed.
            await goToPage(page, (await getPages(page))[0].id);
            await expect
                .poll(
                    () =>
                        readSavedTextBoxTexts(
                            page,
                            translation,
                            textPageId,
                            kTextGroup,
                        ),
                    {
                        timeout: slowed(30000),
                        message:
                            "The saved book should hold the French translation beside the shell's English",
                    },
                )
                .toMatchObject({ fr: kFrenchText, en: kShellText });
        },
    );
});
