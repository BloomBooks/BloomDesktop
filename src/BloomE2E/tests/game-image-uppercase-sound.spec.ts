// A sound file whose name has upper case letters, chosen for a picture on a game page, stays in
// the book [Test Case ID 767].
//
// On a "Drag Images to Targets" page, the first draggable picture gets the sound "Sample3.mp3"
// through its "..." menu (the sound row, then "Choose..."). Bloom copies the file into the book's
// audio folder and the picture names it in data-sound. When the book is opened again, Bloom brings
// it up to date (Book.EnsureUpToDate), which deletes every audio file that the book does not refer
// to (BookStorage.CleanupUnusedAudioFiles). Before BL-14429 was fixed, that cleanup compared the
// lower-cased names of the files on disk with the names as the book has them, so it deleted
// "Sample3.mp3" although the picture still played it. The test checks that the file is still in the
// audio folder, under the name it was chosen with, after the book is opened again, and that the
// picture's menu still names the sound.
//
// The manual case reopens the book by restarting Bloom; editing another book and coming back runs
// the same cleanup. It looks at the audio folder in File Explorer; the test reads the folder.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { clickBookTile, readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseDraggableItemSoundFile,
    getDraggableItemSound,
    goToGamePage,
    makeBookWithGamePage,
    readDraggableItemSoundMenu,
    selectFirstDraggableItem,
} from "../helpers/games";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "game-image-uppercase-sound",
        languages: ["en"],
        // Games need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const SAMPLE_SOUND = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "audio",
    "sample.mp3",
);

/** The sound file's name, with an upper case letter, as the manual case has it. */
const SOUND_FILE = "Sample3.mp3";
const SOUND_LABEL = "Sample3";

/** The names of the files in the book's audio folder, as the file system has them. */
function audioFolderFiles(bookFolder: string): string[] {
    const folder = Path.join(bookFolder, "audio");
    return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
}

test("keeps a game picture's sound file whose name has upper case letters when the book is opened again [Test Case ID 767]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));

    const soundFolder = test.info().outputPath("sounds");
    fs.mkdirSync(soundFolder, { recursive: true });
    const soundPath = Path.join(soundFolder, SOUND_FILE);
    fs.copyFileSync(SAMPLE_SOUND, soundPath);

    // The book keeps the folder Bloom made for it: it gets no title, and Bloom renames a book's
    // folder only after its title.
    const book = await makeBookWithGamePage(page, "Drag Images to Targets");
    const bookId = readBookId(book.bookFolder);

    let draggableId = "";
    await test.step("choose Sample3.mp3 as the first picture's sound", async () => {
        draggableId = await selectFirstDraggableItem(page);
        expect(
            await getDraggableItemSound(page, draggableId),
            "The picture from the template already had a sound.",
        ).toBe("none");
        await chooseDraggableItemSoundFile(page, draggableId, soundPath);
        expect(
            audioFolderFiles(book.bookFolder),
            `Bloom did not copy ${SOUND_FILE} into the book's audio folder under that name.`,
        ).toContain(SOUND_FILE);
    });

    await test.step("the picture's menu names the sound, and marks it in the sound row's submenu", async () => {
        await selectFirstDraggableItem(page);
        expect(await readDraggableItemSoundMenu(page)).toEqual({
            row: SOUND_LABEL,
            current: SOUND_LABEL,
        });
    });

    await test.step("edit another book, then come back to the first one", async () => {
        // makeBookFromTemplate leaves this book for the Collections tab, then edits the new book.
        const otherBookFolder = await makeBookFromTemplate(page, "Basic Book");
        expect(otherBookFolder).not.toBe(book.bookFolder);
        await switchTab(page, "collection");
        await clickBookTile(page, bookId);
        await switchTab(page, "edit");
        await goToGamePage(page, book.gamePageId);
    });

    await test.step("Sample3.mp3 is still in the audio folder, and the picture still plays it", async () => {
        expect(
            audioFolderFiles(book.bookFolder),
            `Opening the book again deleted ${SOUND_FILE} from its audio folder, although the picture plays it.`,
        ).toContain(SOUND_FILE);
        expect(await getDraggableItemSound(page, draggableId)).toBe(SOUND_FILE);
        await selectFirstDraggableItem(page);
        expect(await readDraggableItemSoundMenu(page)).toEqual({
            row: SOUND_LABEL,
            current: SOUND_LABEL,
        });
    });
});
