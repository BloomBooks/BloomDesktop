/// <reference path="./ReadersSynphonyWrapper.ts" />
/// <reference path="./libSynphony/jquery.text-markup.d.ts" />
/// <reference path="./jquery.div-columns.ts" />
/// <reference path="../../../typings/jqueryui/jqueryui.d.ts" />
/// <reference path="../../js/editableDivUtils.ts" />
/// <reference path="./directoryWatcher.ts" />
/// <reference path="../../../lib/localizationManager/localizationManager.ts" />
/// <reference path="readerTools.ts" />
import $ from "jquery";
import { DirectoryWatcher } from "./directoryWatcher";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import "./libSynphony/jquery.text-markup";
import { visibleTextOfHtmlString } from "./libSynphony/jquery.text-markup";
import "./jquery.div-columns";
import { ReaderStage, ReaderLevel } from "./ReaderSettings";
import * as _ from "underscore";
import {
    theOneLanguageDataInstance,
    theOneLibSynphony,
} from "./libSynphony/synphony_lib";
import ReadersSynphonyWrapper from "./ReadersSynphonyWrapper";
import {
    clearWordCache,
    DataGPC,
    DataWord,
    TextFragment,
} from "./libSynphony/bloomSynphonyExtensions";
import axios from "axios";
import {
    get,
    getWithConfig,
    post,
    postData,
    postString,
} from "../../../utils/bloomApi";
import { EditableDivUtils } from "../../js/editableDivUtils";
import {
    mapReaderText,
    theOneReaderHighlightManager,
} from "./readerHighlights";
import {
    allPromiseSettled,
    setTimeoutPromise,
} from "../../../utils/asyncUtils";
import { applyBookReaderStateToPage } from "./bookReaderKinds";
import { isToolboxUiMounted } from "../toolboxState";

const SortType = {
    alphabetic: "alphabetic",
    byLength: "byLength",
    byFrequency: "byFrequency",
};

export const MarkupType = {
    None: 0,
    Leveled: 1,
    Decodable: 2,
};

export class DRTState {
    public stage: number = 1;
    public level: number = 1;
}

/**
 * The sample-text file types Bloom can actually read. Single source of truth: the setup dialog
 * asks for this (through the toolbox bundle) rather than keeping its own copy, so what the dialog
 * lists cannot drift from what Bloom loads.
 */
export const kReadableSampleTextFileExtensions = ["txt", "js", "json"];

/**
 * Gets a file's extension, lowercased, or undefined when it has none. Only the file name is
 * considered: a dot in a folder name (say C:\My.Books\wordlist) is not a file type, and treating
 * it as one would make a file with no extension look like it had an unreadable one.
 */
export function getFileExtension(path: string): string | undefined {
    const fileName = path.split(/[\\/]/).pop() ?? "";
    const lastDot = fileName.lastIndexOf(".");
    if (lastDot === -1) return undefined;
    return fileName.slice(lastDot + 1).toLowerCase();
}

/**
 * Whether this sample-text file has a type Bloom knows how to read. It looks only at the
 * extension; it does not check that the file exists or can actually be opened. Compared without
 * regard to case, so a file named .TXT counts just as .txt does.
 */
export function isValidSampleTextFileType(path: string): boolean {
    const extension = getFileExtension(path);
    return (
        extension !== undefined &&
        kReadableSampleTextFileExtensions.includes(extension)
    );
}

/** A stage or level asked for before the Synphony settings were there to judge it. */
interface IPhaseRequest {
    value: number;
    skipSave: boolean | undefined;
}

export class ReaderToolsModel {
    public stageNumber: number = 1;
    public levelNumber: number = 1;
    // Has anything told this model which stage or level to show? False only while it is
    // still sitting on the defaults above. restoreState() uses it to tell a model that
    // nobody has told anything from one that is already showing a real choice; see there.
    private hasBeenGivenAPhase = false;
    // A stage or level someone asked for before the Synphony settings arrived, waiting
    // for setSynphony() to apply it. See setStageNumber().
    //
    // A request can outlive the book it was made for. Only the reader tool that is running
    // discards one (forgetStageAwaitingSynphony / forgetLevelAwaitingSynphony, called from
    // each tool's beginRestoreSettings), so opening a second book with the OTHER reader tool,
    // or with Talking Book, leaves the first book's request pending and setSynphony() then
    // applies it to the second book.
    //
    // We know about it and have left it. Stages and levels are defined per collection, so the
    // value is always one the second book could legitimately be on, and setStageNumber() and
    // setLevelNumber() range-check it regardless; a restore replays with skipSave, so nothing
    // reaches disk unless the user then changes a stage or sort in that book; and setting the
    // stage or level there puts it right. Closing the gap properly needs this model to know
    // which book it is on, which it does not; the cheap alternative -- having toolbox.ts clear
    // these on every book restore -- would teach the toolbox about an individual tool again,
    // which is the coupling BL-16608 set out to remove. Reported by Greptile on PR #8447.
    private stageAwaitingSynphony: IPhaseRequest | undefined;
    private levelAwaitingSynphony: IPhaseRequest | undefined;
    // How many restores (each reader tool's beginRestoreSettings) have started and not yet
    // finished. More than one can be running: a new page starts another while the last still
    // waits. See isRestoringPhase().
    private restoresInProgress = 0;
    // The saves of levels that the user chose (setLevelNumber() without skipSave) that Bloom
    // has not yet answered, and when (performance.now()) it last answered one. See
    // hasLevelChangeNewerThan().
    private levelSavesInFlight = 0;
    private lastLevelSaveAnsweredAt = Number.NEGATIVE_INFINITY;
    public synphony: ReadersSynphonyWrapper | undefined; // to ensure detection of async issues, don't init until we load its settings
    public sort: string = SortType.alphabetic;
    public currentMarkupType: number = MarkupType.None;
    public allWords = {};
    public texts: string[] = [];
    public setupType: string = "";
    public fontName: string = "";
    // The language's "Font size when displayed in tools", in points; 0 for Auto.
    public toolFontSizeInPoints: number = 0;
    public directoryWatcher: DirectoryWatcher | undefined;
    public maxAllowedWords: number = 10000;
    public refreshFuncLeveled?: () => void;
    public refreshFuncDecodable?: () => void;

    // remember words so we can update the counts real-time
    public pageIDToText: any[] = [];

    // BL-599: Speed up the decodable reader tool
    public stageGraphemes: string[] = [];

    public activeElement: HTMLElement | undefined;
    public undoStack: any[];
    public redoStack: any[];

    public wordListChangedListeners: any = {};

    // some things need to wait until the word list has finished loading
    public wordListLoaded: boolean = false;
    public ckEditorLoaded: boolean = false;
    public allowedWordFilesRemaining: number = 0;

    /**
     * @summary Performs synchronous initialization. Call initAsync() after constructor to do the asynchronous initialization
     */
    public constructor() {
        // Nothing needed here anymore, everything happens in initAsync now.
    }

    // Should be called after the constructor.
    // Performs any initialization that should happen in the constructor, but is asynchronous.
    // (The constructor must return synchronously)
    public async initAsync(): Promise<void> {
        const keys = {
            "EditTab.Toolbox.DecodableReaderTool.StageNumber": "Stage {0}",
            "EditTab.Toolbox.LeveledReaderTool.LevelNumber": "Level {0}",
            "EditTab.Toolbox.ReaderTools.OfCount": "of {0}",
        };

        // Asynchronously pre-load the localizations (in the UI language) of the specified keys
        // Note: My observation, as of 5.1, is that the strings are loaded prior to when readerToolModels needs them,
        // so that is a good outcome for us. But, strictly speaking, we can't guarantee that.
        return theOneLocalizationManager.loadStringsPromise(keys, null);
    }

