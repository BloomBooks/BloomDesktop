// A Reader Template Bloom Pack carries a collection's reader settings to another computer. One
// collection is set up with decodable stages defined by allowed-word lists, three levels and a
// sample text, and Bloom makes a Reader Template Bloom Pack of it. Then everything that making the
// pack left on the computer is cleaned away, the pack is installed by opening it with Bloom, as a
// person does, and Bloom opens the collection again. A new book's Decodable Reader and Leveled
// Reader then see the pack's settings: its stages and their allowed words, its levels, and the
// sample words of its sample text.
//
// Automates the manual test "RTB Reader Settings Transfer" (Test Case ID 435).
//
// Bloom keeps installed collections and the reader settings that a pack brings in its per-user
// data, so the pack is installed with USERPROFILE moved to a folder of the test's, whose per-user
// data starts empty, as on a computer that never made the pack, and the collection is reopened
// with the same folder. The person's own per-user data is never read or changed.
//
// Making the pack ends in Windows' own Save As dialog, which Windows brings to the front whatever
// --dont-disturb says, and Bloom then shows the pack in File Explorer, so this test runs only where
// Bloom may take the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0. See "Collection menu
// commands open Notepad and File Explorer" in AUTOMATION-DEBT.md.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { installBloomPack } from "../helpers/bloomPackInstall";
import { chooseFromCollectionMenu } from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    acceptReaderSetup,
    changeSavedReaderSettings,
    getSavedReaderSettings,
    openDecodableStagesSetup,
    setSampleTexts,
    type IReaderSettings,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    getDecodableStageWords,
    getReaderPhaseCount,
    makeBasicBookWithReaderTool,
    setReaderPhase,
} from "../helpers/readerTools";
import { enableToolForBook } from "../helpers/toolbox";
import { waitForEditablePage } from "../helpers/bookMaking";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "reader-template-pack", languages: ["en"] },
});

/** The collection menu's Make Reader Template Bloom Pack, by its test id (its localization id). */
const kMakeReaderTemplateBloomPack =
    "CollectionTab.AddMakeReaderTemplateBloomPackToolStripMenuItem";

/** The allowed-word lists of the two stages, by file name, as the Allowed Words folder holds them. */
const kAllowedWords: { [file: string]: string[] } = {
    "Stage 1 words.txt": ["cat", "mat", "sat"],
    "Stage 2 words.txt": ["dog", "fog", "log"],
};

/**
 * The sample text. Of its words, only "rare", "ear" and "era" use nothing but stage 1's letters
 * (a, e and r), so those, with stage 1's sight words "the" and "of", are the words that the
 * Decodable Reader lists at stage 1 once the stages are defined by letters.
 */
const kSampleText = "The rare ear. An era of zebras.";
const kStage1SampleWords = ["ear", "era", "of", "rare", "the"];

/** The reader settings of the collection that the pack is made from. */
function makerSettings(settings: IReaderSettings): void {
    settings.letters =
        "a b c ch d e f g h i j k l m n ng o p q r s sh t th u v w x y z";
    settings.moreWords = "";
    settings.useAllowedWords = 1;
    settings.stages = [
        {
            name: "1",
            letters: "a e r",
            sightWords: "the of",
            allowedWordsFile: "Stage 1 words.txt",
        },
        {
            name: "2",
            letters: "i o",
            sightWords: "is you",
            allowedWordsFile: "Stage 2 words.txt",
        },
    ];
    // Three levels, told apart by their longest sentence.
    settings.levels = (settings.levels ?? [])
        .slice(0, 3)
        .map((level, index) => ({
            ...level,
            maxWordsPerSentence: 3 * (index + 1),
        }));
}

/** The parts of the reader settings that the pack must carry, to compare two collections'. */
function settingsThatTravel(settings: IReaderSettings) {
    return {
        letters: settings.letters,
        useAllowedWords: settings.useAllowedWords,
        stages: settings.stages.map((stage) => ({
            letters: stage.letters,
            sightWords: stage.sightWords,
            allowedWordsFile: stage.allowedWordsFile,
        })),
        levels: (settings.levels ?? []).map(
            (level) => level.maxWordsPerSentence,
        ),
    };
}

/**
 * Delete what reader settings, and making the pack, leave in the collection's own folder. Call it
 * while Bloom is closed (inside bloomApp.restart's callback).
 */
function removeResidue(collectionDir: string): void {
    for (const name of [
        "ReaderToolsSettings-en.json",
        "ReaderToolsWords-en.json",
        "Allowed Words",
        "Sample Texts",
    ])
        fs.rmSync(Path.join(collectionDir, name), {
            recursive: true,
            force: true,
        });
}

/**
 * Wait until the Decodable Reader lists exactly these words for the stage it shows, in any order.
 * With `soft`, a failure is recorded and the test goes on, so that one run reports each part of
 * the pack that did not arrive.
 */
async function expectStageWords(
    page: Page,
    words: string[],
    message: string,
    soft = false,
): Promise<void> {
    await expect
        .configure({ soft })
        .poll(async () => (await getDecodableStageWords(page)).sort(), {
            timeout: slowed(30000),
            message,
        })
        .toEqual([...words].sort());
}

