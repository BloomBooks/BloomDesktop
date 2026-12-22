/// <reference path="../../typings/jquery/jquery.d.ts" />
import $ from "jquery";
import {
    getTheOneToolbox,
    applyToolboxStateToUpdatedPage,
    removeToolboxMarkup,
    removeToolMarkupFromPageClone,
    stopToolPlayback,
} from "./toolbox";
import {
    scheduleMarkupUpdateAfterPaste,
    updateMarkupAfterEditorAction,
} from "./pageEditingMarkup";
import { simulateBlurOnPageFrameMouseDown } from "../../utils/menuCloseOnBlur";
import { getTheOneReaderToolsModel } from "./readers/readerToolsModel";
import { ToolBox } from "./toolbox";
import TalkingBookTool from "./talkingBook/talkingBookTool";
import "errorHandler";
import { isGamePageInPlay, setActiveDragActivityTab } from "./games/GameTool";
// The toolbox bundle's copy of bloom-player plays the game script, so only that copy can undo it.
import { withScriptedGameChangesUndone } from "bloom-player";
import { registerAllToolboxTools } from "./registerAllToolboxTools";
// Explicit imports needed so that these symbols are in local scope for the window.toolboxBundle object
import {
    beginLoadSynphonySettings,
    classifySampleTextFiles,
    getDecodableStageMatchingWords,
    getSynphonyAlwaysMatchSymbols,
    addSampleTextFilesChangedListener,
    addWordListChangedListener,
    beginSaveChangedSettings,
    makeLetterWordList,
    removeSampleTextFilesChangedListener,
    removeWordListChangedListener,
} from "./readers/readerTools";
import { activateLongPressFor } from "../js/longPressSetup";
import { IAudioRecorder } from "./talkingBook/IAudioRecorder";
import { theOneAudioRecorder } from "./talkingBook/audioRecording";
import { renderToolboxRoot } from "./ToolboxRoot";

export interface IToolboxFrameExports {
    /**
     * Loads the collection's reader settings into the one ReaderToolsModel, if they are not
     * already in the model actually in hand. Cheap when they are. (BL-16732)
     */
    beginLoadSynphonySettings(): JQueryPromise<void>;

    beginSaveChangedSettings(
        settings: import("./readers/ReaderSettings").ReaderSettings,
        previousMoreWords: string,
        previousLetters: string,
        previousUseAllowedWords?: number,
    ): Promise<void>;

    addWordListChangedListener(
        listenerNameAndContext: string,
        callback: () => void,
    ): void;

    removeWordListChangedListener(listenerNameAndContext: string): void;

    getDecodableStageMatchingWords(knownGpcs: string[]): string[];

    getSynphonyAlwaysMatchSymbols(): string[];

    classifySampleTextFiles(
        paths: string[],
    ): { path: string; validType: boolean; hasExtension: boolean }[];

    addSampleTextFilesChangedListener(
        listenerNameAndContext: string,
        callback: () => void,
    ): void;

    removeSampleTextFilesChangedListener(listenerNameAndContext: string): void;

    activateLongPressFor(jQuerySetOfMatchedElements): void;

    getTheOneToolbox(): ToolBox;

    scheduleMarkupUpdateAfterPaste(): void;
    updateMarkupAfterEditorAction(): void;

    canUndo(): boolean;
    undo(): void;
    readerToolsHandleUndoKeys(): boolean;
    restartReaderToolsHistoryIn(container: HTMLElement): void;

    applyToolboxStateToPage(): void;

    removeToolboxMarkup(): void;
    removeToolMarkupFromPageClone(pageClone: HTMLElement): void;
    withScriptedGameChangesUndone<T extends Node>(
        livePage: HTMLElement,
        action: () => T,
    ): T;
    setActiveDragActivityTab(tab: number): void;
    isGamePageInPlay(): boolean;
    stopToolPlayback(): void;
    getTheOneAudioRecorderForExportOnly(): IAudioRecorder;
    simulateBlurOnPageFrameMouseDown(): void;
}