    public clearForTest() {
        this.stageNumber = 1;
        this.levelNumber = 1;
        this.synphony = undefined;
        this.hasBeenGivenAPhase = false;
        this.stageAwaitingSynphony = undefined;
        this.levelAwaitingSynphony = undefined;
        this.restoresInProgress = 0;
        this.levelSavesInFlight = 0;
        this.lastLevelSaveAnsweredAt = Number.NEGATIVE_INFINITY;
        this.sort = SortType.alphabetic;
        this.currentMarkupType = MarkupType.None;
        this.allWords = {};
        this.texts = [];
        this.setupType = "";
        this.fontName = "";
        this.toolFontSizeInPoints = 0;
        this.directoryWatcher = undefined;
        this.maxAllowedWords = 10000;
        this.pageIDToText = [];
        this.stageGraphemes = [];
        this.activeElement = undefined;
        this.undoStack = [];
        this.redoStack = [];
        this.wordListChangedListeners = {};
    }
    public getReadableFileExtensions() {
        return kReadableSampleTextFileExtensions;
    }

    public readyToDoMarkup(): boolean {
        return this.wordListLoaded && this.ckEditorLoaded;
    }
    public setCkEditorLoaded(): void {
        this.ckEditorLoaded = true;
    }

    /**
     * Run a reader tool's restore of the book's stage or level, with the arrow buttons
     * disabled until it finishes (isRestoringPhase()).
     *
     * A restore can wait a second or more on a busy machine, for the reader settings and, in
     * a book with nothing saved, for Bloom to say what the default is. It then applies what
     * it found, and for a new book saves it, both in the book and as the default for new
     * books. A stage or level chosen with the arrows during the wait would be undone by that
     * (BL-17099), so the arrows stay disabled until the restore is done.
     */
    public async whileRestoringPhase(
        restore: () => Promise<void>,
    ): Promise<void> {
        this.restoresInProgress++;
        this.refreshControls();
        try {
            await restore();
        } finally {
            this.restoresInProgress--;
            this.refreshControls();
        }
    }

    /** True while a restore is running (see whileRestoringPhase()); the arrows are disabled. */
    public isRestoringPhase(): boolean {
        return this.restoresInProgress > 0;
    }

    public incrementStage(): void {
        this.setStageNumber(this.stageNumber + 1);
    }

    public decrementStage(): void {
        this.setStageNumber(this.stageNumber - 1);
    }

    public async setStageNumber(
        stage: number,
        skipSave?: boolean,
    ): Promise<void> {
        if (!this.synphony) {
            // Don't throw the caller's choice away. Without the settings we cannot yet
            // tell whether this is a valid stage, so remember it and let setSynphony()
            // apply it when they arrive. Discarding it here is how a book's saved stage
            // could spring back to 1 -- and, because the restore passes skipSave, never
            // be recorded either -- whenever the settings load was slow or failed.
            this.stageAwaitingSynphony = { value: stage, skipSave };
            return;
        }
        // this much needs to be done immediately; otherwise, the result of
        // different routines calling setStageNumber is unpredictable, depending on
        // when the different asyncGetText() calls complete.
        const stages = this.synphony.getStages();
        if (stage < 1 || stage > stages.length) {
            return;
        }

        this.stageNumber = stage;
        this.hasBeenGivenAPhase = true;
        this.updateStageNumberIfNeeded(); // May change the stage number
        applyBookReaderStateToPage(this.levelNumber, this.stageNumber);

        return setTimeoutPromise(async () => {
            if (this.stageNumber === stage) {
                this.stageGraphemes = this.getKnownGraphemes(stage);
            }

            const defaultStagePostedPromise = new Promise<void>(
                (resolve, reject) => {
                    if (!skipSave) {
                        this.saveState();
                        // When we're actually changing the stage number is the only time we want
                        // to update the default.
                        post(
                            "readers/io/defaultStage?stage=" + this.stageNumber,
                            () => {
                                resolve();
                            },
                            (r) => {
                                reject(r);
                            },
                        );
                    } else {
                        resolve();
                    }
                },
            );

            if (this.readyToDoMarkup()) {
                this.doMarkup();
            }

            return allPromiseSettled([defaultStagePostedPromise]);

            // The 1/2 second delay here gives us a chance to click quickly and change the stage before we start working
            // If that happens, the check that is the first line of this setTimeout function will decide to bail out.
        }, 500);
    }

    private updateStageNumberIfNeeded(): void {
        if (!this.synphony) {
            return; // Synphony not loaded yet
        }
        const stages = this.synphony.getStages();
        if (stages.length <= 0) {
            return;
        }
        if (this.stageNumber > stages.length) {
            // You can reach this case if you had the last stage selected, then delete the last stage.
            this.stageNumber = stages.length;
        }
    }

    public incrementLevel(): void {
        this.setLevelNumber(this.levelNumber + 1);
    }

    public decrementLevel(): void {
        this.setLevelNumber(this.levelNumber - 1);
    }

    public setLevelNumber(val: number, skipSave?: boolean): void {
        if (!this.synphony) {
            // Remember it for setSynphony(); see setStageNumber() for why.
            this.levelAwaitingSynphony = { value: val, skipSave };
            return;
        }
        const levels = this.synphony.getLevels();
        if (val < 1 || val > levels.length) {
            return;
        }
        this.levelNumber = val;
        this.hasBeenGivenAPhase = true;
        this.updateLevelNumberIfNeeded(); // May change the level number
        // A branding stylesheet draws its grade from these attributes on the page body.
        applyBookReaderStateToPage(this.levelNumber, this.stageNumber);
        if (!skipSave) {
            this.noteLevelSave(this.saveState());
            // When we're actually changing the level is the only time we want
            // to update the default.
            post("readers/io/defaultLevel?level=" + this.levelNumber);
        }
        this.doMarkup();
    }

    private noteLevelSave(save: Promise<void>): void {
        this.levelSavesInFlight++;
        const answered = () => {
            this.levelSavesInFlight--;
            this.lastLevelSaveAnsweredAt = performance.now();
        };
        save.then(answered, answered);
    }

    /**
     * Has the user chosen a level whose save Bloom may not have stored by `time`
     * (performance.now())? True while such a save is still waiting for Bloom's answer, or
     * when Bloom answered it after `time`.
     *
     * The Leveled Reader asks this about the moment its saved settings were requested. Saving
     * a level can make Bloom save the book and reload the page, and the restore after that
     * reload reads settings that were requested while the reload was on its way. A second
     * click on the arrows in that time saves a level that those settings do not have yet, so
     * applying them would put the level back one step, and the next saveState() would then
     * store that old level over the user's choice (BL-17486).
     */
    public hasLevelChangeNewerThan(time: number): boolean {
        return (
            this.levelSavesInFlight > 0 || this.lastLevelSaveAnsweredAt > time
        );
    }

    private updateLevelNumberIfNeeded(): void {
        if (!this.synphony) {
            return; // Synphony not loaded yet
        }
        const levels = this.synphony.getLevels();
        if (levels.length <= 0) {
            return;
        }

        if (levels.length < this.levelNumber) {
            // You can reach this case if you had the last level selected, then delete the last level.
            this.setLevelNumber(levels.length);
        }
    }

    // This function returns the list of reminders for the current level,
    // seeing that the synphony has loaded and contains levels. This function
    // is used by the React leveled reader tool to retrieve the current level's
    // reminders to display them.
    public getLevelReminders(): string[] {
        if (!this.synphony) {
            return [];
        }
        const levels = this.synphony.getLevels();

        if (levels.length <= 0) {
            return [];
        }
        return levels[this.levelNumber - 1]?.thingsToRemember ?? [];
    }

    public sortByLength(): void {
        this.setSort(SortType.byLength);
    }

    public sortByFrequency(): void {
        this.setSort(SortType.byFrequency);
    }

    public sortAlphabetically(): void {
        this.setSort(SortType.alphabetic);
    }

    public setSort(sortType: string, skipSave?: boolean): void {
        this.sort = sortType;
        if (!skipSave) {
            this.saveState();
        }
    }

    /**
     * Should be called when the browser has loaded the page, and when the user has changed configuration.
     * It updates various things in the UI to be consistent with the state of things in the model.
     */
    public updateControlContents(): void {
        this.updateStageNumberIfNeeded(); // May change the stage number
        this.updateLevelNumberIfNeeded(); // May change the level number
        this.refreshControls();
    }

