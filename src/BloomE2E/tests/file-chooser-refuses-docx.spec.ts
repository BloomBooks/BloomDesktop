// A file chooser takes only the kind of file it asks for, even when a person types or pastes the
// path of another kind into its "File name:" box (Test Case ID 763, BL-12929). Windows' Open dialog
// lists only the files its filter allows, but it accepts any path typed into the box; a user once
// got a .docx read as a .bloomCollection file that way. Bloom's BloomOpenFileDialog checks the
// chosen path against the filter again when Open is pressed (its FileOk handler), and keeps the
// dialog open when the path fails.
//
// So each test opens one of Bloom's real choosers, with nothing armed through
// e2e/nextFileToChoose, types a .docx path into its "File name:" box over UI Automation
// (helpers/nativeDialogs.ts tryFileInOpenDialog), presses Open, and checks that the dialog stayed
// open and that Bloom took nothing from it. Where the chooser is in a book, the test then types a
// file of the right kind into the same dialog and presses Open, which proves that the press works
// and that Bloom does take what the dialog gives it.
//
// The choosers are those the case walks through that Bloom's own code reaches: the collection
// chooser's "Browse on this computer" (where the .docx was read as a collection), the Talking Book
// tool's Import Recording, and the Music tool's Choose. The other choosers that the case names go
// through the same BloomOpenFileDialog, so they share its check.
//
// The Open dialog takes the foreground, so these run only where Bloom may take it: on CI, or with
// BLOOM_E2E_DONT_DISTURB=0.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { getUiString } from "../helpers/api";
import {
    clickInGroup,
    getContentPages,
    goToPage,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    getOpenCollectionName,
    openCollectionChooser,
} from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getMusicToolState,
    makeMusicBook,
    openMusicTool,
    writeLongSongs,
} from "../helpers/music";
import {
    getForegroundWindow,
    tryFileInOpenDialog,
} from "../helpers/nativeDialogs";
import { realClick } from "../helpers/realClick";
import {
    openAdvancedSection,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
    setRecordingMode,
} from "../helpers/talkingBook";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "chooser-refuses-docx",
        languages: ["en"],
        // Import Recording and the Music tool need a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kDialogTimeoutMs = slowed(60000);

/**
 * A file that no chooser of Bloom's asks for. Only its name matters to a dialog's filter, so its
 * content need not be a real Word document.
 */
function writeDocx(folder: string): string {
    fs.mkdirSync(folder, { recursive: true });
    const path = Path.join(folder, "Meeting notes.docx");
    fs.writeFileSync(path, "Not a collection, a recording or a song.");
    return path;
}

/**
 * Start `click`, which opens a chooser that asks Bloom over `endpoint`, type `docx` into the Open
 * dialog that shows, and then `thenChoose` (or Cancel). Returns what the dialog did with the .docx
 * and Bloom's answer to the endpoint, which it gives once the dialog has closed.
 */
async function tryDocxInChooser(
    page: Page,
    bloomPid: number,
    endpoint: string,
    click: () => Promise<void>,
    docx: string,
    thenChoose?: string,
): Promise<{ result: string; title: string; answer: Response }> {
    const foregroundBefore = await getForegroundWindow();
    const answered = page.waitForResponse(
        (response) => new URL(response.url()).pathname.endsWith(`/${endpoint}`),
        { timeout: kDialogTimeoutMs * 2 },
    );
    await click();
    const { result, title } = await tryFileInOpenDialog(
        bloomPid,
        docx,
        kDialogTimeoutMs,
        thenChoose,
        foregroundBefore,
    );
    return { result, title, answer: await answered };
}