// each of these exports shows up under this window's toolboxBundle object (see workspaceFrames.ts)
export {
    removeToolboxMarkup,
    removeToolMarkupFromPageClone,
    setActiveDragActivityTab,
    isGamePageInPlay,
    stopToolPlayback,
};
export {
    showSetupDialog,
    initializeReaderSetupDialog,
    closeSetupDialog,
} from "./readers/readerSetup/readerSetupDialog";
export {
    beginLoadSynphonySettings,
    classifySampleTextFiles,
    getDecodableStageMatchingWords,
    getSynphonyAlwaysMatchSymbols,
    addSampleTextFilesChangedListener,
    addWordListChangedListener,
    beginSaveChangedSettings,
    makeLetterWordList,
    removeSampleTextFilesChangedListener,
    removeWordListChangedListener,
} from "./readers/readerTools";
export { activateLongPressFor } from "../js/longPressSetup";
export { TalkingBookTool }; // one function is called by CSharp.

export { getTheOneToolbox };
export { scheduleMarkupUpdateAfterPaste, updateMarkupAfterEditorAction };

// Import the functions we're re-exporting so we can use them in the bundle
import {
    showSetupDialog,
    initializeReaderSetupDialog,
    closeSetupDialog,
} from "./readers/readerSetup/readerSetupDialog";

export function canUndo(): boolean {
    const readerToolsModel = getTheOneReaderToolsModel();

    return (
        readerToolsModel &&
        readerToolsModel.shouldHandleUndo() &&
        readerToolsModel.canUndo()
    );
}

/**
 * Whether the reader tools take Ctrl+Z and Ctrl+Y in a text block. Their key handler on each
 * editable claims both keys whenever a markup tool is selected (see decodableReaderTool.tsx), and
 * the page's own handlers of those keys must leave them to it then.
 */
export function readerToolsHandleUndoKeys(): boolean {
    return !!getTheOneReaderToolsModel()?.shouldHandleUndo();
}

/**
 * Starts the reader tools' undo history again if the text block it belongs to is inside
 * `container`. The inline image code calls this after a picture change (see
 * ReaderToolsModel.restartHistoryIn).
 */
export function restartReaderToolsHistoryIn(container: HTMLElement): void {
    getTheOneReaderToolsModel()?.restartHistoryIn(container);
}

export function undo() {
    const readerToolsModel = getTheOneReaderToolsModel();
    if (readerToolsModel) {
        readerToolsModel.undo();
    }
}

export function applyToolboxStateToPage() {
    applyToolboxStateToUpdatedPage();
}

// Don't use this directly, use getAudioRecorder() in audioRecording.ts instead.
export function getTheOneAudioRecorderForExportOnly(): IAudioRecorder {
    return theOneAudioRecorder;
}

export function copyLeveledReaderStatsToClipboard() {
    const readerToolsModel = getTheOneReaderToolsModel();
    if (readerToolsModel) {
        readerToolsModel.copyLeveledReaderStatsToClipboard();
    }
}

$(document).ready(() => {
    renderToolboxRoot();
    getTheOneToolbox().initialize();
});

// Make the one instance of each Toolbox class and register it with the master toolbox. The list
// lives in registerAllToolboxTools.ts, which the test harness imports as well, so there is only
// one list to keep right.
registerAllToolboxTools();

const toolboxBundle: ToolboxBundleApi = {
    getTheOneToolbox,
    scheduleMarkupUpdateAfterPaste,
    updateMarkupAfterEditorAction,
    applyToolboxStateToPage,
    removeToolboxMarkup,
    removeToolMarkupFromPageClone,
    withScriptedGameChangesUndone,
    showSetupDialog,
    initializeReaderSetupDialog,
    closeSetupDialog,
    beginLoadSynphonySettings,
    classifySampleTextFiles,
    getDecodableStageMatchingWords,
    getSynphonyAlwaysMatchSymbols,
    addSampleTextFilesChangedListener,
    addWordListChangedListener,
    beginSaveChangedSettings,
    makeLetterWordList,
    removeSampleTextFilesChangedListener,
    removeWordListChangedListener,
    activateLongPressFor,
    TalkingBookTool,
    canUndo,
    undo,
    readerToolsHandleUndoKeys,
    restartReaderToolsHistoryIn,
    setActiveDragActivityTab,
    isGamePageInPlay,
    stopToolPlayback,
    getTheOneAudioRecorderForExportOnly,
    copyLeveledReaderStatsToClipboard,
    simulateBlurOnPageFrameMouseDown,
};

window.toolboxBundle = toolboxBundle;