    /** Re-render whichever reader tool controls are showing. */
    private refreshControls(): void {
        if (this.refreshFuncLeveled !== undefined) {
            this.refreshFuncLeveled();
        }
        if (this.refreshFuncDecodable !== undefined) {
            this.refreshFuncDecodable();
        }
    }

    public getNumberOfStages() {
        return this.synphony?.getStages().length;
    }

    public getNumberOfLevels() {
        return this.synphony?.getLevels().length;
    }

    /**
     * Get the sight words for the current stage and all previous stages.
     * Note: The list returned may contain sight words from previous stages that are now decodable.
     * @param stageNumber
     * @returns An array of strings
     */
    public getSightWords(stageNumber?: number): string[] {
        let sightWords: string[] = [];
        if (!this.synphony) {
            return sightWords; // Synphony not loaded yet
        }
        const stages: ReaderStage[] = this.synphony.getStages(stageNumber);
        if (stages.length > 0) {
            for (let i = 0; i < stages.length; i++) {
                if (stages[i].sightWords)
                    sightWords = _.union(
                        sightWords,
                        stages[i].sightWords.split(" "),
                    );
            }
        }

        return sightWords;
    }

    /**
     * Get the sight words for the current stage and all previous stages as an array of DataWord objects
     * Note: The list returned may contain sight words from previous stages that are now decodable.
     * @param stageNumber
     * @returns An array of DataWord objects
     */
    public getSightWordsAsObjects(stageNumber: number): DataWord[] {
        const words: string[] = this.getSightWords(stageNumber);
        const returnVal: DataWord[] = [];

        for (let i = 0; i < words.length; i++) {
            const dw = new DataWord(words[i]);
            // Ensure a proper count for sight words found in the sample text data.
            // See https://silbloom.myjetbrains.com/youtrack/issue/BL-6264.
            const possibleCount = this.allWords[words[i]];
            if (possibleCount) {
                dw.Count = possibleCount;
            } else {
                dw.Count = 0; // Not found in sample text data.
            }
            dw.isSightWord = true;
            returnVal.push(dw);
        }

        return returnVal;
    }

    /**
     * Get the graphemes for the current stage and all previous stages
     * @param stageNumber
     * @returns An array of strings
     */
    public getKnownGraphemes(stageNumber: number): string[] {
        if (!this.synphony) {
            return []; // Synphony not loaded yet
        }
        const stages = this.synphony.getStages(stageNumber);

        // compact to remove empty items if no graphemes are selected
        return _.compact(_.pluck(stages, "letters").join(" ").split(" "));
    }

    /**
     * sorts the letters for the decodable reader tool
     * @param stageNumber
     * @returns a sorted array of letters
     */
    public getKnownGraphemesSorted(): string[] {
        if (!this.synphony) {
            return []; // Synphony not loaded yet
        }

        // Letters up through current stage
        const letters = [...this.stageGraphemes];

        // All the letters in the order they were entered on the Letters tab in the set up dialog
        const allLetters = this.synphony.source.letters.split(" ");

        // Sort our letters based on the order they were entered
        letters.sort((a, b) => {
            return allLetters.indexOf(a) - allLetters.indexOf(b);
        });
        return letters;
    }

    /**
     *
     * @returns An array of DataWord objects
     */
    public getStageWords(): DataWord[] {
        if (!this.stageGraphemes || this.stageGraphemes.length === 0) return [];
        return this.selectWordsFromSynphony(
            false,
            this.stageGraphemes,
            this.stageGraphemes,
            true,
            true,
        );
    }

    public getStageWordsAndSightWords(stageNumber: number): DataWord[] | null {
        if (!this.readyToDoMarkup()) return null;

        // first get the sight words
        const sightWords = this.getSightWordsAsObjects(stageNumber);
        const stageWords = this.getStageWords();

        return _.uniq(stageWords.concat(sightWords), false, (w: DataWord) => {
            return w.Name;
        });
    }

    /**
     * sorts the stage and sight words for the decodable reader tool
     * @param stageNumber
     * @returns a sorted array of the stage and sight words
     */
    public getStageSightWordsSorted(stageNumber: number): DataWord[] {
        const dataWords: DataWord[] | null =
            this.getStageWordsAndSightWords(stageNumber);
        if (!dataWords) {
            return [];
        }
        switch (this.sort) {
            case SortType.alphabetic:
                dataWords.sort((a: DataWord, b: DataWord) => {
                    return a.Name.localeCompare(b.Name);
                });
                break;
            case SortType.byLength:
                dataWords.sort((a: DataWord, b: DataWord) => {
                    if (a.Name.length === b.Name.length) {
                        return a.Name.localeCompare(b.Name);
                    }
                    return a.Name.length - b.Name.length;
                });
                break;
            case SortType.byFrequency:
                dataWords.sort((a: DataWord, b: DataWord) => {
                    const aFreq = a.Count;
                    const bFreq = b.Count;
                    if (aFreq === bFreq) {
                        return a.Name.localeCompare(b.Name);
                    }
                    return bFreq - aFreq; // MOST frequent first
                });
                break;
            default:
        }
        return dataWords;
    }

    /**
     * Change the markup type when the user selects a different Tool.
     * @param {int} markupType
     * returns true if doMarkup called
     */
    public setMarkupType(markupType: number): boolean {
        let newMarkupType: number | undefined;
        switch (markupType) {
            case 1:
                if (this.currentMarkupType !== MarkupType.Decodable)
                    newMarkupType = MarkupType.Decodable;
                break;

            case 2:
                if (this.currentMarkupType !== MarkupType.Leveled)
                    newMarkupType = MarkupType.Leveled;
                break;

            default:
                if (this.currentMarkupType !== MarkupType.None)
                    newMarkupType = MarkupType.None;
                break;
        }

        // if no change, return now
        // Note that an enum value of 0 is not "truthy".
        // See https://silbloom.myjetbrains.com/youtrack/issue/BL-6485.
        if (!newMarkupType && newMarkupType !== MarkupType.None) return false;
        let didMarkup = false;

        if (newMarkupType !== this.currentMarkupType) {
            const contentWindow = this.safelyGetContentWindow();
            if (contentWindow)
                $(
                    ".bloom-editable",
                    contentWindow.document,
                ).removeSynphonyMarkup();
            this.currentMarkupType = newMarkupType;
            this.doMarkup();
            didMarkup = true;
        }

        this.saveState();
        return didMarkup;
    }

    /**
     * Remove the decodable/leveled reader highlights from the page, e.g. when the tool is turned
     * off or the page has nothing we can mark.
     */
    private clearReaderHighlights(): void {
        // the contentWindow is not available during unit testing
        const contentWindow = this.safelyGetContentWindow();
        theOneReaderHighlightManager.clearAll(
            contentWindow?.document.body ?? undefined,
        );
    }

    private safelyGetContentWindow(): Window | null {
        const page = parent.window.document.getElementById("page");
        if (!page) return null;
        return (<HTMLIFrameElement>page).contentWindow;
    }

    public getElementsToCheck(): JQuery {
        const contentWindow = this.safelyGetContentWindow();

        // this happens during unit testing
        if (!contentWindow) {
            return $(".bloom-page")
                .not(".bloom-frontMatter, .bloom-backMatter")
                .find(
                    ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-content1",
                );
        }

        // if this is a cover page, return an empty set
        const cover = $("body", contentWindow.document).find("div.cover");
        if (cover["length"] > 0) return $();

        // not a cover page, return elements to check
        return (
            $(".bloom-page", contentWindow.document)
                .not(".bloom-frontMatter, .bloom-backMatter")
                // don't count image descriptions
                .find(
                    ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-content1",
                )
        );
    }

    public noteFocus(element: HTMLElement): void {
        this.activeElement = element;
        this.undoStack = [];
        this.redoStack = [];
        this.undoStack.push({
            html: element.innerHTML,
            text: element.textContent,
            offset: EditableDivUtils.getElementSelectionIndex(
                this.activeElement,
            ),
        });
    }

