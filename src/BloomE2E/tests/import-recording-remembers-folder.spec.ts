// The Talking Book tool's Import Recording opens its file chooser in the folder that the last
// recording was imported from (Test Case ID 745, BL-14167, a 6.1 regression). Bloom remembers that
// folder itself, for each chooser by its title (FileIOApi.SelectFileUsingDialog, FilePathMemory),
// and hands it to the Open dialog when it opens it again.
//
// Windows can remember the last folder that a program chose a file in, too, and open there a
// dialog that Bloom gives no folder. So between the two imports the test chooses a file in another
// folder through another of Bloom's choosers: then only Bloom's own memory can send Import
// Recording back to the first folder. The test reads the folder that the dialog opened in from its
// address bar (helpers/nativeDialogs.ts readOpenDialogToolbars).
//
// Under --e2e Bloom does not remember a chooser's folder, so the imports run in a Bloom restarted
// without it (IRelaunchChanges.withoutE2e), on the book that the test made before the restart. The
// Open dialogs are real, and are answered over UI Automation (helpers/nativeDialogs.ts). They take
// the foreground, so this runs only where Bloom may take it: on CI, or with
// BLOOM_E2E_DONT_DISTURB=0.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiPost } from "../helpers/api";
import {
    clickInGroup,
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getForegroundWindow,
    readOpenDialogToolbars,
    tryFileInOpenDialog,
} from "../helpers/nativeDialogs";
import { realClick } from "../helpers/realClick";
import {
    openAdvancedSection,
    openToolboxWithTalkingBook,
    setRecordingMode,
} from "../helpers/talkingBook";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "import-recording-folder",
        languages: ["en"],
        // Import Recording needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kTitle = "Import Recording Folder";
const kDialogTimeoutMs = slowed(60000);

/** Whether one of an Open dialog's toolbar texts is its address bar showing `folder`. */
function showsFolder(toolbarTexts: string[], folder: string): boolean {
    const path = Path.resolve(folder).toLowerCase();
    return toolbarTexts.some((text) =>
        text.trim().toLowerCase().endsWith(path),
    );
}

/**
 * Press Import Recording, answer Bloom's question whether to replace the text box's recording when
 * `replacing`, wait for the Open dialog, and read the texts of its toolbars, which include its
 * address bar. Then choose `recording` in it. Returns those texts and the path that the chooser
 * gave the Talking Book tool.
 */
async function importThroughDialog(
    page: Page,
    bloomPid: number,
    recording: string,
    replacing: boolean,
): Promise<{ toolbarTexts: string[]; chosen: string }> {
    const importButton = toolboxFrame(page).locator("#import-recording-button");
    await expect(
        importButton,
        "Import Recording is disabled. Bloom offers it only in whole-text-box recording mode, and only to a Pro subscription.",
    ).toBeEnabled({ timeout: slowed(30000) });
    const foregroundBefore = await getForegroundWindow();
    const answered: Promise<Response> = page.waitForResponse(
        (response) =>
            new URL(response.url()).pathname.endsWith("/fileIO/chooseFile"),
        { timeout: kDialogTimeoutMs * 3 },
    );
    await importButton.click();
    if (replacing) {
        // Bloom asks before an import replaces a text box's recording (audioRecording.ts).
        const replaceButton = page.getByRole("button", {
            name: "Replace",
            exact: true,
        });
        await expect(
            replaceButton,
            "Import Recording did not ask whether to replace the text box's recording.",
        ).toBeVisible({ timeout: slowed(30000) });
        await replaceButton.click();
    }
    const toolbarTexts = await readOpenDialogToolbars(
        bloomPid,
        kDialogTimeoutMs,
    );
    const { result, title } = await tryFileInOpenDialog(
        bloomPid,
        recording,
        kDialogTimeoutMs,
        undefined,
        foregroundBefore,
    );
    expect(result, `The "${title}" dialog did not take ${recording}.`).toBe(
        "accepted",
    );
    const response = await answered;
    expect(response.ok()).toBe(true);
    return { toolbarTexts, chosen: await response.text() };
}

