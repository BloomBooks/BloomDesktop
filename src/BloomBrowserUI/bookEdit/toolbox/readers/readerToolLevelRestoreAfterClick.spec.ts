import { beforeEach, describe, expect, it, vi } from "vitest";

// A click on the Leveled Reader's arrows that comes while the tool's saved settings are on their
// way, and the restore that then reads those settings (BL-17486). Saving a level can make Bloom
// save the book and reload the page; the restore after that reload reads settings that were
// requested before the click's save reached Bloom, so they still hold the level before it.

// Every setting that the model sent to Bloom, in order, and Bloom's answers to those that the
// test has not answered yet.
const sentSettings = vi.hoisted(() => [] as string[]);
const heldSaves = vi.hoisted(() => [] as (() => void)[]);

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    get: vi.fn(),
    post: vi.fn(),
    postString: vi.fn(
        (_url: string, setting: string) =>
            new Promise<void>((resolve) => {
                sentSettings.push(setting);
                heldSaves.push(resolve);
            }),
    ),
}));

vi.mock("./readerTools", () => ({
    beginInitializeLeveledReaderTool: vi.fn(() => Promise.resolve()),
    beginInitializeDecodableReaderTool: vi.fn(() => Promise.resolve()),
}));

import { getTheOneReaderToolsModel } from "./readerToolsModel";
import ReadersSynphonyWrapper from "./ReadersSynphonyWrapper";
import { LeveledReaderTool } from "./leveledReader/leveledReaderTool";
import {
    resetToolboxUiStateForTests,
    setSavedToolboxSettingsRequestedAt,
    setToolboxUiMounted,
} from "../toolboxState";

/** Settings with four levels, so levels 2, 3 and 4 are all real choices. */
function makeSynphonyWithFourLevels(): ReadersSynphonyWrapper {
    const settings: any = {
        letters: "a b c d e f g h i j k l m n o p q r s t u v w x y z",
        moreWords: "cat sat bob fig",
        stages: [],
        levels: [1, 2, 3, 4].map(() => ({
            maxWordsPerSentence: 5,
            maxWordsPerPage: 10,
            maxWordsPerBook: 100,
            maxUniqueWordsPerBook: "",
            thingsToRemember: [""],
        })),
    };
    const synphony = new ReadersSynphonyWrapper();
    synphony.loadSettings(settings);
    return synphony;
}

/** Bloom answers every save that is still waiting. */
async function answerHeldSaves(): Promise<void> {
    for (const answer of heldSaves.splice(0)) answer();
    // Let the model see the answers.
    await Promise.resolve();
    await Promise.resolve();
}

/** The leveled-reader level of the last save that the model sent to Bloom. */
function lastSavedLevel(): string | undefined {
    const levelSaves = sentSettings.filter((s) =>
        s.startsWith("state\tleveledReader\t"),
    );
    return levelSaves[levelSaves.length - 1]?.split("\t")[2];
}

describe("restoring the Leveled Reader's level after a click on its arrows", () => {
    beforeEach(() => {
        sentSettings.length = 0;
        heldSaves.length = 0;
        resetToolboxUiStateForTests();
        setToolboxUiMounted(true);
        const model = getTheOneReaderToolsModel();
        model.clearForTest();
        model.setSynphony(makeSynphonyWithFourLevels());
        model.setLevelNumber(2, true);
    });

    it("keeps the level clicked to while the settings were on their way", async () => {
        const model = getTheOneReaderToolsModel();
        setSavedToolboxSettingsRequestedAt(performance.now());
        model.incrementLevel();
        // sanity check: the click moved the level and its save is waiting for Bloom
        expect(model.levelNumber).toBe(3);
        expect(lastSavedLevel()).toBe("3");

        await new LeveledReaderTool().beginRestoreSettings({
            leveledReaderState: "2",
        });

        expect(model.levelNumber).toBe(3);
    });

    it("keeps it when Bloom stored the click's level after the settings were requested", async () => {
        const model = getTheOneReaderToolsModel();
        setSavedToolboxSettingsRequestedAt(performance.now());
        model.incrementLevel();
        await answerHeldSaves();

        await new LeveledReaderTool().beginRestoreSettings({
            leveledReaderState: "2",
        });

        expect(model.levelNumber).toBe(3);
        // and what the tool saves next is the level the user chose, not the old one
        model.saveState();
        expect(lastSavedLevel()).toBe("3");
    });

    it("applies the settings when they were requested after Bloom stored the click's level", async () => {
        const model = getTheOneReaderToolsModel();
        model.incrementLevel();
        await answerHeldSaves();
        setSavedToolboxSettingsRequestedAt(performance.now());

        await new LeveledReaderTool().beginRestoreSettings({
            leveledReaderState: "4",
        });

        expect(model.levelNumber).toBe(4);
    });
});