    /**
     * Starts the undo history again from the current content of the text block that last had the
     * focus, if that block is inside `container`. The history holds snapshots of the block's HTML,
     * inline images included, and every language's block has a copy of each picture, so after a
     * picture change an older snapshot would put the old picture back in one language alone. The
     * inline image code calls this after each picture change, as it does for CKEditor's history.
     * Typing done before the picture change can then no longer be undone with Ctrl+Z.
     */
    public restartHistoryIn(container: HTMLElement): void {
        if (this.activeElement && container.contains(this.activeElement))
            this.noteFocus(this.activeElement);
    }

    public shouldHandleUndo(): boolean {
        return this.currentMarkupType !== MarkupType.None;
    }

    public undo(): void {
        if (!this.activeElement) return;
        if (
            this.activeElement.textContent ==
                this.undoStack[this.undoStack.length - 1].text &&
            this.undoStack.length > 1
        ) {
            this.redoStack.push(this.undoStack.pop());
        }
        EditableDivUtils.replaceContentKeepingLiveInlineImages(
            this.activeElement,
            this.undoStack[this.undoStack.length - 1].html,
        );
        const restoreOffset = this.undoStack[this.undoStack.length - 1].offset;
        if (restoreOffset < 0) return;
        EditableDivUtils.makeSelectionIn(
            this.activeElement,
            restoreOffset,
            -1,
            true,
        );
    }

    public canUndo(): boolean {
        if (!this.activeElement) return false;
        // The box we last saw focused may have gone from the page since: a table undo rebuilds
        // its cells, for instance. Undoing typing there would change nothing anyone can see, and
        // would stop the Undo button reaching whatever comes next.
        if (!this.activeElement.isConnected) return false;
        if (
            this.undoStack &&
            (this.undoStack.length > 1 ||
                this.activeElement.textContent !== this.undoStack[0].text)
        ) {
            return true;
        }
        return false;
    }

    public redo(): void {
        if (!this.activeElement) return;
        if (this.redoStack.length > 0) {
            this.undoStack.push(this.redoStack.pop());
        }
        EditableDivUtils.replaceContentKeepingLiveInlineImages(
            this.activeElement,
            this.undoStack[this.undoStack.length - 1].html,
        );
        const restoreOffset = this.undoStack[this.undoStack.length - 1].offset;
        if (restoreOffset < 0) return;
        EditableDivUtils.makeSelectionIn(
            this.activeElement,
            restoreOffset,
            -1,
            true,
        );
    }

    public getTopPageWindow(): Window | null {
        const page = top?.document.getElementById("page");
        if (!page) return null;
        return (<HTMLIFrameElement>page).contentWindow;
    }

    /**
     * Displays the correct markup for the current page.
     */
    public doMarkup(createCkEditorBookMarks: boolean = true): void {
        if (!this.readyToDoMarkup()) return;
        if (this.currentMarkupType === MarkupType.None) {
            this.clearReaderHighlights();
            return;
        }

        let oldSelectionPosition = -1;
        if (this.activeElement)
            oldSelectionPosition = EditableDivUtils.getElementSelectionIndex(
                this.activeElement,
            );

        const editableElements = this.getElementsToCheck();

        // console.log("start of doMarkup:");
        // EditableDivUtils.logElementsInnerHtml(editableElements.toArray());

        let bookmarksForEachEditable: object[] = [];
        if (editableElements.length === 0) {
            // e.g. a cover page. There is nothing to mark, so make sure nothing is left
            // highlighted from a page that did have something.
            this.clearReaderHighlights();
        }
        if (editableElements.length > 0) {
            // qtips can be orphaned if the element they belong to is deleted
            // (and so the mouse can't move off their owning element, and they never go away).
            // BL-2758 But if we're in a source collection we may have valid source bubbles,
            // don't delete them!
            $(editableElements[0])
                .closest("body")
                .children('.qtip:not(".uibloomSourceTextsBubble")')
                .remove();

            if (
                this.currentMarkupType === MarkupType.Decodable ||
                this.currentMarkupType === MarkupType.Leveled
            )
                bookmarksForEachEditable = EditableDivUtils.doCkEditorCleanup(
                    editableElements
                        .filter(
                            (index, element) => !!(element as HTMLDivElement),
                        )
                        .toArray() as HTMLDivElement[],
                    createCkEditorBookMarks,
                );
        }

        switch (this.currentMarkupType) {
            case MarkupType.Leveled:
                if (editableElements.length > 0) {
                    const options = {
                        maxWordsPerSentence:
                            this.maxWordsPerSentenceOnThisPage(),
                        maxWordsPerPage: this.maxWordsPerPage(),
                        maxGlyphsPerWord: this.maxGlyphsPerWord(),
                        maxSentencesPerPage: this.maxSentencesPerPage(),
                    };
                    editableElements.checkLeveledReader(options);

                    // update current page words, but only if page is already known
                    // Some pages are (and should be) ignored.  See BL-9876.
                    const topPageWindow = this.getTopPageWindow();
                    if (topPageWindow) {
                        const pageDiv = $("body", topPageWindow.document).find(
                            "div.bloom-page",
                        );
                        if (
                            pageDiv.length &&
                            pageDiv[0].id &&
                            this.pageIDToText[pageDiv[0].id] !== undefined
                        )
                            this.pageIDToText[pageDiv[0].id] =
                                editableElements["allWords"];
                    }
                }

                this.displayBookTotals();
                break;

            case MarkupType.Decodable: {
                if (!this.synphony || editableElements.length == 0) return;

                // get current stage and all previous stages
                const stages = this.synphony.getStages(this.stageNumber);
                if (stages.length === 0) return;

                // get word lists
                let cumulativeWords: DataWord[];
                let sightWords: string[];
                if (this.synphony.source.useAllowedWords === 1) {
                    cumulativeWords = [];
                    sightWords = this.selectWordsFromAllowedLists(
                        this.stageNumber,
                    );
                } else {
                    cumulativeWords = this.getStageWords();
                    sightWords = this.getSightWords(this.stageNumber);
                }

                editableElements.checkDecodableReader({
                    focusWords: cumulativeWords,
                    previousWords: cumulativeWords,
                    // theOneLibSynphony lowercases the text, so we must do the same with sight words.  (BL-2550)
                    sightWords: sightWords.join(" ").toLowerCase().split(/\s/),
                    knownGraphemes: this.stageGraphemes,
                });

                break;
            }

            default:
        }

        // console.log("in doMarkup, before restoreSelection:");
        // EditableDivUtils.logElementsInnerHtml(editableElements.toArray());

        if (bookmarksForEachEditable.length)
            EditableDivUtils.restoreSelectionFromCkEditorBookmarks(
                editableElements
                    .filter((index, element) => !!(element as HTMLDivElement))
                    .toArray() as HTMLDivElement[],
                bookmarksForEachEditable,
            );

        // console.log("end of doMarkup:");
        // EditableDivUtils.logElementsInnerHtml(editableElements.toArray());

        if (
            this.activeElement &&
            this.activeElement.textContent !=
                this.undoStack[this.undoStack.length - 1].text
        ) {
            this.undoStack.push({
                html: this.activeElement.innerHTML,
                text: this.activeElement.textContent,
                offset: oldSelectionPosition,
            });
            this.redoStack = []; // ok because only referred to by this variable.
        }
    }

    private getValueFromCurrentLevel(
        getter: (level: ReaderLevel) => number,
    ): number {
        if (!this.synphony) {
            return Infinity; // not loaded yet
        }
        const levels: ReaderLevel[] = this.synphony.getLevels();
        if (levels.length <= 0) {
            return Infinity;
        }
        return getter(levels[this.levelNumber - 1]);
    }