test.describe("a file chooser refuses a .docx typed into it [Test Case ID 763]", () => {
    test.skip(
        launchWithDontDisturb(),
        "The Open dialog takes the foreground, so this runs only where Bloom may take the " +
            "foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );

    test("the collection chooser's Browse does not open a .docx as a collection", async ({
        bloomApp,
    }, testInfo) => {
        test.setTimeout(slowed(240000));
        const page = bloomApp.page;
        const docx = writeDocx(testInfo.outputPath("documents"));
        const collectionBefore = await getOpenCollectionName(page);
        expect(collectionBefore).toBe("chooser-refuses-docx");

        await openCollectionChooser(page);
        const browseButton = page.getByRole("dialog").getByRole("button", {
            name: await getUiString(
                page,
                "OpenCreateNewCollectionsDialog.BrowseOnThisComputer",
                "Browse on this computer",
            ),
            exact: true,
        });
        const { result, title } = await tryDocxInChooser(
            page,
            bloomApp.bloomPid,
            "workspace/browseForCollection",
            () => realClick(browseButton),
            docx,
        );
        expect(
            result,
            `The "${title}" dialog closed when Open was pressed with ${docx}, so Bloom took a .docx as a collection.`,
        ).toBe("refused");

        // Bloom shows the dialog once the browse request has been answered, and goes on to open
        // whatever it returns; Cancel returns nothing. So Bloom is still on its collection, and the
        // chooser is still open, as a person who cancelled would find it.
        expect(
            page.isClosed(),
            "Bloom left its collection after the .docx was refused.",
        ).toBe(false);
        await expect(
            page.getByRole("dialog"),
            "The collection chooser should still be open after the file dialog was cancelled.",
        ).toBeVisible({ timeout: slowed(30000) });
        expect(
            await getOpenCollectionName(page),
            "Bloom should still have its own collection open.",
        ).toBe(collectionBefore);

        // Close the chooser, as a person does, so that the next test finds the workspace free.
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("Import Recording and the Music tool take only sound files", async ({
        bloomApp,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(400000));
        const page = bloomApp.page;
        const docx = writeDocx(testInfo.outputPath("documents"));
        const [song] = writeLongSongs(testInfo.outputPath("songs"), [
            "tc763-song.mp3",
        ]);
        const recording = Path.resolve(sampleNarrationFile);

        const book = await step("Make a book with a text page", () =>
            makeMusicBook(page, "Chooser Refuses Docx", 1),
        );
        if (!book) throw new Error("The book was never made.");
        const audioFolder = Path.join(book.bookFolder, "audio");
        const audioFiles = () =>
            fs.existsSync(audioFolder) ? fs.readdirSync(audioFolder) : [];
        const [contentPage] = await getContentPages(page);
        await goToPage(page, contentPage.id);
        await typeInGroup(
            page,
            ".bloom-translationGroup",
            "en",
            "This sentence gets its recording from a file.",
        );

        await step(
            "Import Recording: a .docx is refused, then a recording is taken",
            async () => {
                await openToolboxWithTalkingBook(page);
                await clickInGroup(page, ".bloom-translationGroup", "en");
                await setRecordingMode(page, "By Whole Text Box");
                await openAdvancedSection(page);
                const importButton = toolboxFrame(page).locator(
                    "#import-recording-button",
                );
                await expect(importButton).toBeEnabled({
                    timeout: slowed(30000),
                });
                const before = audioFiles();
                const { result, title, answer } = await tryDocxInChooser(
                    page,
                    bloomApp.bloomPid,
                    "fileIO/chooseFile",
                    () => importButton.click(),
                    docx,
                    recording,
                );
                expect(
                    result,
                    `The "${title}" dialog closed when Open was pressed with ${docx}, so Import Recording took a .docx.`,
                ).toBe("refused");
                // Bloom answers the chooser with the path the dialog gave it, which the tool then
                // copies into the book's audio folder under the text box's id.
                expect(answer.ok()).toBe(true);
                expect(
                    Path.resolve(await answer.text()).toLowerCase(),
                    "The chooser should have given Bloom the recording, not the .docx.",
                ).toBe(recording.toLowerCase());
                await expect
                    .poll(() => audioFiles().length, {
                        timeout: slowed(60000),
                        message:
                            "Bloom never copied the recording chosen after the .docx was refused.",
                    })
                    .toBe(before.length + 1);
                const [copied] = audioFiles().filter(
                    (f) => !before.includes(f),
                );
                expect(copied).toMatch(/\.mp3$/i);
                await expect
                    .poll(
                        () => {
                            try {
                                return fs
                                    .readFileSync(
                                        Path.join(audioFolder, copied),
                                    )
                                    .equals(fs.readFileSync(recording));
                            } catch {
                                return false; // Bloom may still be writing it
                            }
                        },
                        {
                            timeout: slowed(30000),
                            message:
                                "The file Bloom copied into the book should be the recording.",
                        },
                    )
                    .toBe(true);
            },
        );

        await step(
            "Music: a .docx is refused, then a song is taken",
            async () => {
                const before = audioFiles();
                const frame = await openMusicTool(page);
                await frame
                    .locator('.musicBody input[type="radio"][value="newMusic"]')
                    .check();
                const { result, title, answer } = await tryDocxInChooser(
                    page,
                    bloomApp.bloomPid,
                    "music/ui/chooseFile",
                    () => frame.locator(".musicChooseFile").click(),
                    docx,
                    song,
                );
                expect(
                    result,
                    `The "${title}" dialog closed when Open was pressed with ${docx}, so the Music tool took a .docx.`,
                ).toBe("refused");
                expect(answer.ok()).toBe(true);
                // The song typed after the refusal is what Bloom copied into the book and shows.
                await expect
                    .poll(
                        async () => (await getMusicToolState(page)).fileName,
                        {
                            timeout: slowed(30000),
                            message:
                                "The Music tool never showed the song chosen after the .docx was refused.",
                        },
                    )
                    .toBe(Path.parse(song).name);
                expect(audioFiles().sort()).toEqual(
                    [...before, Path.basename(song)].sort(),
                );
            },
        );

        await switchTab(page, "collection");
        expect(
            audioFiles().filter((f) => f.toLowerCase().endsWith(".docx")),
            "No .docx should have reached the book's audio folder.",
        ).toEqual([]);
    });
});