test.describe("Import Recording opens at the folder of the last recording imported [Test Case ID 745]", () => {
    test.skip(
        launchWithDontDisturb(),
        "The Open dialog takes the foreground, and Bloom runs without --e2e, so this runs only " +
            "where Bloom may take the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );

    test("the second Import Recording opens where the first one chose, after another chooser chose elsewhere", async ({
        bloomApp,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(600000));
        const folderA = testInfo.outputPath("first folder");
        const folderB = testInfo.outputPath("second folder");
        fs.mkdirSync(folderA, { recursive: true });
        fs.mkdirSync(folderB, { recursive: true });
        const recordingA = Path.join(folderA, "first.mp3");
        const recordingB = Path.join(folderB, "second.mp3");
        fs.copyFileSync("fixtures/audio/sample.mp3", recordingA);
        fs.copyFileSync("fixtures/audio/stereo-44100.mp3", recordingB);

        let page = bloomApp.page;
        let bookFolder = "";
        await step(
            "Make a book whose cover has a title to record",
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                await typeInGroup(page, ".bookTitle", "en", kTitle);
                // Leaving the Edit tab saves the title.
                await switchTab(page, "collection");
                bookFolder = await findBookFolder(page, kTitle);
            },
        );

        try {
            await step(
                "Restart Bloom without --e2e, so that it remembers a chooser's folder",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                },
            );

            await step("Import a recording from the first folder", async () => {
                // A Bloom started without --e2e selects no book, so select it as a person does.
                // (helpers/collection.ts clickBookTile waits through an e2e/ endpoint.)
                await realClick(
                    page.locator(
                        `.book-button[data-book-id="${readBookId(bookFolder)}"] .bookButton`,
                    ),
                );
                await switchTab(page, "edit");
                // The Edit tab is still loading the cover when it reports itself active, and
                // without --e2e there is no e2e/isEditingPage to wait on: clickInGroup waits until
                // the cover's title box shows, so the toolbox opens on the loaded page.
                await clickInGroup(page, ".bookTitle", "en");
                await openToolboxWithTalkingBook(page);
                await clickInGroup(page, ".bookTitle", "en");
                await setRecordingMode(page, "By Whole Text Box");
                await openAdvancedSection(page);
                const { chosen } = await importThroughDialog(
                    page,
                    bloomApp.bloomPid,
                    recordingA,
                    false,
                );
                expect(Path.resolve(chosen).toLowerCase()).toBe(
                    recordingA.toLowerCase(),
                );
                // The import ends with the recording in the book's audio folder.
                const audioFolder = Path.join(bookFolder, "audio");
                await expect
                    .poll(
                        () =>
                            fs.existsSync(audioFolder) &&
                            fs
                                .readdirSync(audioFolder)
                                .some((name) => /\.mp3$/i.test(name)),
                        {
                            timeout: slowed(60000),
                            message: `Bloom never copied ${recordingA} into ${audioFolder}.`,
                        },
                    )
                    .toBe(true);
            });

            await step(
                "Choose a file in the second folder through another chooser",
                async () => {
                    const foregroundBefore = await getForegroundWindow();
                    // Any chooser with another title: Bloom keeps a folder for each title, and
                    // Windows keeps one for the program, which this moves to the second folder.
                    const answered = apiPost(
                        bloomApp.httpPort,
                        "fileIO/chooseFile",
                        JSON.stringify({
                            title: "Choose Another Audio File",
                            fileTypes: [
                                { name: "MP3 File", extensions: ["mp3"] },
                            ],
                        }),
                        "application/json",
                    );
                    const { result, title } = await tryFileInOpenDialog(
                        bloomApp.bloomPid,
                        recordingB,
                        kDialogTimeoutMs,
                        undefined,
                        foregroundBefore,
                    );
                    expect(
                        result,
                        `The "${title}" dialog did not take ${recordingB}.`,
                    ).toBe("accepted");
                    expect(
                        Path.resolve((await answered).body).toLowerCase(),
                    ).toBe(recordingB.toLowerCase());
                },
            );

            await step(
                "Import Recording again opens at the first folder",
                async () => {
                    await clickInGroup(page, ".bookTitle", "en");
                    const { toolbarTexts } = await importThroughDialog(
                        page,
                        bloomApp.bloomPid,
                        recordingA,
                        true,
                    );
                    expect(
                        showsFolder(toolbarTexts, folderA),
                        `Import Recording's dialog should have opened at ${folderA}, the folder of the ` +
                            `last recording imported. Its toolbars read: ${JSON.stringify(toolbarTexts)}.`,
                    ).toBe(true);
                },
            );
        } finally {
            // The next test of this worker gets the same Bloom, and expects --e2e.
            await bloomApp.restart(undefined, { withoutE2e: false });
        }
    });
});