    public maxWordsPerSentenceOnThisPage(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxWordsPerSentence());
    }

    public maxWordsPerBook(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxWordsPerBook());
    }

    public maxUniqueWordsPerBook(): number {
        return this.getValueFromCurrentLevel((l) =>
            l.getMaxUniqueWordsPerBook(),
        );
    }

    public maxSentencesPerBook(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxSentencesPerBook());
    }

    public maxAverageWordsPerSentence(): number {
        return this.getValueFromCurrentLevel((l) =>
            l.getMaxAverageWordsPerSentence(),
        );
    }

    public maxAverageWordsPerPage(): number {
        return this.getValueFromCurrentLevel((l) =>
            l.getMaxAverageWordsPerPage(),
        );
    }

    public maxAverageGlyphsPerWord(): number {
        return this.getValueFromCurrentLevel((l) =>
            l.getMaxAverageGlyphsPerWord(),
        );
    }

    public maxAverageSentencesPerPage(): number {
        return this.getValueFromCurrentLevel((l) =>
            l.getMaxAverageSentencesPerPage(),
        );
    }

    public maxWordsPerPage(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxWordsPerPage());
    }

    public maxSentencesPerPage(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxSentencesPerPage());
    }

    public maxGlyphsPerWord(): number {
        return this.getValueFromCurrentLevel((l) => l.getMaxGlyphsPerWord());
    }

    // Though I'm not using this now, it was hard-won, and instructive. So I'm leaving it here
    // as an example for now in case we need to do this transformResponse thing.
    //   getTextOfWholeBook(): void {
    //       //review: on the server, this is actually a json string
    //     axios.get<string>('/bloom/api/readers/textOfContentPages',
    //     {
    //       //when there are no content pages in the book, the server returns, properly, "{}"
    //       //However the default transformResponse of axios eagerly does a JSON.Parse on everything,
    //       //even if we say we only want text/plain and the server says it gave text/plain.  Sheesh.
    //       //So we specify our own identity transformResponse
    //         transformResponse:  (data: string) => <string>data }
    //     ).then(result => {
    //       //The return looks like {'12547c' : 'hello there', '898af87' : 'words of this page', etc.}
    //       this.pageIDToText = JSON.parse(result.data);
    //       this.doMarkup();
    //     });
    //   }

    public getTextOfWholeBook(): void {
        get(
            "readers/io/textOfContentPages",
            (result) => {
                this.gettingTextOfWholeBook = false;
                //result.data looks like {'0bbf0bc5-4533-4c26-92d9-bea8fd064525:' : 'Jane saw spot', 'AAbf0bc5-4533-4c26-92d9-bea8fd064525:' : 'words of this page', etc.}
                this.pageIDToText = result.data as any[];
                this.doMarkup();
            },
            (_error) => {
                this.gettingTextOfWholeBook = false;
            },
        );
    }

    public clearWholeBookCache() {
        this.pageIDToText = [];
        this.gettingTextOfWholeBook = false;
        this.bookStatistics = {};
        this.bookStatsReady = false;
    }

    private gettingTextOfWholeBook = false;
    private bookStatistics = {};
    private bookStatsReady: boolean = false; // boolean used by React leveled reader tool to determine when to update its book stats state

    // a dictionary of starting values to be used by the React leveled reader tool
    // upon loading into the tool, since bookStatistics may start off empty
    private starterBookStats = {
        levelNumber: 0,
        pageCount: 0,
        actualSentencesPerPage: 0,
        actualLettersPerWord: 0,
        actualWordsPerPage: 0,
        actualWordsPerSentence: 0,
        actualWordCount: 0,
        actualWordsPerPageBook: 0,
        actualUniqueWords: 0,
        actualSentenceCount: 0,
        actualMaxGlyphsPerWord: 0,
        actualMaxWordsPerSentence: 0,
        actualAverageWordsPerSentence: 0,
        actualAverageWordsPerPage: 0,
        actualAverageGlyphsPerWord: 0,
        actualAverageSentencesPerPage: 0,
    };

    public displayBookTotals(): void {
        if (this.gettingTextOfWholeBook) {
            return;
        }
        if (this.pageIDToText.length === 0) {
            this.gettingTextOfWholeBook = true;
            // The gettingTextOfWholeBook test is meant to stop repeated requests
            // getting the same data. In case we somehow don't get a result...
            // perhaps we deleted a page or something before it arrived?...
            // don't stop getting it forever.
            window.setTimeout(
                () => (this.gettingTextOfWholeBook = false),
                1000,
            );
            this.getTextOfWholeBook();
            return;
        }

        this.bookStatistics = {};
        this.bookStatsReady = false;
        const pageStrings = _.values(this.pageIDToText).map((x) =>
            visibleTextOfHtmlString(x),
        );

        const pageElementsToCheck = this.getElementsToCheck();
        const pageText = pageElementsToCheck
            .toArray()
            // The same snapshot the on-page marking and the other statistics use, so every
            // number the tool reports is derived from one idea of what the text is.
            .map((x) => mapReaderText(x).text)
            .join(" ");

        const sentences = theOneLibSynphony
            .stringToSentences(pageText)
            .filter((x) => x.isSentence);
        const sentenceFragmentsByPage = this.getSentences(pageStrings);
        this.bookStatistics["levelNumber"] = this.levelNumber;
        this.bookStatistics["pageCount"] = sentenceFragmentsByPage.length;
        this.updateActualCount(
            ReaderToolsModel.countSentences(sentences),
            "actualSentencesPerPage",
        );

        this.updateActualCount(
            ReaderToolsModel.maxWordLength(pageText),
            "actualLettersPerWord",
        );

        this.updateActualCount(
            pageElementsToCheck.getTotalWordCount(),
            "actualWordsPerPage",
        );

        this.updateActualCount(
            pageElementsToCheck.getMaxSentenceLength(),
            "actualWordsPerSentence",
        );

        this.updateActualCount(
            this.countWordsInBook(sentenceFragmentsByPage),
            "actualWordCount",
        );
        this.updateActualCount(
            this.maxWordsPerPageInBook(sentenceFragmentsByPage),
            "actualWordsPerPageBook",
        );
        this.updateActualCount(
            this.uniqueWordsInBook(sentenceFragmentsByPage),
            "actualUniqueWords",
        );
        this.updateActualCount(
            ReaderToolsModel.totalSentencesInBook(sentenceFragmentsByPage),
            "actualSentenceCount",
        );
        this.updateActualCount(
            ReaderToolsModel.maxGlyphsInWord(sentenceFragmentsByPage),
            "actualMaxGlyphsPerWord",
        );
        this.updateActualCount(
            ReaderToolsModel.maxSentenceLengthInBook(sentenceFragmentsByPage),
            "actualMaxWordsPerSentence",
        );
        this.updateActualAverageCount(
            ReaderToolsModel.averageWordsInSentence(sentenceFragmentsByPage),
            "actualAverageWordsPerSentence",
        );
        this.updateActualAverageCount(
            ReaderToolsModel.averageWordsInPage(sentenceFragmentsByPage),
            "actualAverageWordsPerPage",
        );
        this.updateActualAverageCount(
            ReaderToolsModel.averageGlyphsInWord(sentenceFragmentsByPage),
            "actualAverageGlyphsPerWord",
        );
        this.updateActualAverageCount(
            ReaderToolsModel.averageSentencesInPage(sentenceFragmentsByPage),
            "actualAverageSentencesPerPage",
        );

        // rerender the React leveled reader tool once book stats are ready
        this.bookStatsReady = true;
        if (this.refreshFuncLeveled !== undefined) {
            this.refreshFuncLeveled();
        }
    }

    // Returns the bookStatsReady boolean.
    public areBookStatsReady(): boolean {
        return this.bookStatsReady;
    }

    // returns a shallow copy of the starting book stats
    public getStarterBookStats(): { [key: string]: number } {
        return { ...this.starterBookStats };
    }

    // returns a shallow copy of the real book stats
    public getActualBookStats(): { [key: string]: number } {
        return { ...this.bookStatistics };
    }

    public copyLeveledReaderStatsToClipboard(): void {
        postData("readers/ui/copyBookStatsToClipboard", this.bookStatistics);
    }

    private getSentences(pageStrings: any[]): TextFragment[][] {
        const result: TextFragment[][] = [];
        for (let i = 0; i < pageStrings.length; i++) {
            const page = pageStrings[i];
            let fragments: TextFragment[] =
                theOneLibSynphony.stringToSentences(page);

            // remove inter-sentence space
            fragments = fragments.filter((frag) => {
                return frag.isSentence;
            });
            result.push(fragments);
        }
        return result;
    }

    public countWordsInBook(sentenceFragmentsByPage: TextFragment[][]): number {
        let total = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];

            for (let j = 0; j < fragments.length; j++) {
                total += fragments[j].wordCount();
            }
        }
        return total;
    }

    public uniqueWordsInBook(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        const wordMap = {};
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];

            for (let j = 0; j < fragments.length; j++) {
                const words = fragments[j].words;
                for (let k = 0; k < words.length; k++) {
                    wordMap[words[k]] = 1;
                }
            }
        }
        return Object.keys(wordMap).length;
    }

    public maxWordsPerPageInBook(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let maxWords = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];

            let subMax = 0;
            for (let j = 0; j < fragments.length; j++) {
                subMax += fragments[j].wordCount();
            }

            if (subMax > maxWords) maxWords = subMax;
        }

        return maxWords;
    }

    public static averageWordsInSentence(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let sentenceCount = 0;
        let wordCount = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            for (let j = 0; j < fragments.length; j++) {
                const wordsInSentence = fragments[j].words.length;
                if (wordsInSentence > 0) {
                    // if no words, not really a sentence...maybe an empty paragraph?
                    wordCount += wordsInSentence;
                    sentenceCount++;
                }
            }
        }
        if (sentenceCount == 0) {
            return 0;
        }
        return wordCount / sentenceCount;
        //return Math.round(10 * wordCount / sentenceCount) / 10; // for one decimal place (here and elsewhere)
    }

    public static averageWordsInPage(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let wordCount = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            for (let j = 0; j < fragments.length; j++) {
                wordCount += fragments[j].words.length;
            }
        }
        if (sentenceFragmentsByPage.length == 0) {
            return 0;
        }
        return wordCount / sentenceFragmentsByPage.length;
    }

    public static averageGlyphsInWord(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let wordCount = 0;
        let glyphCount = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            for (let j = 0; j < fragments.length; j++) {
                wordCount += fragments[j].words.length;
                for (const w of fragments[j].words) {
                    glyphCount += ReaderToolsModel.getWordLength(w);
                }
            }
        }
        if (wordCount == 0) {
            return 0;
        }
        return glyphCount / wordCount;
    }

    public static averageSentencesInPage(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        if (sentenceFragmentsByPage.length == 0) {
            return 0;
        }
        const sentenceCount = ReaderToolsModel.totalSentencesInBook(
            sentenceFragmentsByPage,
        );
        return sentenceCount / sentenceFragmentsByPage.length;
    }

    public static maxGlyphsInWord(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let maxGlyphCount = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            for (let j = 0; j < fragments.length; j++) {
                for (const w of fragments[j].words) {
                    maxGlyphCount = Math.max(
                        maxGlyphCount,
                        ReaderToolsModel.getWordLength(w),
                    );
                }
            }
        }
        return maxGlyphCount;
    }

    public static maxSentenceLengthInBook(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let maxSentenceLength = 0;
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            for (let j = 0; j < fragments.length; j++) {
                maxSentenceLength = Math.max(
                    maxSentenceLength,
                    fragments[j].words.length,
                );
            }
        }
        return maxSentenceLength;
    }

    public static totalSentencesInBook(
        sentenceFragmentsByPage: TextFragment[][],
    ): number {
        let sentenceCount = 0;
        if (sentenceFragmentsByPage.length == 0) {
            return 0;
        }
        for (let i = 0; i < sentenceFragmentsByPage.length; i++) {
            const fragments = sentenceFragmentsByPage[i];
            sentenceCount += ReaderToolsModel.countSentences(fragments);
        }
        return sentenceCount;
    }

    public updateActualCount(actual: number, id: string): void {
        this.bookStatistics[id] = actual;
    }

    public updateActualAverageCount(average: number, id: string): void {
        this.bookStatistics[id] = average;
    }

    public static countSentences(sentences: TextFragment[]): number {
        return sentences.filter((f) => f.words.length > 0).length;
    }

    public static maxWordLength(text: string): number {
        const words = theOneLibSynphony.getWordsFromHtmlString(text);
        let max = 0;
        for (const w of words) {
            max = Math.max(max, ReaderToolsModel.getWordLength(w));
        }
        return max;
    }

    // We'd like to use /\p{Mn}/gu to match diacritics, but FF60 apparently doesn't support it.
    // https://apps.timwhitlock.info/js/regex# provided this which is claimed to be equivalent.
    private static unicodeMn =
        /[\u0300-\u036f\u0483-\u0487\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c5\u05c7\u0610-\u061a\u064b-\u065e\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed\u0711\u0730-\u074a\u07a6-\u07b0\u07eb-\u07f3\u0901-\u0902\u093c\u0941-\u0948\u094d\u0951-\u0954\u0962-\u0963\u0981\u09bc\u09c1-\u09c4\u09cd\u09e2-\u09e3\u0a01-\u0a02\u0a3c\u0a41-\u0a42\u0a47-\u0a48\u0a4b-\u0a4d\u0a51\u0a70-\u0a71\u0a75\u0a81-\u0a82\u0abc\u0ac1-\u0ac5\u0ac7-\u0ac8\u0acd\u0ae2-\u0ae3\u0b01\u0b3c\u0b3f\u0b41-\u0b44\u0b4d\u0b56\u0b62-\u0b63\u0b82\u0bc0\u0bcd\u0c3e-\u0c40\u0c46-\u0c48\u0c4a-\u0c4d\u0c55-\u0c56\u0c62-\u0c63\u0cbc\u0cbf\u0cc6\u0ccc-\u0ccd\u0ce2-\u0ce3\u0d41-\u0d44\u0d4d\u0d62-\u0d63\u0dca\u0dd2-\u0dd4\u0dd6\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u0eb1\u0eb4-\u0eb9\u0ebb-\u0ebc\u0ec8-\u0ecd\u0f18-\u0f19\u0f35\u0f37\u0f39\u0f71-\u0f7e\u0f80-\u0f84\u0f86-\u0f87\u0f90-\u0f97\u0f99-\u0fbc\u0fc6\u102d-\u1030\u1032-\u1037\u1039-\u103a\u103d-\u103e\u1058-\u1059\u105e-\u1060\u1071-\u1074\u1082\u1085-\u1086\u108d\u135f\u1712-\u1714\u1732-\u1734\u1752-\u1753\u1772-\u1773\u17b7-\u17bd\u17c6\u17c9-\u17d3\u17dd\u180b-\u180d\u18a9\u1920-\u1922\u1927-\u1928\u1932\u1939-\u193b\u1a17-\u1a18\u1b00-\u1b03\u1b34\u1b36-\u1b3a\u1b3c\u1b42\u1b6b-\u1b73\u1b80-\u1b81\u1ba2-\u1ba5\u1ba8-\u1ba9\u1c2c-\u1c33\u1c36-\u1c37\u1dc0-\u1de6\u1dfe-\u1dff\u20d0-\u20dc\u20e1\u20e5-\u20f0\u2de0-\u2dff\u302a-\u302f\u3099-\u309a\ua66f\ua67c-\ua67d\ua802\ua806\ua80b\ua825-\ua826\ua8c4\ua926-\ua92d\ua947-\ua951\uaa29-\uaa2e\uaa31-\uaa32\uaa35-\uaa36\uaa43\uaa4c\ufb1e\ufe00-\ufe0f\ufe20-\ufe26]|\ud800\uddfd|\ud802[\ude01-\ude03\ude05-\ude06\ude0c-\ude0f\ude38-\ude3a\ude3f]|\ud834[\udd67-\udd69\udd7b-\udd82\udd85-\udd8b\uddaa-\uddad\ude42-\ude44]|\udb40[\udd00-\uddef]/g;

    public static getWordLength(word: string): number {
        // I'm not completely sure that all and only class Mn characters
        // should be ignored. Many will have been excluded by the word-breaking
        // algorithm; there shouldn't be punctuation characters in the word.
        const knownGraphemes = theOneLanguageDataInstance.GPCS.map(
            (x: DataGPC) => x.GPC.replace(this.unicodeMn, ""), // drop diacritics
        )
            .filter((x) => x.length > 1)
            .sort((x, y) => y.length - x.length);
        let w = word.replace(this.unicodeMn, ""); // drop diacritics here too
        // convert known graphemes to a PUA character that should not be occurring.
        // This causes multi-letter graphemes to count just once,
        // and by doing longer replacements first and using an unlikely PUA
        // character as the replacement there should be no danger that the
        // replacement will match part of another grapheme.
        for (const g of knownGraphemes) {
            w = w.replace(new RegExp(g, "g"), "\uEABC");
        }
        return w.length;
    }

    /**
     * Discard a stage request that is still waiting for the Synphony settings. A restore
     * beginning now supersedes it, and the waiting one may belong to a book we have since
     * left: the model outlives a book change (the toolbox frame is not reloaded for one),
     * so without this a value stashed for the previous book could be applied to this one.
     */
    public forgetStageAwaitingSynphony(): void {
        this.stageAwaitingSynphony = undefined;
    }

    /** The level equivalent of forgetStageAwaitingSynphony(). */
    public forgetLevelAwaitingSynphony(): void {
        this.levelAwaitingSynphony = undefined;
    }

    /** Should be called early on, before other init. */
    public setSynphony(val: ReadersSynphonyWrapper): void {
        this.synphony = val;
        // Now we can judge anything that asked for a stage or level while we had no
        // settings to judge it by. Take them before applying, since the setters are
        // what fill these in and we don't want to re-queue what we are replaying.
        const stage = this.stageAwaitingSynphony;
        const level = this.levelAwaitingSynphony;
        this.stageAwaitingSynphony = undefined;
        this.levelAwaitingSynphony = undefined;
        if (stage) this.setStageNumber(stage.value, stage.skipSave);
        if (level) this.setLevelNumber(level.value, level.skipSave);
    }

    //   getSynphony(): ReadersSynphonyWrapper {
    //     return this.synphony;
    //   }

    /**
     * Add words from a file to the list of all words. Does not produce duplicates.
     * @param fileContents
     */
    public addWordsFromFile(fileContents: string): void {
        //reviewslog: at the moment, thes first two clauses just do the same things

        // is this a Synphony data file?
        if (
            fileContents.substr(0, 12) === '{"LangName":' ||
            //TODO remove this is bizarre artifact of the original synphony, where the data file was actually some javascript. Still used in a unit test.
            fileContents.substr(0, 12) === "setLangData("
        ) {
            theOneLibSynphony.langDataFromString(fileContents);
            if (this.synphony) {
                this.synphony.loadFromLangData(theOneLanguageDataInstance);
            } else {
                console.warn(
                    "ReaderToolsModel.AddWordsFromFile() - this.synphony is null, fileContents starts: " +
                        fileContents.substr(0, 24),
                );
            }
        }
        // handle sample texts files that are just a set of space-delimited words
        else {
            const words =
                theOneLibSynphony.getWordsFromHtmlString(fileContents);
            // Limit the number of words processed from files.  The program hangs on very long lists.
            let lim = words.length;
            const wordNames = Object.keys(this.allWords);
            if (wordNames.length + words.length > this.maxAllowedWords) {
                lim = this.maxAllowedWords - wordNames.length;
            }
            for (let i = 0; i < lim; i++) {
                this.allWords[words[i]] = 1 + (this.allWords[words[i]] || 0);
            }
        }
    }

    public beginSetTextsList(textsArg: string[]): Promise<void> {
        // only save the file types we can read
        this.texts = textsArg.filter((t) => isValidSampleTextFileType(t));
        return this.beginGetAllSampleFiles().then(() => {
            this.addWordsToSynphony();

            // The word list has been received. Now we are using setTimeout() to delay the remainder of the word
            // list processing so the UI doesn't appear frozen as long.
            return new Promise<void>((resolve) => {
                setTimeout(() => {
                    this.wordListLoaded = true;
                    this.updateControlContents(); // needed if user deletes all of the stages.
                    this.doMarkup();
                    this.processWordListChangedListeners();

                    //note, this endpoint is confusing because it appears that ultimately we only use the word list out of this file (see "sampleTextsList").
                    //This ends up being written to a ReaderToolsWords-xyz.json (matching its use, if not it contents).
                    postData(
                        "readers/io/synphonyLanguageData",
                        theOneLanguageDataInstance,
                    );
                    resolve();
                }, 200);
            });
        });
    }

    /**
     * Called to process sample data files.
     * When all of them are read and processed, the promise is resolved.
     */
    public beginGetAllSampleFiles(): Promise<void> {
        // The <any> works around a flaw in the declaration of axios.all in axios.d.ts.
        // Using axios directly because api calls for returning the promise.
        return (<any>axios).all(
            this.texts.map((fileName) => {
                return axios
                    .get("/bloom/api/readers/io/sampleFileContents", {
                        params: { fileName: fileName },
                    })
                    .then((result) => {
                        // this same code runs both for simple word list text files, and for synphony .json files
                        // downstream here, code actually changes the json string back into an object, sigh. But
                        // we're looking for a non-risky patch here as 3.7 is about to go out the door.
                        // We had two bugs related to getting this wrong: BL-3969, BL-3970
                        if (
                            typeof result.data === "string" ||
                            <any>result.data instanceof String
                        ) {
                            this.setSampleFileContents(result.data); // simple wordlist file
                        } else {
                            this.setSampleFileContents(
                                JSON.stringify(result.data),
                            ); //synphony json
                        }
                    });
            }),
        );
    }

    /**
     * Called in response to a request for the contents of a sample text file
     * @param fileContents
     */
    public setSampleFileContents(fileContents: string): void {
        this.addWordsFromFile(fileContents);
    }

    /**
     * Notify anyone who wants to know that the word list changed
     */
    public processWordListChangedListeners(): void {
        const handlers = Object.keys(this.wordListChangedListeners);
        for (let j = 0; j < handlers.length; j++)
            this.wordListChangedListeners[handlers[j]]();
    }

    /**
     * Take the list of words collected from the sample files, add it to SynPhony, and update the Stages.
     */
    public addWordsToSynphony() {
        // add words to the word list
        ReadersSynphonyWrapper.addWords(this.allWords);
        theOneLibSynphony.processVocabularyGroups();
        // The word cache answers by the graphemes asked about, not by the word list. A question
        // asked while the list was being reloaded, and so empty, would otherwise keep getting
        // its empty answer until someone asked about other graphemes. (BL-17314)
        clearWordCache();
    }

    /**
     * Gets words from SynPhony that match the input criteria
     * @param justWordName Return just the word names, not DataWord objects
     * @param desiredGPCs An array of strings
     * @param knownGPCs An array of strings
     * @param restrictToKnownGPCs
     * @param [allowUpperCase]
     * @param [syllableLengths] An array of integers, uses 1-24 if empty
     * @param [selectedGroups] An array of strings, uses all groups if empty
     * @param [partsOfSpeech] An array of strings, uses all parts of speech if empty
     * @returns An array of strings or DataWord objects
     */
    public selectWordsFromSynphony(
        justWordName: boolean,
        desiredGPCs: string[],
        knownGPCs: string[],
        restrictToKnownGPCs: boolean,
        allowUpperCase?: boolean,
        syllableLengths?: number[],
        selectedGroups?: string[],
        partsOfSpeech?: string[],
    ): any[] {
        if (!selectedGroups) {
            selectedGroups = [];
            for (
                let i = 1;
                i <= theOneLanguageDataInstance.VocabularyGroups;
                i++
            )
                selectedGroups.push("group" + i);
        }

        if (!syllableLengths) {
            //using 24 as an arbitrary max number of syllables
            syllableLengths = [];
            for (let j = 1; j < 25; j++) syllableLengths.push(j);
        }

        if (!partsOfSpeech) partsOfSpeech = [];

        if (justWordName)
            return theOneLibSynphony.selectGPCWordNamesWithArrayCompare(
                desiredGPCs,
                knownGPCs,
                restrictToKnownGPCs,
                allowUpperCase,
                syllableLengths,
                selectedGroups,
                partsOfSpeech,
            );
        else
            return theOneLibSynphony.selectGPCWordsFromCache(
                desiredGPCs,
                knownGPCs,
                restrictToKnownGPCs,
                allowUpperCase,
                syllableLengths,
                selectedGroups,
                partsOfSpeech,
            );
    }

    public selectWordsFromAllowedLists(stageNumber: number): string[] {
        if (!this.synphony) {
            return []; // not loaded yet
        }
        const stages: ReaderStage[] = this.synphony.getStages(stageNumber);

        let words: string[] = [];
        for (let i = 0; i < stages.length; i++) {
            if (stages[i].allowedWords)
                words = words.concat(stages[i].allowedWords);
        }

        // we are limiting the number of words to maxAllowedWords for performance reasons
        if (words.length > this.maxAllowedWords) {
            words = words.slice(0, this.maxAllowedWords);
        }

        return words;
    }

    /**
     * Get the allowed words for the current stage and all previous stages as an array of DataWord objects
     * @param stageNumber
     * @returns An array of DataWord objects
     */
    public getAllowedWordsAsObjects(stageNumber: number): DataWord[] {
        const words: string[] = this.selectWordsFromAllowedLists(stageNumber);
        const returnVal: DataWord[] = [];

        for (let i = 0; i < words.length; i++) {
            returnVal.push(new DataWord(words[i]));
        }

        return returnVal;
    }

    /**
     * sorts the allowed words for the decodable reader tool
     * @param stageNumber
     * @returns a sorted array of the allowed words
     */
    public getAllowedWordsSorted(stageNumber: number): DataWord[] {
        const stringWords: string[] =
            this.selectWordsFromAllowedLists(stageNumber);
        switch (this.sort) {
            case SortType.alphabetic:
                stringWords.sort((a: string, b: string) => {
                    return a.localeCompare(b);
                });
                break;
            case SortType.byLength:
                stringWords.sort((a: string, b: string) => {
                    if (a.length === b.length) {
                        return a.localeCompare(b);
                    }
                    return a.length - b.length;
                });
                break;
            default:
        }
        const dataWords: DataWord[] = stringWords.map(
            (word) => new DataWord(word),
        );
        return dataWords;
    }

    /**
     * Persists the decodable-reader stage/sort and the leveled-reader level in the book.
     *
     * Does nothing while there is no toolbox on screen. We are called from wherever the
     * user changes a stage, level or sort, and those paths also run before the toolbox has
     * been built, when the values are still defaults rather than anything the user chose;
     * saving then would overwrite the book's real settings with those defaults.
     */
    public saveState(): Promise<void> {
        if (!isToolboxUiMounted()) return Promise.resolve();

        return Promise.all([
            postString(
                "editView/saveToolboxSetting",
                "state\tdecodableReader\t" +
                    "stage:" +
                    this.stageNumber +
                    ";sort:" +
                    this.sort,
            ),
            postString(
                "editView/saveToolboxSetting",
                "state\tleveledReader\t" + this.levelNumber,
            ),
        ]).then(() => undefined);
    }

    /**
     * Restores the stage/level the book was last using. Like saveState(), does nothing
     * while there is no toolbox on screen.
     */
    public restoreState(): void {
        if (!isToolboxUiMounted()) return;

        const state = new DRTState();

        if (this.hasBeenGivenAPhase) {
            // Something has already said which stage and level to show -- the user working
            // the stepper, or the tool restoring the book's saved state. We run late (the
            // synphony settings arriving are what bring us here), so seeding the defaults
            // now would undo that choice, and because we skip saving it would leave nothing
            // recorded either: the stage sprang back to 1 and Bloom never learned the user
            // had chosen 2. That is what kept the reader-tool e2e tests (Test Case IDs 441,
            // 442, 460) failing intermittently.
            return;
        }

        // when restoring state we do NOT want to save the results; things are presumably unchanged,
        // and saving the state of a new book from a template can override system defaults we have
        // not yet applied to the book.
        this.setStageNumber(state.stage, true);
        this.setLevelNumber(state.level, true);
    }

    public getAllowedWordsLists(): void {
        if (!this.synphony) return; // not loaded yet

        const stages = this.synphony.getStages();

        // remember how many we are loading so we know when we're finished
        this.allowedWordFilesRemaining = stages.length;

        stages.forEach(
            (stage, index) => {
                // BL-4184: Even if the decodable reader setup doesn't have a filename for each stage,
                // we need to ensure that execution still passes through the "if all loaded" section of
                // the setAllowedWordsListList() method.
                if (stage.allowedWordsFile) {
                    getWithConfig(
                        "readers/io/allowedWordsList",
                        { params: { fileName: stage.allowedWordsFile } },
                        (result) =>
                            this.setAllowedWordsListList(result.data, index),
                    );
                } else {
                    this.setAllowedWordsListList(undefined, index);
                }
                // During Linux testing of BL-3498, the this (_this in the TS converted to JS), in the axios.get callback was
                // undefined without this bind().  This .bind() is also the fix for BL-3496.
                // But apparently when we switched to TS v2.0, it's no longer needed
            } /*.bind(this)*/,
        );
    }

    public setAllowedWordsListList(
        fileContents: string | undefined,
        stageIndex: number,
    ): void {
        // remove this one from the count of files remaining
        this.allowedWordFilesRemaining--;

        if (fileContents && this.synphony) {
            const stages = this.synphony.getStages();
            stages[stageIndex].setAllowedWordsString(fileContents);
        }

        // if all loaded...
        if (this.allowedWordFilesRemaining < 1) {
            this.wordListLoaded = true;
            this.updateControlContents();
            this.doMarkup();
        }
    }
}