test("a Reader Template Bloom Pack brings its stages, allowed words, levels and sample words to a new reader book [Test Case ID 435]", async ({
    bloomApp,
}, testInfo) => {
    test.skip(
        launchWithDontDisturb(),
        "Windows gives Bloom's Save As dialog the foreground whatever --dont-disturb says; run with BLOOM_E2E_DONT_DISTURB=0, as CI does.",
    );
    const collectionDir = bloomApp.collectionDir;
    const packPath = testInfo.outputPath("Reader templates.BloomPack");
    let made: ReturnType<typeof settingsThatTravel> | undefined;
    // When Bloom opens a collection, it copies into it the reader settings that its per-user data
    // holds for the collection's language, so the computer that makes the pack has per-user data of
    // the test's too, and starts with none.
    let page = await bloomApp.restart(() => removeResidue(collectionDir), {
        environment: makeDownloadProfile(testInfo.outputPath("maker-profile"))
            .environment,
    });

    await test.step("set up the collection that the pack is made from", async () => {
        const allowedWords = Path.join(collectionDir, "Allowed Words");
        fs.mkdirSync(allowedWords, { recursive: true });
        for (const [file, words] of Object.entries(kAllowedWords))
            fs.writeFileSync(Path.join(allowedWords, file), words.join(" "));
        await makeBasicBookWithReaderTool(page, "decodableReader");
        // Stages defined by letters first, so that the tool reads the sample text.
        await changeSavedReaderSettings(page, (settings) => {
            makerSettings(settings);
            settings.useAllowedWords = 0;
        });
        setSampleTexts(collectionDir, { "Sample story.txt": kSampleText });
        // The toolbox reads the settings and the sample texts when the Edit tab comes up.
        await switchTab(page, "collection");
        await switchTab(page, "edit");
        await waitForEditablePage(page);
        await expandReaderTool(page, "decodableReader");
        await expectStageWords(
            page,
            kStage1SampleWords,
            "Setup: at stage 1, the Decodable Reader should list the sample text's words that use only stage 1's letters.",
        );
        // Having read the sample text, the Decodable Reader saves its words in
        // ReaderToolsWords-en.json, beside the collection's settings, and that file is what the
        // pack carries of them.
        await changeSavedReaderSettings(page, makerSettings);
        made = settingsThatTravel(await getSavedReaderSettings(page));
        expect(
            made.stages.length,
            "Setup: the collection should have the two stages",
        ).toBe(2);
        expect(
            made.levels,
            "Setup: the collection should have the three levels",
        ).toEqual([3, 6, 9]);
    });

    await test.step("make the Reader Template Bloom Pack", async () => {
        await switchTab(page, "collection");
        const foregroundBefore = await getForegroundWindow();
        const answered = page.waitForResponse(
            (response) =>
                response.request().method() === "POST" &&
                new URL(response.url()).pathname.endsWith(
                    "/collections/makeBloompack",
                ),
            { timeout: slowed(180000) },
        );
        await chooseFromCollectionMenu(page, [kMakeReaderTemplateBloomPack]);
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("checkbox").check();
        const save = dialog.locator("#saveButton");
        await expect(save).toBeEnabled({ timeout: slowed(30000) });
        await save.click();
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
    });

    const profile = makeDownloadProfile(
        testInfo.outputPath("receiving-profile"),
    );
    await test.step("install the pack on a computer that never made it", async () => {
        const installed = await installBloomPack(packPath, profile.environment);
        expect(
            installed.message,
            "The Bloom Pack Installation box should say that the collection is ready",
        ).toContain("ready to use");
        expect(
            fs.existsSync(
                Path.join(
                    profile.environment.USERPROFILE,
                    "AppData",
                    "Local",
                    "SIL",
                    "Bloom",
                    "Collections",
                    Path.basename(collectionDir),
                ),
            ),
            "Installing should have put the pack's collection among the installed collections",
        ).toBe(true);
    });

    let book = "";
    await test.step("clean the collection of what making the pack left, and make a new reader book", async () => {
        page = await bloomApp.restart(() => removeResidue(collectionDir), {
            environment: profile.environment,
        });
        book = await makeBasicBookWithReaderTool(page, "decodableReader");
    });

    await test.step("the new book's readers have the pack's stages and levels", async () => {
        expect(
            settingsThatTravel(await getSavedReaderSettings(page)),
            "The collection should have the reader settings that the pack brought",
        ).toEqual(made);
        expect(
            await getReaderPhaseCount(page, "decodableReader"),
            "The Decodable Reader should offer the pack's two stages",
        ).toBe(2);
        await enableToolForBook(page, book, "leveledReader");
        await expandReaderTool(page, "leveledReader");
        expect(
            await getReaderPhaseCount(page, "leveledReader"),
            "The Leveled Reader should offer the pack's three levels",
        ).toBe(3);
    });

    await test.step("the Decodable Reader lists the allowed words that the pack brought", async () => {
        await setReaderPhase(page, "decodableReader", 1);
        await expectStageWords(
            page,
            kAllowedWords["Stage 1 words.txt"],
            "At stage 1, the Decodable Reader should list the words of the pack's allowed-word list for stage 1.",
            true,
        );
    });

    await test.step("the Decodable Reader lists the sample words that the pack brought", async () => {
        await changeSavedReaderSettings(page, (settings) => {
            settings.useAllowedWords = 0;
        });
        // The tool reads the sample texts again when its setup dialog closes.
        await openDecodableStagesSetup(page);
        await acceptReaderSetup(page);
        await setReaderPhase(page, "decodableReader", 1);
        await expectStageWords(
            page,
            kStage1SampleWords,
            "With stages defined by letters, at stage 1 the Decodable Reader should list the words of the pack's sample text that use only stage 1's letters.",
            true,
        );
    });
});
