// A Bloom Pack of Shell Books carries a collection's books to another computer. The test makes two
// books, each with text and a picture, makes a Bloom Pack of Shell Books of their collection, and
// installs the pack by opening it with Bloom, as a person does. The pack's collection must then be
// in the installed-collections folder (AppData\Local\SIL\Bloom\Collections), with every file of the
// pack as the pack holds it; after a restart Bloom must list it under Sources For New Books with
// both books; and a derivative made from each book must have the book's text and picture.
//
// Automates the manual test "Install Shell Book BloomPack" (Test Case ID 602).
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
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import {
    makeBasicBookWithText,
    makeBookFromBookInCollection,
} from "../helpers/bookMaking";
import { installBloomPack } from "../helpers/bloomPackInstall";
import { readZip } from "../helpers/bulkBloomPub";
import {
    chooseFromCollectionMenu,
    type IBookInfo,
    type ICollectionInfo,
} from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import { chooseImageFile, getImagePlacement } from "../helpers/images";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "shell-book-pack", languages: ["en"] },
});

/** The collection menu's Make Bloom Pack of Shell Books, by its test id (its localization id). */
const kMakeShellBloomPack = "CollectionTab.MakeBloomPackOfShellBooks";

/** The titles of the books that the pack carries. Each book's text page says its title and a period. */
const kTitles = ["Shell book one", "Shell book two"];

/** A picture of the suite's fixtures, which goes on each book's cover. */
const kBird = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

/** One book of the collection that the pack is made from. */
interface IShellBook {
    title: string;
    folder: string;
    /** The file name of the picture on its cover. */
    picture: string;
    bookInstanceId: string;
}

/** The book's meta.json in `folder`. */
function readMeta(folder: string): {
    bookInstanceId: string;
    title?: string;
} {
    return JSON.parse(fs.readFileSync(Path.join(folder, "meta.json"), "utf8"));
}

/** The book's HTML file in `folder`: the .htm file that has the folder's name. */
function readBookHtml(folder: string): string {
    return fs.readFileSync(
        Path.join(folder, `${Path.basename(folder)}.htm`),
        "utf8",
    );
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

test("a Bloom Pack of Shell Books installs into the installed collections, shows under Sources For New Books, and its books make derivatives [Test Case ID 602]", async ({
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

    const books: IShellBook[] = [];
    await step("Make two books, each with text and a picture", async () => {
        for (const title of kTitles) {
            const folder = await makeBasicBookWithText(page, title);
            await chooseImageFile(page, kBird);
            const picture = (await getImagePlacement(page)).fileName;
            await switchTab(page, "collection");
            expect(
                fs.existsSync(Path.join(folder, picture)),
                `Sanity check: "${title}" should hold its picture ${picture}`,
            ).toBe(true);
            expect(
                readBookHtml(folder),
                `Sanity check: "${title}" should hold its text`,
            ).toContain(`${title}.`);
            books.push({
                title,
                folder,
                picture,
                bookInstanceId: readMeta(folder).bookInstanceId,
            });
        }
    });

    const packPath = testInfo.outputPath("Shell books.BloomPack");
    const pack = new Map<string, Buffer>();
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
            expect(
                fs.existsSync(packPath),
                `Bloom should have written ${packPath}`,
            ).toBe(true);
            for (const entry of readZip(fs.readFileSync(packPath)))
                pack.set(entry.name, entry.content);
            // A Bloom Pack of a collection holds the collection's folder, with its books inside.
            for (const book of books) {
                const bookName = Path.basename(book.folder);
                for (const file of [
                    `${bookName}.htm`,
                    "meta.json",
                    book.picture,
                ])
                    expect(
                        pack.has(`${collectionName}/${bookName}/${file}`),
                        `The Bloom Pack should hold ${file} of "${book.title}"; it holds ${[...pack.keys()].join(", ")}`,
                    ).toBe(true);
            }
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
            fs.existsSync(installedFolder),
            `Installing should have put the pack's collection in ${installedCollections}`,
        ).toBe(true);
        // Every file of the pack is in the installed collection, as the pack holds it.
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
        "After a restart, Bloom lists the installed collection and both its books under Sources For New Books",
        async () => {
            page = await bloomApp.restart(undefined, {
                environment: profile.environment,
            });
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
                listed.map((b) => Path.basename(b.folderPath)).sort(),
                "The installed collection should offer both books",
            ).toEqual(books.map((b) => Path.basename(b.folder)).sort());
        },
    );

    for (const book of books) {
        await step(
            `A derivative of "${book.title}" has its text and picture`,
            async () => {
                const source = Path.join(
                    installedFolder,
                    Path.basename(book.folder),
                );
                expect(
                    Path.resolve(Path.dirname(source)).toLowerCase(),
                    "Sanity check: the book should be in the installed collection that Bloom lists",
                ).toBe(Path.resolve(installedCollection!.id).toLowerCase());
                const derivative = await makeBookFromBookInCollection(
                    page,
                    source,
                );
                expect(
                    Path.resolve(Path.dirname(derivative)).toLowerCase(),
                    "The derivative should be in the editable collection",
                ).toBe(Path.resolve(bloomApp.collectionDir).toLowerCase());
                expect(
                    readMeta(derivative).bookInstanceId,
                    "The derivative should be a book of its own",
                ).not.toBe(book.bookInstanceId);
                expect(
                    readBookHtml(derivative),
                    "The derivative should have the book's text",
                ).toContain(`${book.title}.`);
                expect(
                    fs.readFileSync(Path.join(derivative, book.picture)),
                    "The derivative should have the book's picture as it is",
                ).toEqual(
                    fs.readFileSync(Path.join(book.folder, book.picture)),
                );
                await switchTab(page, "collection");
            },
        );
    }
});