interface IReaderToolsModelHolder {
    model: ReaderToolsModel;
    ownerWindow: Window;
    ownerDocument: Document;
}

// This variable and the several functions here are designed to make sure we only have one
// instance of ReaderToolsModel. We used to do this rather simplistically by storing it in
// a global on the top window, but now that the top window belongs to the whole workspace,
// it's possible for the window that actually made the RTM to get reloaded, and then the top
// window's global will be stale. So we store the RTM in a holder object that also has
// references to the window and document that created it, and we  make a new one if
// the window or document is no longer valid.
// There's proably a better way to do this, such as the inter-frame communication we do
// to make sure there's only one CanvasElementManager,but we were looking for a minimal change.
const kReaderToolsModelHolderKey = "__bloomReaderToolsModelHolder";

function isStaleReaderToolsModelHolder(
    holder: IReaderToolsModelHolder,
): boolean {
    if (
        !holder ||
        !holder.model ||
        !holder.ownerWindow ||
        !holder.ownerDocument
    ) {
        return true;
    }

    // If the owning iframe/document was reloaded or detached, recreate from the current realm.
    if ((holder.ownerWindow as unknown as { closed?: boolean }).closed) {
        return true;
    }

    if (!holder.ownerDocument.defaultView) {
        return true;
    }

    return false;
}

function createReaderToolsModelHolder(): IReaderToolsModelHolder {
    const model = new ReaderToolsModel();
    model.initAsync(); // Start initialization asynchronously; callers can proceed.
    return {
        model,
        ownerWindow: window,
        ownerDocument: document,
    };
}

export function getTheOneReaderToolsModel(): ReaderToolsModel {
    const topWindow = top as unknown as {
        [kReaderToolsModelHolderKey]?: IReaderToolsModelHolder;
        theOneReaderToolsModel?: ReaderToolsModel;
    };

    let holder = topWindow[kReaderToolsModelHolderKey];

    if (!holder || isStaleReaderToolsModelHolder(holder)) {
        holder = createReaderToolsModelHolder();
        topWindow[kReaderToolsModelHolderKey] = holder;
    }

    // Keep legacy global in sync for any remaining callers.
    topWindow.theOneReaderToolsModel = holder.model;
    return holder.model;
}
