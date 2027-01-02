// This class supports creating audio recordings for talking books.
// It is also used by the motion tool when previewing.
// Things currently get started when the user selects the "Talking Book Tool" item in
// the toolbox while editing. This invokes the function audioRecorder.setupForRecording()
// in this file. That code breaks the
// page's text into sentence-length spans (if not already done), makes sure each
// has an id (preserving existing ones, and using guids for new ones). The audio files
// are placed in a folder called 'audio' in the main book folder. Currently we
// save both uncompressed .wav files and compressed .mp3 files for each segment.
// Currently the actual recording is done in C#, since I can't get audio
// recording to work reliably in HTML using Gecko29. In JohnT's fork of Bloom,
// there is a branch RecordAudioInBrowserSpike in which I attempted to do this.
// It works sometimes, but often part or all of the recording is silence.
// Possible improvements:
// - Notice when a new input device is connected and automatically select it
//   (cf Palaso.Media.NAudio.RecordingDeviceIndicator)
// - Update the input device display when the current device is unplugged and a new choice made.
// - Space key as alternative to record button
// - Keyboard shortcut for Play and Next?
// - Automatically move to next page when current one is done
// - Automatically put initial selection on first unrecorded sentence
//   (or maybe on the sentence they right-clicked?)
// - Some more obvious affordance for launching the Record feature
// - Extract content of bubble HTML into its own file?
///<reference path="../../../typings/jquery/jquery.d.ts"/>
///<reference path="../../../typings/toastr/toastr.d.ts"/>

import $ from "jquery";
import { theOneLibSynphony } from "../readers/libSynphony/synphony_lib";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import { TextFragment } from "../readers/libSynphony/bloomSynphonyExtensions";
import axios, { AxiosResponse } from "axios";
import {
    get,
    getWithPromise,
    postData,
    postJson,
    postJsonAsync,
} from "../../../utils/bloomApi";
import * as toastr from "toastr";
import WebSocketManager, {
    IBloomWebSocketEvent,
} from "../../../utils/WebSocketManager";
import { getEffectiveToolId } from "../toolbox";
import * as React from "react";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import {
    IConfirmDialogProps,
    DialogResult,
} from "../../../react_components/confirmDialog";
import {
    getEditablePageBundleExports,
    getWorkspaceBundleExports,
    getToolboxBundleExports,
} from "../../js/workspaceFrames";
import PlaybackOrderControls from "../../../react_components/playbackOrderControls";
import Recordable from "./recordable";
import { getChecksum } from "./talkingBookChecksum";
import { setupImageDescriptions } from "../imageDescription/imageDescription";
import { EditableDivUtils } from "../../js/editableDivUtils";
import { createValidXhtmlUniqueId } from "../../js/xhtmlIdUtils";
import { doesNarrationExist, kAnyRecordingApiUrl } from "./audioUtils";
import { wrapWithRequestPageContentDelay } from "../../js/pageContentDelays";
import {
    hideImageDescriptions,
    showImageDescriptions,
} from "../imageDescription/imageDescriptionUtils";
import { IAudioRecorder } from "./IAudioRecorder";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";
import { RecordingMode } from "./recordingMode";
import {
    FeatureStatus,
    getFeatureStatusAsync,
} from "../../../react_components/featureStatus";
import {
    animateStyleName,
    getPageIFrame,
    getPageIframeBody,
} from "../../../utils/shared";
import jQuery from "jquery";
import {
    AudioHighlightManager,
    currentHighlightName,
} from "./audioHighlightManager";
import { TalkingBookUiState, Status } from "./TalkingBookUiState";

// ENHANCE: Replace AudioRecordingMode with this?
export enum AudioMode {
    PureSentence, // Record by Sentence, Play by Sentence
    PreTextBox, // Record by TextBox, Play by Sentence. An intermediate stage when transitioning from PureSentence -> PureTextBox
    PureTextBox, // Record by TextBox, Play by TextBox
    HardSplitTextBox, // Version 4.5 only. Record by TextBox, then split into sentences. (Each sentence has own audio file)
    SoftSplitTextBox, // Version 4.6+. Record by TextBox, then split into sentences. (The entire text box only has 1 audio file. The timings for where each sentence starts is annotated).
}

export function getAllAudioModes(): AudioMode[] {
    return [
        AudioMode.PureSentence,
        AudioMode.PreTextBox,
        AudioMode.PureTextBox,
        AudioMode.HardSplitTextBox,
        AudioMode.SoftSplitTextBox,
    ];
}

const kWebsocketContext = "audio-recording";
const kSegmentClass = "bloom-highlightSegment";
const kAudioSentence = "audio-sentence"; // Even though these can now encompass more than strict sentences, we continue to use this class name for backwards compatability reasons
const kAudioSentenceClassSelector = "." + kAudioSentence;
const kBloomEditableTextBoxClass = "bloom-editable";
const kBloomEditableTextBoxSelector = "div.bloom-editable";
const kBloomTranslationGroupClass = "bloom-translationGroup";
const kBloomVisibleClass = "bloom-visibility-code-on";

// Identifies the page-save delay this tool registers while an import is writing to the page.
const kImportRecordingDelayId = "importRecording";

const kEndTimeAttributeName: string = "data-audioRecordingEndTimes";
const kPlaybackOrderContainerClass: string =
    "bloom-playbackOrderControlsContainer";

interface IPlaybackOrderInfo {
    containerDiv: HTMLDivElement;
    sourceTranslationGroup: HTMLDivElement;
    myPosition: number;
}

interface ISetHighlightParams {
    newElement: Element;
    shouldScrollToElement: boolean;
    suppressHighlightIfNoAudio?: boolean;
    oldElement?: Element | null | undefined; // Optional. Provides some minor optimization if set.
    forceRedisplay?: boolean; // optional. If true, reset higlight even if selected element unchanged.
}

// use this function to get the one and only audio recorder from the right iframe
export function getAudioRecorder(): IAudioRecorder {
    const toolboxBundleExports = getToolboxBundleExports();
    const result = toolboxBundleExports
        ? toolboxBundleExports.getTheOneAudioRecorderForExportOnly()
        : // there might be a startup situation where it still gets the wrong one,
          // but we are using getAudioRecorder to replace instances of theOneAudioRecorder in code
          // and decided this was safer than returning undefined
          theOneAudioRecorder;
    return result;
}

// Terminology //
// AudioSegment: the smallest unit of text to playback at a time.
// CurrentTextBox: The text box (div) which is either currently highlighted itself or contains the currently highlighted element. CurrentTextBox never points to a audio-sentence span.
// CurrentDiv: synonymous with CurrentTextBox
// CurrentHighlight: The element which is currently highlighted. It could be either a div or a sentence (or etc., in the future)
// CurrentElement: synonymous with CurrentHighlight
// Actively focused: Means that it has the UI focus e.g. the mouse has selected it
// Active: See "actively focused."
// Focused: See "actively focused."
// Selected: Means that the element is selected, e.g. it will be highlighted during the next stable state. However, it might not be currently highlighted YET.

// How far apart two lengths of the same recording may be and still count as the same length
// (AudioRecording.noteDuration). Bloom's C# and the browser measured the same .mp3 files 0.024 s
// to 0.051 s apart; an mp3 frame at 44.1 kHz lasts 0.026 s.
const kDurationToleranceSeconds = 0.06;

// A sentence that was marked up for audio before a text box is split into sentences again:
// its span's id and recording checksum, and where the span's text starts and ends in the box's text.
interface SavedRecording {
    id: string | undefined;
    md5: string | undefined;
    start: number;
    end: number;
}

// A new sentence of a text box being split again, with what attachSavedRecordings compares.
interface SentenceToMatch {
    fragment: TextFragment;
    md5: string;
    md5WithoutBreaks: string;
    start: number;
    end: number;
}

// TODO: Maybe a lot of this code should move to TalkingBook.ts (regarding the tool) instead of AudioRecording.ts (regarding recording/playing the audio files)
export default class AudioRecording implements IAudioRecorder {
    private recording: boolean;
    private levelCanvas: HTMLCanvasElement | null = null;
    private currentAudioId: string;
    // When we are playing audio, this holds the segments we haven't yet finished playing, including the one currently playing.
    // Thus, when it's empty we are not playing audio at all
    // The elements are in reverse order (so the one playing currently or to play next is at the end and can be efficiently popped)
    private elementsToPlayConsecutivelyStack: Element[] = [];
    // When playing a whole-text-box recording, this is a list of the sentence elements to highlight and the time when each starts,
    // again in reverse order (current/next to play is last).
    private subElementsWithTimings: [Element, number][] = [];
    private currentAudioSessionNum: number = 0;
    private awaitingNewRecording: boolean;

    // Tracks which element currently has the audio highlight (replaces DOM-based kAudioCurrent class lookup).
    private highlightedElement: HTMLElement | null = null;

    // The page body that handleNewPageReady() last set up, so that a repeated call for the same
    // page can tell it is one. handleToolHiding() clears it.
    private pageBodySetUp?: HTMLElement;

    private showingImageDescriptions: boolean;
    public recordingMode: RecordingMode;
    private haveAudio: boolean;
    private inShowPlaybackOrderMode: boolean = false;
    private wholeTextBoxAudioFeatureStatus: FeatureStatus | undefined;

    // Corresponds to the collection default recording mode which we would theoretically get via async call to C# API
    // This is rather annoying because then we have async calls being introduced all over the place.
    // This seems rather unnecessary considering that:
    //   1) It's not even that important to solve the consistency problem and get the accurate value
    //   2) this is probably the only writer, which would greatly simplify the consistency problem of maintaining an accurate 2nd cached copy which can be accessed synchronously
    // Therefore, decided to use a cached copy instead.
    private cachedCollectionDefaultRecordingMode: RecordingMode;

    // Is the Talking Book TOOL running -- expanded, with the toolbox showing? It says nothing
    // about whether this class is playing or recording at the moment.
    //
    // An AudioRecording does not belong to one tool: the Motion and Music tools each make one
    // of their own to preview narration (motionTool.tsx, musicToolControls.tsx). On those
    // instances this stays false, because only the Talking Book tool's lifecycle touches it --
    // setupForRecordingAsync() sets it, handleToolHiding() clears it.
    //
    // It is the reliable signal for "is that tool running": getEffectiveToolId() can still
    // answer "talkingBook" for a moment after the tool has gone. toolboxState.ts has the
    // vocabulary.
    private isTalkingBookToolRunning: boolean;

    // map<string, string[]> from a sentence to the desired IDs for that span (instead of using a new, dynamically generated one)
    // We have a string[] representing the IdList instead of just a string ID because a text box could potentially contain the same sentence multiple times.
    private sentenceToIdListMap: object = {};
    public __testonly__sentenceToIdListMap = this.sentenceToIdListMap; // Exposing it for unit tests. Not meant for public use.

    private playbackOrderCache: IPlaybackOrderInfo[] = [];
    private audioHighlightManager = new AudioHighlightManager();

    // Incremented each time setHighlightToAsync starts. During page setup several rounds of it
    // can overlap (newPageReady fires twice, and a quick page change can leave the previous
    // page's setup chain still running); after the await inside it, each round checks this to
    // see whether it has been superseded and should do nothing (BL-15300 highlight flash).
    private setHighlightSession = 0;

    constructor(maySetHighlight: boolean = true) {
        // Initialize to Unknown (as opposed to setting to the default Sentence) so we can identify
        // when we need to fetch from Collection Settings vs. when it's already set.
        this.recordingMode = RecordingMode.Unknown;

        this.updateInputDeviceDisplay();
        this.updateDisplay(maySetHighlight); // review is the the best time?
    }

    // Class method called by exported function of the same name.
    // Only called the first time the Toolbox is opened for this book during this Editing session.
    public async initializeTalkingBookToolAsync(): Promise<void> {
        toastr.options.positionClass = "toast-toolbox-bottom";
        toastr.options.timeOut = 10000;
        toastr.options.preventDuplicates = true;

        this.wholeTextBoxAudioFeatureStatus =
            await getFeatureStatusAsync("WholeTextBoxAudio");

        return this.pullDefaultRecordingModeAsync();
    }

    // holds the state setter function provided by the React talking book
    // tool controls, so that state is updated and the talking book component
    // rerenders whenever this is called
    private stateListener?: (state: TalkingBookUiState) => void;

    // the engine's version of the uiState for the talking book tool,
    // to be modified and used by the engine. The React tool's version
    // is set to match this one whenever stateListener is called
    public uiState: TalkingBookUiState = {
        buttons: {
            record: Status.Enabled,
            play: Status.Disabled,
            split: Status.Disabled,
            next: Status.Disabled,
            prev: Status.Disabled,
            clear: Status.Disabled,
            listen: Status.Disabled,
        },
        recordingMode: RecordingMode.Unknown,
        cursorIsInRecordableBox: false,
        haveACurrentTextboxModeRecording: false,
        inShowPlaybackOrderMode: false,
        showingImageDescriptions: false,
        shouldShowDeviceMenu: false,
        audioDevices: [],
    };

    // this is where the state setter gets put into stateListener
    public registerStateListener(
        listener: (state: TalkingBookUiState) => void,
    ): () => void {
        this.stateListener = listener;
        listener(this.getTalkingBookUiState());
        return () => {
            if (this.stateListener === listener) {
                this.stateListener = undefined;
            }
        };
    }

    // whenever the engine has changed its version of the uiState,
    // we need to update the React tool's state accordingly and rerender
    // it. So, call this function.
    private notifyStateChanged(): void {
        this.stateListener?.(this.getTalkingBookUiState());
    }

    public getTalkingBookUiState(): TalkingBookUiState {
        return {
            ...this.uiState,
            buttons: { ...this.uiState.buttons },
            inputDevice: this.uiState.inputDevice
                ? { ...this.uiState.inputDevice }
                : undefined,
            audioDevices: [...this.uiState.audioDevices],
        };
    }

    // The DOM node we last attached media-event handlers to. Used to detect when
    // the toolbox has re-hydrated and replaced the #player element.
    private wiredPlayer: HTMLMediaElement | null = null;

    private getMediaPlayer(): HTMLMediaElement {
        let player = document.getElementById(
            "player",
        ) as HTMLMediaElement | null;

        if (!player) {
            player = document.createElement("audio");
            player.id = "player";
            player.preload = "none";
            player.style.display = "none";
            document.body.appendChild(player);
        }

        // If the element was replaced (e.g. by toolbox re-hydration), its media-event
        // handlers were lost; re-attach them. Property assignment is idempotent, so
        // re-wiring the same node would be harmless, but the guard avoids redundant work.
        if (player !== this.wiredPlayer) {
            this.wirePlayerHandlers(player);
            this.wiredPlayer = player;
        }

        return player;
    }

    private wirePlayerHandlers(player: HTMLMediaElement): void {
        // The following speeds playback, ensures we get the durationchange event.
        player.setAttribute("preload", "auto");

        player.onerror = () => {
            if (this.playingAudio()) {
                // during a "listen", we walk through each segment, but some (or all) may not have audio
                this.playEndedAsync(); //move to the next one
            } else if (this.awaitingNewRecording) {
                // file may not have been created yet. Try again.
                // ENHANCE: Maybe it shouldn't try it an infinte number of times.
                this.updatePlayerStatus();
            }
            // A previous version did a toast here. However, the auto-preload which we set up to help
            // us update durations causes an error to be raised for all nonexistent audio files; it
            // may just be because we haven't recorded it yet. A toast for that is excessive.
            // We could possibly arrange for a toast if we get an error while actually playing,
            // but it seems very unlikely.
        };
        player.onended = () => this.playEndedAsync();
        player.ondurationchange = () => this.durationChanged();
    }

    // Updates our cached version of the default recording mode with the version from the Bloom API Server.
    // Returns a promise, which you can attach callbacks to that will run after this function updates the cached version
    public async pullDefaultRecordingModeAsync(): Promise<void> {
        try {
            const result: void | AxiosResponse<any> = await getWithPromise(
                "talkingBook/defaultAudioRecordingMode",
            );

            if (!result) {
                // It returned void, which means an error
                this.cachedCollectionDefaultRecordingMode =
                    RecordingMode.Sentence;
            }

            const axiosResponse = result as AxiosResponse<any>;
            this.cachedCollectionDefaultRecordingMode =
                AudioRecording.getAudioRecordingModeWithDefaultFromString(
                    axiosResponse.data,
                );
        } catch {
            // The Bloom API call might not succeed... especially in the unit tests.
            // If so, just fallback to some reasonable default instead. Instead of propagating an error.
            this.cachedCollectionDefaultRecordingMode = RecordingMode.Sentence;
        }
    }

    public playingAudio(): boolean {
        return (
            this.elementsToPlayConsecutivelyStack &&
            this.elementsToPlayConsecutivelyStack.length > 0
        );
    }

    // Sets up member variables for audio recording mode
    //
    // Precondition: Assumes that all initialization of collection-dependent settings has already been done.
    public initializeAudioRecordingMode() {
        const currentTextBox = this.getCurrentTextBox();

        this.recordingMode = this.getRecordingModeOfTextBox(currentTextBox);
        if (this.recordingMode === RecordingMode.Unknown) {
            this.recordingMode = RecordingMode.Sentence;
        }

        this.updateDisplay();
    }

    // Given a text box, determines its recording mode.
    // If explicitly persisted, that value will be used. But if not, will perform a series of fallback checks.
    private getRecordingModeOfTextBox(
        textBoxDiv: Element | null,
    ): RecordingMode {
        if (textBoxDiv) {
            if (this.mustTreatAsSentenceMode(textBoxDiv)) {
                return RecordingMode.Sentence;
            }

            // First, attempt to determine it from the text box's explicitly specified value if possible.
            const audioRecordingModeStr = textBoxDiv.getAttribute(
                "data-audiorecordingmode",
            );

            const recordingMode =
                AudioRecording.getAudioRecordingModeFromString(
                    audioRecordingModeStr,
                );
            if (recordingMode !== RecordingMode.Unknown) {
                return recordingMode;
            }
        }

        const pageDocBody = this.getPageDocBody();
        if (pageDocBody) {
            const firstWithRecordingMode = pageDocBody.querySelector(
                "[data-audiorecordingmode]",
            );
            if (firstWithRecordingMode) {
                // For a text box that doesn't already have mode specified, first fallback is to make it the same as another text box on the page that does have it
                const audioRecordingModeStr =
                    firstWithRecordingMode.getAttribute(
                        "data-audiorecordingmode",
                    );

                const recordingMode =
                    AudioRecording.getAudioRecordingModeFromString(
                        audioRecordingModeStr,
                    );
                if (recordingMode != RecordingMode.Unknown) {
                    return recordingMode;
                }
            }

            if (pageDocBody.querySelector("span." + kAudioSentence)) {
                // This may happen when loading books from 4.3 or earlier that already have text recorded,
                // and is especially important if the collection default is set to anything other than Sentence.
                return RecordingMode.Sentence;
            }
        }

        // We are not sure what it should be.
        // So, check what the collection default has to say
        // Precondition: Assumes this class is the only writer, and doesn't bother attempting to retrieve from API or pull in the changes for next time
        return this.cachedCollectionDefaultRecordingMode;
    }

    // True for a text box that is marked up by sentence, whatever its saved mode, when the
    // subscription does not allow recording by whole text box.
    private mustTreatAsSentenceMode(textBox: Element): boolean {
        return (
            this.isWholeTextBoxRecordingDisabled() &&
            !textBox.classList.contains(kAudioSentence) &&
            !!textBox.querySelector("span." + kAudioSentence)
        );
    }

    // True for a text box that mustTreatAsSentenceMode, but whose saved mode is TextBox.
    private isSentenceBoxSavedAsTextBox(textBox: Element): boolean {
        return (
            textBox.getAttribute("data-audiorecordingmode") ===
                RecordingMode.TextBox && this.mustTreatAsSentenceMode(textBox)
        );
    }

    // Typecast from string to AudioRecordingMode.
    public static getAudioRecordingModeFromString(
        audioRecordingModeStr: string | null,
    ): RecordingMode {
        if (audioRecordingModeStr && audioRecordingModeStr in RecordingMode) {
            return <RecordingMode>audioRecordingModeStr;
        } else {
            return RecordingMode.Unknown;
        }
    }

    // Typecast from string to AudioRecordingMode, but if it would return Unknown, return the default value instead.
    public static getAudioRecordingModeWithDefaultFromString(
        audioRecordingModeStr: string | null,
        defaultRecordingMode: RecordingMode = RecordingMode.Sentence,
    ): RecordingMode {
        let recordingMode = AudioRecording.getAudioRecordingModeFromString(
            audioRecordingModeStr,
        );

        if (recordingMode == RecordingMode.Unknown) {
            recordingMode = defaultRecordingMode;
        }

        return recordingMode;
    }

    public setupForListen() {
        // Another tool may have replaced #player handlers; force this instance to re-wire its own.
        this.wiredPlayer = null;
        this.getMediaPlayer();
    }

    // Called by TalkingBookModel.showTool() when a different tool is added/chosen or when the toolbox is re-opened,
    // but not when a new page is added
    // This function should contain only work that needs to be done when the tool is opened.
    // Initialization that happens for a new page should happen in newPageReady instead.
    public async setupForRecordingAsync(): Promise<void> {
        this.isTalkingBookToolRunning = true;

        this.updateInputDeviceDisplay();

        // Add these listeners even if there's currently no editables.
        // It's possible that your page starts with no editables, then you open the Talking Book Tool (and this method runs),
        // then the user changes the layout to add a text box, and then...
        // you'll want your listeners to have been set up already.
        this.addAudioLevelListener();
        this.addMicErrorListener();
    }

    // Called when the Talking Book Tool is chosen.
    public addAudioLevelListener(): void {
        WebSocketManager.removeListener(
            kWebsocketContext,
            this.audioLevelListener,
        );
        WebSocketManager.addListener(
            kWebsocketContext,
            this.audioLevelListener,
        );
    }

    private audioLevelListener = (e: IBloomWebSocketEvent) => {
        if (e.id === "peakAudioLevel")
            this.setStaticPeakLevel(e.message ? e.message : "");
    };

    public addMicErrorListener(): void {
        WebSocketManager.removeListener(
            kWebsocketContext,
            this.micErrorListener,
        );
        WebSocketManager.addListener(kWebsocketContext, this.micErrorListener);
    }

    private micErrorListener = (e: IBloomWebSocketEvent) => {
        if (e.id === "recordingStartError" || e.id === "monitoringStartError") {
            toastr.error(e.message ? e.message : "");
        }
        // Don't disable recording for a monitoring error, as right now when switching mics we may
        // kick off monitoring for the wrong mic
        if (e.id === "recordingStartError") {
            this.recording = false;
            this.setStatus("record", Status.Disabled);
        }
    };

    // Called by TalkingBookModel.detachFromPage(), which is called when changing tools, hiding the toolbox,
    // or saving (leaving) pages.
    public removeRecordingSetup() {
        // NB: deliberately do NOT clear the current highlight here. detachFromPage also runs
        // during the periodic save-the-page cycle while the user stays on the page; clearing
        // made the highlight blink off for the detach/reattach interval (BL-15300). Nothing
        // needs cleaning for the save: the ::highlight registry is not part of the DOM, and
        // the icon marker is a bloom-ui element, which the save pipeline strips. When the tool
        // is really going away, handleToolHiding() clears the highlight; when the page is
        // going away, the highlight dies with its document.
        const page = this.getPageDocBodyJQuery();
        if (this.inShowPlaybackOrderMode) {
            // We are removing the UI because we're changing tools or pages, but we want to leave
            // the checkbox checked for the next time this tool runs, so it will turn on the
            // playback order UI again. The 'true' param tells the method to leave the checkbox checked.
            this.removePlaybackOrderUi(<HTMLElement>page[0], true);
        }

        // In case of the Play -> Pause -> change page.
        this.refreshAudioTextHighlights();
    }

    public stopListeningForLevels() {
        axios.post("/bloom/api/audio/stopMonitoring");
        WebSocketManager.closeSocket(kWebsocketContext);
    }

    private isPlaybackOrderSpecified(): boolean {
        const body = this.getPageDocBody();
        if (!body) {
            return false;
        }
        const visibleGroups = this.getVisibleTranslationGroups(body);
        for (let i = 0; i < visibleGroups.length; i++) {
            const div = visibleGroups[i];
            const tabindexAttr = div.getAttribute("tabindex");
            if (tabindexAttr && parseInt(tabindexAttr) > 0) {
                // We consider that ANY positive tabindex means playback order has been specified at some point.
                return true;
            }
        }
        return false;
    }

    // We now do recording in all editable divs that are visible.
    // This should NOT restrict to ones that already contain audio-sentence spans.
    // BL-5575 But we don't (at this time) want to record comprehension questions.
    // And BL-5457: Check that we actually have recordable text in the divs we return.
    // And now (BL-7883) we want to optionally order the divs by the tabindex attribute
    // on their parent translationGroup div.
    // And also (BL-8515) filter out image description text, if that tool is not running.
    private getRecordableDivs(
        includeCheckForText: boolean = true,
        includeCheckForPlaybackOrder: boolean = true,
        includeCheckForTempHidden: boolean = true,
    ): HTMLElement[] {
        const pageBody = this.getPageDocBody();
        if (!pageBody) {
            return []; // shouldn't happen
        }
        const editableDivs = Array.from(
            // requiring the visible class reduces the filtering we need to do, but also,
            // some elements (currently in Bloom Games) are visible as placeholders
            // when the main element is empty, and we don't want to record those.
            pageBody.getElementsByClassName(
                kBloomEditableTextBoxClass + " " + kBloomVisibleClass,
            ),
            (elem) => <HTMLElement>elem,
        );
        const recordableDivs = editableDivs.filter((elt) => {
            return this.isRecordableDiv(
                elt,
                includeCheckForText,
                includeCheckForTempHidden,
            );
        });

        if (!includeCheckForPlaybackOrder || !this.isPlaybackOrderSpecified()) {
            return recordableDivs;
        }
        return this.sortByTabindex(recordableDivs);
    }

    // Param 'recordableDivs' is an array of bloom-editable divs. This function serves
    // to sort that by the containing translationGroup's tabindex attribute (if it exists).
    // Divs inside of translationGroups that do NOT have a tabindex will be sorted to the bottom.
    private sortByTabindex(recordableDivs: HTMLElement[]): HTMLElement[] {
        return recordableDivs.sort((a, b) => {
            return this.getContainerTabindex(a) - this.getContainerTabindex(b);
        });
    }

    // Looks for an ancestor that is a translationGroup. If it doesn't find one, or if
    // the translationGroup doesn't have a tabindex attribute, it returns 0, otherwise
    // it returns the tabindex as a number.
    private getContainerTabindex(recordableDiv: HTMLElement): number {
        const translationGroup = recordableDiv.closest(
            "." + kBloomTranslationGroupClass,
        );
        if (!translationGroup) {
            return 0; // something went wrong? xMatter bloom-editable?
        }
        const tabindexString = translationGroup.getAttribute("tabindex");
        if (!tabindexString) {
            return 999; // We want divs with no tabindex to sort to the bottom
        }
        return parseInt(tabindexString);
    }

    // Used by getRecordableDivs() and anyone else who wants to know if a given div is recordable.
    public isRecordableDiv(
        element: Element | null,
        includeCheckForText: boolean = true,
        includeCheckForTempHidden: boolean = true,
    ): boolean {
        if (
            element?.nodeName !== "DIV" ||
            !element.classList.contains(kBloomEditableTextBoxClass)
        ) {
            return false;
        }

        if (element.parentElement?.classList.contains("bloom-noAudio")) {
            return false;
        }
        // Copies in game targets are not recordable
        if (element.closest("[data-target-of]")) {
            return false;
        }
        if (
            !element.parentElement?.classList.contains(
                kBloomTranslationGroupClass,
            )
        ) {
            // We were getting copies from qtips
            return false;
        }

        if (!this.isVisible(element, includeCheckForTempHidden)) {
            return false;
        }

        if (!includeCheckForText) {
            return true;
        }
        return this.stringToSentences(element!.innerHTML).some((frag) => {
            return this.isRecordable(frag);
        });
    }

    private isVisible(
        elem: Element,
        includeCheckForTempHidden: boolean = true,
    ) {
        if (EditableDivUtils.isInHiddenLanguageBlock(elem)) {
            return false;
        }
        if (!includeCheckForTempHidden) {
            return true;
        }
        const transgroup = elem.closest(".bloom-translationGroup");
        if (transgroup) {
            if (transgroup.classList.contains("box-header-off")) {
                return false;
            }
        }
        return true;
    }

    private containsAnyAudioElements(): boolean {
        return this.getAudioElements().length > 0;
    }

    private getAudioElements(
        includeCheckForTempHidden: boolean = true,
    ): HTMLElement[] {
        // Starting with the recordable divs, get all of these or their descendants that have
        // the 'kAudioSentence' class. We now need to maintain the order that was given to us
        // by getRecordableDivs().
        const recordableDivs = this.getRecordableDivs(
            true,
            true,
            includeCheckForTempHidden,
        );
        let result: HTMLElement[] = [];
        recordableDivs.forEach((div) => {
            if (div.classList.contains(kAudioSentence)) {
                result.push(div);
            } else {
                const childElems = Array.from(
                    div.getElementsByClassName(kAudioSentence),
                    (elem) => <HTMLElement>elem,
                );
                result = result.concat(childElems);
            }
        });
        return result;
    }

    private doesElementContainAnyAudioElements(element: Element): boolean {
        return (
            element.classList.contains(kAudioSentence) ||
            element.getElementsByClassName(kAudioSentence).length > 0
        );
    }

    // In case play is currently paused, end that state, typically because we are doing another command.
    private resetAudioIfPaused(): void {
        this.getMediaPlayer().currentTime = 0;
        this.elementsToPlayConsecutivelyStack = [];
        this.subElementsWithTimings = [];
        this.currentAudioSessionNum++;
    }

    public async moveToNextAudioElement(): Promise<void> {
        toastr.clear();

        const next = this.getNextAudioElement();
        if (!next) return;

        this.resetAudioIfPaused();

        await this.setSoundAndHighlightAsync({
            newElement: next,
            shouldScrollToElement: true,
        });
        return this.changeStateAndSetExpectedAsync("record");
    }

    public async moveToPrevAudioElementAsync(): Promise<void> {
        toastr.clear();
        const prev = this.getPreviousAudioElement();
        if (prev == null) return;

        this.resetAudioIfPaused();

        await this.setSoundAndHighlightAsync({
            newElement: prev,
            shouldScrollToElement: true,
        });
        return this.changeStateAndSetExpectedAsync("record"); // Enhance: I think it'd actually be better to dynamically assign Expected based on what audio is available etc., instead of based on state transitions. Especially when doing Prev.
    }

    // Gets the next audio element to be recorded
    public getNextAudioElement(): Element | null {
        return this.incrementAudioElementIndex();
    }

    // Gets the previous audio element to be recorded
    public getPreviousAudioElement(): Element | null {
        const traverseReverse = true;
        return this.incrementAudioElementIndex(traverseReverse);
    }

    // Advances (or rewinds) through the audio elements by 1.  (Doesn't modify anything)
    private incrementAudioElementIndex(
        isTraverseInReverseOn: boolean = false,
    ): Element | null {
        const currentTextBox = this.getCurrentTextBox();
        if (!currentTextBox) return null;

        if (this.recordingMode === RecordingMode.TextBox) {
            return this.incrementAudioElementIndexForTextBoxMode(
                isTraverseInReverseOn,
                currentTextBox,
            );
        } else {
            return this.incrementAudioElementIndexForSentenceMode(
                isTraverseInReverseOn,
                currentTextBox,
            );
        }
    }

    // Returns the next audio element in the specified direction. (Doesn't modify anything)
    private incrementAudioElementIndexForTextBoxMode(
        isTraverseInReverseOn: boolean,
        currentTextBox: Element,
    ): Element | null {
        // This means we need to go to the next text box, and then determine the right Recording segment.

        const incrementAmount = isTraverseInReverseOn ? -1 : 1;

        // Careful! Even though the Recording Mode is text box, current can be a Sentence... use currentTextBox instead
        const allTextBoxes = this.getRecordableDivs(false, true);
        const currentIndex = allTextBoxes.indexOf(<HTMLElement>currentTextBox);
        console.assert(currentIndex >= 0);
        if (currentIndex < 0) {
            return null;
        }

        // Loop in the appropriate direction until we can find a text box that actually contains an audio-sentence.
        // (This allows it to skip over empty text boxes, which would otherwise return null and end navigation using the arrow buttons).
        let nextTextBoxIndex: number = currentIndex;
        let nextTextBox: Element;

        do {
            nextTextBoxIndex += incrementAmount;

            if (
                nextTextBoxIndex < 0 ||
                nextTextBoxIndex >= allTextBoxes.length
            ) {
                return null;
            }
            nextTextBox = allTextBoxes[nextTextBoxIndex];
        } while (!this.doesElementContainAnyAudioElements(nextTextBox));

        return this.getNextRecordingSegment(nextTextBox, isTraverseInReverseOn);
    }

    private incrementAudioElementIndexForSentenceMode(
        isTraverseInReverseOn: boolean,
        currentTextBox: Element,
    ): Element | null {
        // Enhance: Maybe this would be safer to advance/rewind to the next SPAN instead of next audio-sentence.

        const incrementAmount = isTraverseInReverseOn ? -1 : 1;
        const currentItem = this.highlightedElement;
        if (!currentItem) {
            return null;
        }

        // Find the next segment to be PLAYED.
        const audioElts = this.getAudioElements();
        if (audioElts.length === 0) {
            return null;
        }
        const nextIndex = audioElts.indexOf(currentItem) + incrementAmount;
        if (nextIndex < 0 || nextIndex >= audioElts.length) {
            return null;
        }
        const nextElement = audioElts[nextIndex];

        // Now find the text box of the next segment to be played.
        const nextTextBox = this.getTextBoxOfElement(nextElement);
        if (!nextTextBox) {
            console.assert(false, "nextTextBox not found.");
            return null;
        }

        if (currentTextBox === nextTextBox) {
            // Same Text Box: This case is easy because the next mode is guaranteed to be the same as the current mode.
            return nextElement;
        } else {
            // Different text box. Do some logic to figure out exactly which element should be played based on the mode and direction.
            return this.getRecordingModeOfTextBox(nextTextBox) ==
                RecordingMode.TextBox
                ? nextTextBox
                : nextElement;
        }
    }

    // Get the next recording segment when moving to the specified different text box. Depending on that box's mode, it may be the box itself, or its first or last segment.
    //
    // nextTextBox: The text box expected to contain the next recording segment.
    // isTraverseInReverseOn: false if going forwards, which implies next segment is the first segment within {nextTextBox}). True if going backwards (in reverse), which implies next segment is the last segment within {nextTextBox}
    //
    // Returns the next recording segment if it is inside {nextTextBox}, or null if {nextTextBox} does not contain any recording segments.
    private getNextRecordingSegment(
        nextTextBox: Element,
        isTraverseInReverseOn: boolean,
    ): Element | null {
        const nextRecordingMode = this.getRecordingModeOfTextBox(nextTextBox);

        if (nextRecordingMode == RecordingMode.TextBox) {
            return nextTextBox;
        } else {
            // That is, NextRecordingMode = Sentence
            const nextDivAudioSegments =
                this.getAudioSegmentsWithinElement(nextTextBox);
            if (nextDivAudioSegments.length <= 0) {
                return null;
            }

            // Set index to the 0th sentence (going forward) or the last sentence (going reverse) accordingly.
            const sentenceIndex = isTraverseInReverseOn
                ? nextDivAudioSegments.length - 1
                : 0;
            const nextDivFirstSentence = nextDivAudioSegments[sentenceIndex];
            return nextDivFirstSentence;
        }
    }

    private removeAudioCurrentFromPageDocBody() {
        const pageDocBody = this.getPageDocBody();
        if (pageDocBody) {
            this.removeAudioCurrent(pageDocBody);
        }

        this.audioHighlightManager.clearAllManagedHighlights(
            pageDocBody ?? undefined,
        );
    }

    private removeAudioCurrent(parentElement: Element) {
        if (
            this.highlightedElement &&
            parentElement.contains(this.highlightedElement)
        ) {
            this.highlightedElement = null;
        }

        this.updateIconMarker(null);
    }

    // I'm not sure why the effective tool id being falsy should count as "true" but that's
    // how some old code
    // in setSoundAndHighlightAsync was written. It might be because when we're first showing
    // the toolbox, the default talking book tool starts being initialized before we actually
    // set what getEffectiveToolId() is looking for.
    // This used to be isTalkingBookToolActive, but the motion tool also plays audio
    // when previewing.
    private doesEffectiveToolPlayAudio(): boolean {
        const effectiveToolId = getEffectiveToolId();
        return (
            effectiveToolId === "talkingBook" ||
            effectiveToolId === "motion" ||
            (!effectiveToolId && this.isTalkingBookToolRunning)
        );
    }

    public async setSoundAndHighlightAsync(
        setHighlightParams: ISetHighlightParams,
    ): Promise<void> {
        // Check that the tool in effect is not something other than "talkingBook". A page
        // can specify a tool it wants to be open initially when it first loads.
        // The multiple asynchronous calls during page loading can result in the wrong
        // tool getting the "newPageReady" method called when the new page specifies a
        // different tool to be activated.  This is the simplest fix that I've found.
        // See BL-14434.
        if (!this.doesEffectiveToolPlayAudio()) return;

        // Note: setHighlightToAsync() should be run first so that ui-audioCurrent points to the correct element when setSoundFrom() is run.
        await this.setHighlightToAsync(setHighlightParams);
        this.setSoundFrom(setHighlightParams.newElement);
    }

    // Changes the visually highlighted element (i.e, the element corresponding to .ui-audioCurrent) to the specified element.
    private async setHighlightToAsync({
        newElement,
        // If true, causes the element to be scrolled into view in addition to being highlighted.
        // Our general philosophy/recommendation about when this should be true is when it's clear the user is interacting with the Talking Book tool,
        // it's ok to scroll it into view.  If they're going to record it/etc., they'll probably want to read it too.
        // However, when the Talking Book tool opens automatically upon opening a book or upon opening the toolbox, it's not very clear whether
        // it's desirable to scroll the element into view. For now, the philosophy is that it should not be scrolled into view at those times.
        // Also, don't scroll while the user is typing: 1) something else already takes care of that well and
        // 2) in Record by Sentence mode, it's easily possible for the current highlight to be the 1st span while the user is typing into the last span.
        shouldScrollToElement,
        suppressHighlightIfNoAudio,
        oldElement, // Optional. Provides some minor optimization if set.
        forceRedisplay,
    }: ISetHighlightParams): Promise<void> {
        // This is a last-ditch defense against something async turning the hightlight on
        // after we have switched to a different tool.
        if (!this.doesEffectiveToolPlayAudio()) {
            return;
        }

        if (!oldElement) {
            oldElement = this.getCurrentHighlight();
        }

        const visible = this.isVisible(newElement);
        const inAnimation = newElement.closest("." + animateStyleName);

        // This should happen even if oldElement and newElement are the same.
        // e.g. the user could navigate (with arrows or mousewheel) such that oldElement is out of view, then press Play.
        // It would be worthwhile to scroll it back into view in that case.
        // However, we don't want it for elements that are part of an animation, because it makes the animation jerk.
        if (shouldScrollToElement && visible && !inAnimation) {
            // This stops us trying to scroll into view elements being played back in
            // a motion preview. (We don't want to make isVisible return false for this case,
            // because then the elements won't be played back at all.)
            const page = newElement.closest(".bloom-page");
            if (
                !page ||
                window.getComputedStyle(page).visibility !== "hidden"
            ) {
                this.scrollElementIntoView(newElement);
            }
        }

        if (oldElement === newElement && !forceRedisplay) {
            // The current element is unchanged, so avoid tearing down and rebuilding anything in the DOM.
            // We still need to refresh the custom-highlight pseudoelement state so yellow/split highlights stay in sync without a flash.
            this.refreshAudioTextHighlights(newElement);
            return;
        }

        const session = ++this.setHighlightSession;

        if (!this.inShowPlaybackOrderMode) {
            // It's good for this to happen before awaiting the subsequent async behavior,
            // especially if the caller doesn't await this function.
            // This allows us to generally represent the correct current element immediately.
            this.highlightedElement = newElement as HTMLElement;
            if (!this.listening) {
                // We don't need to mess with the canvas element focus while listening, and especially,
                // if we're doing a motion preview we don't want to see the edit controls there.
                getCanvasElementManager()?.setActiveElementToClosest(
                    newElement as HTMLElement,
                );
            }
        }

        let suppressHighlight = false;
        if (suppressHighlightIfNoAudio && visible) {
            try {
                const response: AxiosResponse<any> = await axios.get(
                    "/bloom/api/audio/checkForSegment?id=" + newElement.id,
                );
                suppressHighlight = response.data !== "exists";
            } catch (error) {
                //server couldn't find it, so leave it unhighlighted
                toastr.error(
                    "Error checking on audio file " +
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        (error as any)?.response?.statusText,
                );
                suppressHighlight = true;
            }
        }

        if (session !== this.setHighlightSession) {
            // While we awaited, another call started moving the highlight somewhere else;
            // let that newer call win rather than clobbering (and visibly re-flashing) it.
            return;
        }

        // Clear the old highlight (and icon marker) only now, in the SAME task that installs
        // the new one, so the browser paints the change as a single swap. When this clear
        // happened up front, before the await above, every round of this method painted
        // "no highlight" for the length of an HTTP round trip -- and page setup can run
        // several rounds in quick succession (newPageReady fires twice; changing pages
        // quickly leaves the previous page's setup chain still finishing), which showed as
        // the highlight flashing off and on (BL-15300).
        this.removeAudioCurrentFromPageDocBody();
        if (!this.inShowPlaybackOrderMode) {
            // removeAudioCurrent nulled this; restore it.
            this.highlightedElement = newElement as HTMLElement;
        }

        this.refreshAudioTextHighlights(newElement, suppressHighlight);
    }

    // Whether the last refresh deliberately suppressed the current highlight (e.g. playing an
    // element with no audio). Repair code must not "fix" a highlight that is intentionally
    // absent.
    private currentHighlightSuppressed = false;

    private refreshAudioTextHighlights(
        currentHighlight?: Element | null,
        suppressCurrentHighlight?: boolean,
    ) {
        this.currentHighlightSuppressed = !!suppressCurrentHighlight;
        const activeHighlight = currentHighlight ?? this.getCurrentHighlight();
        // Whatever document we are putting a highlight into, watch it so the highlight gets
        // repaired if later DOM changes (e.g. CKEditor's initialization) detach its Ranges.
        // This matters especially when a leftover async chain from the previous page puts the
        // first highlight onto a newly-loaded page before handleNewPageReady has run.
        if (
            activeHighlight &&
            activeHighlight.ownerDocument.body !==
                this.highlightIntegrityObservedBody
        ) {
            this.watchForHighlightGettingDetached();
        }
        const currentTextBox = activeHighlight
            ? ((this.getTextBoxOfElement(
                  activeHighlight,
              ) as HTMLElement | null) ?? null)
            : null;
        // The manager keeps both the yellow current highlight and the blue post-split
        // highlights in sync so callers do not need separate refresh paths.
        this.audioHighlightManager.refreshHighlights(
            activeHighlight,
            currentTextBox,
            suppressCurrentHighlight,
        );
        this.updateIconMarker(
            suppressCurrentHighlight
                ? null
                : (activeHighlight as HTMLElement | null),
        );
    }

    // The ID used for the single persistent microphone icon marker element.
    private readonly kIconMarkerId = "bloom-ui-current-audio-icon";

    // Update the position of the absolutely-placed microphone icon marker, or hide it.
    // The marker lives inside #page-scaling-container (a sibling of .bloom-page) so it
    // is inside the page zoom transform but outside the page content, where it cannot be
    // accidentally saved or disturb CKEditor.  getBoundingClientRects() gives positions
    // in viewport (post-zoom) coordinates; we divide by the container's CSS scale to
    // convert to the container's local coordinate space for position: absolute.
    private updateIconMarker(element: HTMLElement | null): void {
        const pageDocBody = this.getPageDocBody();
        if (!pageDocBody) return;

        const hideExisting = () => {
            const existing = pageDocBody.ownerDocument.getElementById(
                this.kIconMarkerId,
            ) as HTMLElement | null;
            if (existing) existing.style.display = "none";
        };

        if (!element || this.inShowPlaybackOrderMode) {
            hideExisting();
            return;
        }

        // Don't show during motion-tool animation or on hidden pages.
        if (element.closest("." + animateStyleName)) {
            hideExisting();
            return;
        }
        const bloomPage = element.closest(".bloom-page") as HTMLElement | null;
        const docView = element.ownerDocument.defaultView;
        if (
            bloomPage &&
            docView?.getComputedStyle(bloomPage).visibility === "hidden"
        ) {
            hideExisting();
            return;
        }

        // Don't show for hidden language blocks or other invisible elements.
        if (!this.isVisible(element)) {
            hideExisting();
            return;
        }

        const container = pageDocBody.querySelector(
            "#page-scaling-container",
        ) as HTMLElement | null;
        if (!container) return;

        // getClientRects() returns one rect per line box; the first is the first line.
        const rects = element.getClientRects();
        if (rects.length === 0) {
            hideExisting();
            return;
        }

        const firstLineRect = rects[0];
        const containerRect = container.getBoundingClientRect();

        // #page-scaling-container uses transform: scale(zoom) so viewport distances
        // must be divided by the zoom factor to get local coordinates.
        const transformStr =
            docView?.getComputedStyle(container).transform ?? "none";
        const zoom =
            transformStr !== "none" ? new DOMMatrix(transformStr).a : 1;

        // getComputedStyle().fontSize is in CSS pixels (pre-zoom), same coordinate space
        // as the top/left values we set, so we can add the em-based offset directly.
        const fontSizePx = parseFloat(
            docView?.getComputedStyle(element).fontSize ?? "16",
        );

        // All conditions met — get or create the icon only now that we'll show it.
        const icon = this.getOrCreateIconMarker(pageDocBody);
        if (!icon) return;

        icon.style.display = "";
        // Shift down ~0.2em so the icon tracks the text rather than the top of the line box.
        icon.style.top = `${(firstLineRect.top - containerRect.top) / zoom + fontSizePx * 0.2}px`;
        // Place the icon 15px to the left of the sentence start, matching the
        // background-position offset in audioRecording.less.
        icon.style.left = `${(firstLineRect.left - containerRect.left) / zoom - 15}px`;
    }

    // Find the icon marker element, or create and insert it inside #page-scaling-container.
    private getOrCreateIconMarker(
        pageDocBody: HTMLElement,
    ): HTMLElement | null {
        const container = pageDocBody.querySelector(
            "#page-scaling-container",
        ) as HTMLElement | null;
        if (!container) return null;

        const existing = pageDocBody.ownerDocument.getElementById(
            this.kIconMarkerId,
        ) as HTMLElement | null;
        if (existing) return existing;

        const icon = pageDocBody.ownerDocument.createElement("span");
        icon.id = this.kIconMarkerId;
        icon.className = "bloom-ui-current-audio-marker bloom-ui";
        icon.style.position = "absolute";
        icon.style.pointerEvents = "none";
        // Ensure #page-scaling-container is a positioning context for our absolute child.
        const containerPosition =
            container.ownerDocument.defaultView?.getComputedStyle(container)
                .position ?? "static";
        if (containerPosition === "static") {
            container.style.position = "relative";
        }
        container.appendChild(icon);
        return icon;
    }

    // Scrolls an element into view.
    // Disclaimer: You probably don't want to call this while the user's typing. It'll be very annoying.
    private scrollElementIntoView(element: Element) {
        // In Bloom Player, scrollIntoView can interfere with page swipes,
        // so Bloom Player needs some smarts about when to call it...
        // But here, there shouldn't be any interference. So no smarts needed.
        if (element == null) {
            return;
        }

        element.scrollIntoView({
            // Animated instead of sudden
            behavior: "smooth",

            // "nearest" setting does lots of smarts for us (compared to us deciding when to use "start" or "end")
            // Seems to reduce unnecessary scrolling compared to start (aka true) or end (aka false).
            // Refer to https://drafts.csswg.org/cssom-view/#scroll-an-element-into-view,
            // which seems to imply that it won't do any scrolling if the two relevant edges are already inside.
            block: "nearest",

            // horizontal alignment is controlled by "inline". We'll leave it as its default ("nearest")
        });
    }

    // Given the specified element, updates the audio player's source and other necessary things in order to make the specified element's audio the next audio to play
    //
    // Precondition: element (the element to change the audio to) should also already be the currently highlighted element (even if we will later shrink the selection to one of its segments)
    public setSoundFrom(element: Element): void {
        // Adjust the audio file that will get played by the Play (Check) button.
        // Note: The next element to be PLAYED may not be the same as the new element with the current RECORDING highlight.
        //       The element to be played might be a strict child of the element to be recorded.
        const firstAudioSentence =
            this.getFirstAudioSentenceWithinElement(element);
        let id: string;
        if (firstAudioSentence) {
            id = firstAudioSentence.id;
        } else {
            console.assert(
                false,
                "setSoundFrom(): Element expected to contain an audio sentence",
            );
            id = element.id;
        }
        this.setCurrentAudioId(id);

        // Before updating the controls, we need to update the audioRecordingMode. It might've changed.
        this.initializeAudioRecordingMode(); // Not necessarily safe unless SetHighlightTo() was applied first()!
    }

    // If we have an mp3 file but not a wav file, the file server will return that instead.
    private currentAudioUrl(id: string): string {
        return this.urlPrefix() + id + ".wav";
    }

    private urlPrefix(): string {
        const pageFrame = getPageIFrame(); // Note: Just fail fast if it's null.
        const bookSrc = pageFrame.src;
        const index = bookSrc.lastIndexOf("/");
        const bookFolderUrl = bookSrc.substring(0, index + 1);
        return "/bloom/api/audio/wavFile?id=" + bookFolderUrl + "audio/";
    }

    // Setter for idOfNextElementToPlay
    public setCurrentAudioId(
        id: string, // The next ID to set
    ) {
        if (!this.currentAudioId || this.currentAudioId != id) {
            this.currentAudioId = id;
            this.updatePlayerStatus();
        }
    }

    // Gecko has no way of knowing that we've created or modified the audio file,
    // so it will cache the previous content of the file or
    // remember if no such file previously existed. So we add a bogus query string
    // based on the current time so that it asks the server for the file again.
    // Fixes BL-3161
    private updatePlayerStatus() {
        console.assert(this.currentAudioId !== null);

        const player = this.getMediaPlayer();
        player.setAttribute(
            "src",
            this.currentAudioUrl(this.currentAudioId) +
                "&nocache=" +
                new Date().getTime(),
        );
    }

    public async startRecordCurrentAsync(): Promise<void> {
        if (!this.isEnabledOrExpected("record")) {
            return;
        }

        this.resetAudioIfPaused();
        // Clear any split-complete state before rebuilding the current highlight.
        // Otherwise the custom-highlight logic will still treat the textbox as "post split"
        // and suppress the yellow current highlight we want to show as Speak starts.
        this.clearAudioSplit();

        // This recording is about to be named after the current selection, so make sure that
        // selection is on the page being shown before the normalising step below uses it. That
        // step walks UP from whatever is highlighted, and walking up from a node that is no
        // longer in the page reaches nothing -- so it would hand back that same off-page node and
        // then install it as the selection, and the recording would be filed under an id nothing
        // on the page owns (BL-16873).
        //
        // Behind the synchronous check so the ordinary case adds no await here. Everything below is
        // timing-sensitive: delaying `recording = true` by even one microtask lets a fast mouseup
        // arrive before this method has armed anything for it to cancel, which leaves the record
        // button looking active after the user has let go.
        if (this.isHighlightStale()) {
            await this.ensureHighlightIsOnTheCurrentPageAsync();
        }

        // If we were paused highlighting one sentence but are recording in text box mode,
        // things could get confusing. At least make sure the selection reflects what we
        // actually want to record.
        await this.setHighlightToAsync({
            newElement: this.getCurrentAudioSentence()!,
            shouldScrollToElement: true,
            forceRedisplay: true,
        });

        toastr.clear();

        this.recording = true;

        const id = this.getCurrentAudioId();

        return axios
            .post("/bloom/api/audio/startRecord?id=" + id)
            .then(() => {
                this.startRecordTimeoutToken = setTimeout(() => {
                    if (!this.recording) {
                        this.startRecordTimeoutToken = undefined;
                        return;
                    }
                    // C# has a 300ms delay before it really starts recording. I think this is to prevent
                    // capturing any part of the click. We don't want the visual indication that we are
                    // recording to show before we really are recording.
                    this.setStatus("record", Status.Active);
                    this.startRecordTimeoutToken = undefined;
                }, 300);

                // Mouseup can be processed before this promise resolves.
                // If recording already ended, cancel the delayed visual activation immediately.
                if (!this.recording) {
                    this.clearStartRecordTimeout();
                }

                // The active device MIGHT have changed, if the user unplugged since we
                // chose it.
                this.updateInputDeviceDisplay();
            })
            .catch((error) => {
                toastr.error(error.statusText);
                console.log(error.statusText);
            });
    }

    // Whether there IS a selection and it points somewhere other than the page being shown.
    // Having no selection at all is not this: that is the ordinary "nothing chosen yet" case,
    // which the usual default-selection code handles.
    //
    // Synchronous on purpose, so that a caller on a timing-sensitive path can check cheaply and
    // pay for the async repair only when there is something to repair. See its use in
    // startRecordCurrentAsync, where an extra await would be enough to matter.
    private isHighlightStale(): boolean {
        const pageBody = this.getPageDocBody();
        if (!pageBody) return false;
        const current = this.highlightedElement;
        return !!current && !pageBody.contains(current);
    }

    // Make sure the selection points at something that is actually on the page being shown, so
    // that whatever names an audio file after it names one the page can find again.
    //
    // highlightedElement can be left pointing at a node that is no longer in the page: CKEditor's
    // initialization replaces the paragraph it lived in, and a page change leaves it in the
    // previous, detached document. (reestablishCurrentHighlightIfNeeded repairs the same staleness
    // for the *visible* highlight; this is the equivalent for the selection we file audio under.)
    //
    // Walking up from a detached node reaches null rather than the enclosing text box, so asking
    // getCurrentAudioSentence() is not enough on its own -- the selection has to be back on the
    // live page before that walk can mean anything.
    private async ensureHighlightIsOnTheCurrentPageAsync(): Promise<void> {
        const pageBody = this.getPageDocBody();
        if (!pageBody) return;
        const onThisPage = this.getHighlightOnThisPage(pageBody);
        if (onThisPage) {
            this.highlightedElement = onThisPage;
            return;
        }
        await this.setCurrentAudioElementToDefaultAsync();

        // That gives up without choosing anything in several cases (most notably when the talking
        // book tool is not the running one), so we may still be pointing off-page. Take one last
        // step, but ONLY when the page leaves nothing to guess between: a single recordable box is
        // unambiguously the one the user meant.
        //
        // Deliberately NOT "the first of several". The caller is about to name an audio file after
        // whatever this leaves selected, and on a page with more than one text box (origami
        // splits, a bilingual page) the first in document order is only a guess -- one that can put
        // the narration on a box the user was not working in and replace what was already there.
        // Silently destroying a recording is worse than failing to attach one, so when the page is
        // ambiguous this leaves the selection alone and lets the caller come up empty.
        //
        // getRecordableDivs() rather than a DOM query, so we apply the same exclusions as every
        // other selection path (hidden language blocks, image descriptions when that tool is off,
        // boxes with no recordable text).
        const afterDefault = this.highlightedElement;
        if (afterDefault && pageBody.contains(afterDefault)) return;
        const recordable = this.getRecordableDivs();
        if (recordable.length === 1) this.highlightedElement = recordable[0];
    }

    // The id under which the current selection's audio file is stored, minting one if the element
    // has not got an id yet.
    //
    // Callers must have made sure the highlight is on the current page first (see
    // ensureHighlightIsOnTheCurrentPageAsync); a detached node has no ancestors to walk up to.
    //
    // Asks getCurrentAudioSentence() rather than reading highlightedElement, because the highlight
    // is not always on the element that OWNS the audio: in soft-split mode it sits on the
    // highlighted sub-element, and after switching back from By Sentence to By Whole Text Box it
    // can still be on a paragraph inside the box. The audio belongs to the enclosing
    // audio-sentence, and that is the only name the tool ever looks under. Name a file after a
    // sub-element instead and the mp3 belongs to nothing the page can find, with a stray id left
    // on the sub-element into the bargain -- the recording is simply gone as far as the user is
    // concerned (BL-16873).
    private getCurrentAudioId(): string | undefined {
        let id: string | undefined = undefined;
        const currentElement = this.getCurrentAudioSentence();
        if (currentElement) {
            if (currentElement.hasAttribute("id")) {
                id = currentElement.getAttribute("id")!;
            } else {
                id = createValidXhtmlUniqueId();
                currentElement.setAttribute("id", id);
            }
        }
        return id;
    }

    public async endRecordCurrentAsync(): Promise<void> {
        this.clearStartRecordTimeout();

        if (!this.recording) {
            // will trigger if the button wasn't enabled, so the recording never started
            return;
        }

        this.recording = false;
        this.awaitingNewRecording = true;

        try {
            await axios
                .post("/bloom/api/audio/endRecord")
                .then(this.finishNewRecordingOrImportAsync.bind(this));
        } catch (error) {
            this.awaitingNewRecording = false;
            await this.changeStateAndSetExpectedAsync("record"); //record failed, so we expect them to try again
            if (error.response) {
                toastr.error(error.response.statusText);
                console.log(error.response.statusText);
            } else {
                toastr.error(error);
                console.log(error);
            }
            this.updatePlayerStatus();
        }
        this.updateDisplay();
    }

    private async finishNewRecordingOrImportAsync(): Promise<void> {
        const currentTextBox = this.getCurrentTextBoxSync();
        if (currentTextBox) {
            if (this.recordingMode == RecordingMode.TextBox) {
                // Reset the audioRecordingTimings.
                //
                // When ending a recording for a whole text box, we enter the state for Recording=TextBox,Playback=TextBox.
                // (Previously, it may have been in Record=TextBox,Play=Sentence if switching from Record by Sentence to Record By Text Box
                // Being in that intermediate state allows the user to easily switch between Sentence and TextBox without losing their existing sentence recordings.)
                this.updateMarkupForTextBox(
                    currentTextBox,
                    RecordingMode.TextBox,
                    RecordingMode.TextBox,
                );
                await this.resetCurrentAudioElementAsync(currentTextBox);

                currentTextBox.removeAttribute(kEndTimeAttributeName);
            }

            const recordable = new Recordable(currentTextBox);
            recordable.setChecksum();
        }

        this.updatePlayerStatus();

        await this.changeStateAndSetExpectedAsync("play");
        this.updateDisplay();
    }

    // Called when we get a duration for a current audio element. Mainly we want it after recording a new one.
    // However, for older documents that don't have this, just playing them all will add the new info...
    // or even just stepping through with Next.
    private durationChanged(): void {
        const isNewRecording = this.awaitingNewRecording;
        this.awaitingNewRecording = false;

        const current = this.getCurrentAudioSentence();
        if (current) {
            const player = this.getMediaPlayer();
            if (isNewRecording) {
                this.writeDuration(current, player.duration);
            } else {
                this.noteDuration(current, player.duration);
            }
        }
    }

    // Writes the length of an element's recording (data-duration), unless the element already has
    // a length within kDurationToleranceSeconds of it. Bloom's C# fills in a missing length when it
    // saves the page (Book.AddMissingAudioDurations), and it measures an .mp3 a few hundredths of a
    // second longer than the browser does, because it counts the encoder's delay and padding.
    // Writing the browser's length over the C# one would change the page, so that Bloom saves it
    // again with nothing visible changed.
    private noteDuration(element: HTMLElement, duration: number): void {
        const existing = Number(element.getAttribute("data-duration") ?? NaN);
        if (Math.abs(existing - duration) < kDurationToleranceSeconds) {
            return;
        }
        this.writeDuration(element, duration);
    }

    private writeDuration(element: HTMLElement, duration: number): void {
        const value = duration.toString();
        // Writing the same value again would still make the page send a new snapshot to Bloom.
        if (element.getAttribute("data-duration") !== value) {
            element.setAttribute("data-duration", value);
        }
    }

    // The durationchange event comes only when the player loads a recording. A recording that
    // finished loading after its page was left had no element to note its length on, and the
    // player does not load it again while it stays the current one (setCurrentAudioId), so
    // playing it has to note the length that the player already knows. That replaces the length
    // of an earlier recording of the same element, which the late one did not overwrite. (A
    // length that is missing altogether Bloom also fills in when it saves the page:
    // Book.AddMissingAudioDurations.)
    private noteDurationOfLoadedRecording(player: HTMLMediaElement): void {
        const current = this.getCurrentAudioSentence();
        // The Motion tool's preview plays through the same player with a recorder of its own, so
        // the player may hold another element's recording; only this element's own file counts.
        if (
            !current ||
            current.id !== this.currentAudioId ||
            !(player.getAttribute("src") ?? "").startsWith(
                this.currentAudioUrl(current.id) + "&",
            ) ||
            player.readyState < HTMLMediaElement.HAVE_METADATA ||
            !isFinite(player.duration)
        ) {
            return;
        }
        this.noteDuration(current, player.duration);
    }

    // Returns the audio-sentence corresponding to audio-current
    // In many cases the two are one and the same.
    // However, in Soft Split mode, the two are different. The audio-current is the visually-highlighted sub-element. Its parent though is the one with audio-sentence class (and has a physical audio file associated with it)
    public getCurrentAudioSentence(): HTMLElement | null {
        const currentHighlight = this.getCurrentHighlight();
        if (!currentHighlight) {
            return null;
        }

        let currToExamine: HTMLElement | null = currentHighlight;

        while (
            currToExamine &&
            !currToExamine.classList.contains(kAudioSentence) &&
            // Review: another option is to say that if we don't find an audio-sentence parent, return the
            // currentHighlight thing we started with.
            !currToExamine.classList.contains(kBloomEditableTextBoxClass)
        ) {
            // Recursively go up the tree to find the enclosing div, if necessary
            currToExamine = currToExamine.parentElement; // Will return null if no parent
        }

        // Returning currentHighlight is a special case. Usually we expect to find audio-sentence on
        // the element that has audio-current or on one of its parents. But when we have switched back
        // from sentence recording to text box recording, but not yet made a new recording,
        // the audio-sentence elements are still sentences, but the current highlight is the bloom-editable,
        // so that's where currToExamine starts out, and we never find an audio-sentence. In that case,
        // the audio-current element is the one we want.
        return currToExamine ?? currentHighlight;
    }

    public getCurrentPlaybackMode(maySetHighlight = true): RecordingMode {
        const currentTextBox = this.getCurrentTextBox(maySetHighlight);
        if (!currentTextBox) {
            return RecordingMode.Sentence;
        }

        return this.getPlaybackMode(currentTextBox);
    }

    private getPlaybackMode(textBox: Element): RecordingMode {
        let divAudioSentenceCount = 0;
        let spanAudioSentenceCount = 0;

        if (textBox.classList.contains(kAudioSentence)) {
            ++divAudioSentenceCount;
        }

        const audioSentenceCollection =
            textBox.getElementsByClassName(kAudioSentence);

        for (let i = 0; i < audioSentenceCollection.length; ++i) {
            const audioSentenceElement = audioSentenceCollection.item(i);
            if (audioSentenceElement) {
                if (audioSentenceElement.nodeName === "DIV") {
                    ++divAudioSentenceCount;
                } else if (audioSentenceElement.nodeName === "SPAN") {
                    ++spanAudioSentenceCount;
                }
            }
        }

        // Enhance: You could break early out of the loop and refactor if you are confident this assert won't fail.
        console.assert(
            !(divAudioSentenceCount > 0 && spanAudioSentenceCount > 0),
        );
        if (divAudioSentenceCount > spanAudioSentenceCount) {
            return RecordingMode.TextBox;
        } else if (divAudioSentenceCount < spanAudioSentenceCount) {
            return RecordingMode.Sentence;
        } else {
            // Yuck. They're equal (possibly both 0)
            // Just default to same as recording mode.
            return this.getRecordingModeOfTextBox(textBox);
        }
    }

    // The method called when the 'play' button is clicked. If we are already playing, it stops play.
    public async togglePlayCurrentAsync(): Promise<void> {
        toastr.clear();

        if (this.getStatus("play") === Status.Active) {
            const mediaPlayer = this.getMediaPlayer();
            mediaPlayer.pause();
            // We don't want to mess with the highlights like playEnded would do, let alone
            // move to the next segment, but we do want to switch status. "next" is automatically
            // substituted for "split" if we're in a mode where "split" does not apply.
            return this.changeStateAndSetExpectedAsync("split");
        }

        if (!this.isEnabledOrExpected("play")) {
            return;
        }

        const oldElementsToPlay = this.elementsToPlayConsecutivelyStack;
        const oldTimings = this.subElementsWithTimings;

        this.elementsToPlayConsecutivelyStack = [];

        // We want to play everything (highlighted according to the unit of playback) within the unit of RECORDING.
        if (this.recordingMode == RecordingMode.TextBox) {
            const currentTextBox = this.getCurrentTextBox();
            if (currentTextBox) {
                const audioSegments =
                    this.getAudioSegmentsWithinElement(currentTextBox);

                if (audioSegments && audioSegments.length > 0) {
                    // This text box is in 4.5 Format (Hard Split) where it contains audio-sentence elements within it
                    this.elementsToPlayConsecutivelyStack = jQuery
                        .makeArray(audioSegments)
                        .reverse();
                } else {
                    // Nope, no audio-sentence elements within it. Uses 4.6 Format (Soft Split)
                    this.elementsToPlayConsecutivelyStack = [currentTextBox];
                }
            }
        } else {
            // Pure Sentence mode.
            const currentHighlight = this.getCurrentHighlight();
            if (currentHighlight) {
                this.elementsToPlayConsecutivelyStack = [currentHighlight];
            }
        }

        // more complicated but similar to return this.playCurrentInternalAsync();
        const mediaPlayer = this.getMediaPlayer();
        if (mediaPlayer.error) {
            // We can no longer rely on the error event occurring after play() is called.
            // If we pre-load audio, the error event occurs on load (which will be before play).
            // So, we check the .error property to see if an error already occurred and if so, skip past the play straight to the playEnded() which is supposed to be called on error.
            return this.playEndedAsync(); // Will also start playing the next audio to play.
        } else {
            const currentTextBox = this.getCurrentTextBox();
            if (!currentTextBox) {
                return;
            }

            this.setupTimings(currentTextBox);

            // can we resume a paused playback? Only if playback is in progress and the things
            // still to be played are the tail end of what we would currently play. Because the
            // two arrays are stored in reverse order, that is true if they START with the same things.
            if (
                oldElementsToPlay &&
                oldElementsToPlay.length > 0 &&
                this.arrayStartsWith(
                    this.elementsToPlayConsecutivelyStack,
                    oldElementsToPlay,
                ) &&
                this.arrayStartsWith(this.subElementsWithTimings, oldTimings)
            ) {
                // We can resume. The steps here are a subset of what we normally do,
                // leaving out initializing the media player and setting up highlights.
                // Note: the setTimeout loop that advances subElementTimings has never stopped,
                // so it will continue to advance things as the mediaPlayer resumes.
                this.elementsToPlayConsecutivelyStack = oldElementsToPlay;
                this.subElementsWithTimings = oldTimings;
                this.removeExpectedStatusFromAll();
                this.setStatus("play", Status.Active);
                this.haveAudio = true;
                mediaPlayer.play();
                return;
            }

            await this.setSoundAndHighlightAsync({
                newElement:
                    this.elementsToPlayConsecutivelyStack[
                        this.elementsToPlayConsecutivelyStack.length - 1
                    ],
                shouldScrollToElement: true,
                suppressHighlightIfNoAudio: true,
            });
            this.removeExpectedStatusFromAll();
            this.setStatus("play", Status.Active);

            this.haveAudio = true;
            this.noteDurationOfLoadedRecording(mediaPlayer);
            // Start playing the audio first.
            mediaPlayer.play();
            ++this.currentAudioSessionNum;

            // Now set in motion what is needed to advance the highlighting (if applicable)
            this.highlightNextSubElement(this.currentAudioSessionNum);
        }
    }

    private arrayStartsWith(long: Array<any>, short: Array<any>): boolean {
        if (long.length < short.length) {
            return false;
        }
        for (let i = 0; i < short.length; i++) {
            if (long[i] !== short[i] && !this.arrayEquals(long[i], short[i]))
                return false;
        }
        return true;
    }

    private arrayEquals(a, b) {
        return (
            Array.isArray(a) &&
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((val, index) => val === b[index])
        );
    }

    private async playCurrentInternalAsync(): Promise<void> {
        const mediaPlayer = this.getMediaPlayer();
        if (mediaPlayer.error) {
            // We can no longer rely on the error event occurring after play() is called.
            // If we pre-load audio, the error event occurs on load (which will be before play).
            // So, we check the .error property to see if an error already occurred and if so, skip past the play straight to the playEnded() which is supposed to be called on error.
            return this.playEndedAsync(); // Will also start playing the next audio to play.
        } else {
            const currentTextBox = this.getCurrentTextBox();
            if (!currentTextBox) {
                return;
            }

            this.setupTimings(currentTextBox);
            this.noteDurationOfLoadedRecording(mediaPlayer);

            // Start playing the audio first.
            mediaPlayer.play();
            ++this.currentAudioSessionNum;

            // Now set in motion what is needed to advance the highlighting (if applicable)
            this.highlightNextSubElement(this.currentAudioSessionNum);
        }
    }

    private setupTimings(currentTextBox: HTMLElement): void {
        // Regardless of whether we end up using timingsStr or not,
        // we should reset this now in case the previous page used it and was still playing
        // when the user flipped to the next page.
        this.subElementsWithTimings = [];

        const timingsStr = currentTextBox.getAttribute(kEndTimeAttributeName);
        if (timingsStr) {
            const childSpanElements = currentTextBox.querySelectorAll(
                `span.${kSegmentClass}`,
            );
            const fields = timingsStr.split(" ");
            const subElementCount = Math.min(
                fields.length,
                childSpanElements.length,
            );

            for (let i = subElementCount - 1; i >= 0; --i) {
                const durationSecs: number = Number(fields[i]);
                if (isNaN(durationSecs)) {
                    continue;
                }
                this.subElementsWithTimings.push([
                    childSpanElements.item(i),
                    durationSecs,
                ]);
            }
        }
    }

    // displays the popup dialog to adjust the timings of the
    // audio recordings for the page, whenever the adjust timing
    // button in the talking book tool is pressed.
    public async showAdjustTimingsDialog(): Promise<void> {
        // Merely pausing the audio is not enough: while playback is in progress the
        // highlight sits on the sentence being played rather than on the text box,
        // and the dialog would then have no segments and no audio file to show
        // (BL-16276). Stopping properly also puts back the text we temporarily
        // restructured for highlighting.
        await this.stopPlaybackAsync();

        // Which text box we end up on is not necessarily the one that was current when
        // the user pressed Listen: "Listen to the whole page" walks through every box,
        // and this button's enabled state is not recalculated as it goes. So on a page
        // that mixes recording modes we can arrive here with a by-sentence box current,
        // which would give us the very empty dialog this bug is about. The button-state
        // refresh kicked off by stopPlaybackAsync() disables this button a moment
        // later, so the user can see why nothing opened. (BL-16276)
        if (!this.canAdjustTimingsForCurrentTextBox()) {
            return;
        }

        // Pass the enclosing text box, not this.highlightedElement, because during playback
        // the highlight can be on a sentence within the box; getCurrentTextBox() knows to
        // walk up to the box the dialog needs (BL-16276). The check above just verified the
        // current text box exists.
        const currentTextBox = this.getCurrentTextBox()!;
        getWorkspaceBundleExports().showAdjustTimingsDialogFromWorkspaceRoot(
            currentTextBox,
            this.split,
            this.applyTimingsFileAsync,
            (canceled) => {
                if (!canceled) {
                    this.changeStateAndSetExpectedAsync("next");
                    this.updatePlayerStatus();
                }
            },
        );
    }

    // Moves the highlight to the next sub-element
    // Note: May kick off some async work, but it's fairly inconsequential and no need to await it currently.
    // originalSessionNum: The value of this.currentAudioSessionNum at the time when the audio file started playing.
    //     This is used to check in the future if the timeouts we started are for the right session
    // startTimeInSecs is an optional fallback that will be used in case the currentTime cannot be determined from the audio player element.
    private highlightNextSubElement(
        originalSessionNum: number,
        startTimeInSecs: number = 0,
    ) {
        // the item should not be popped off the stack until it's completely done with.
        const subElementCount = this.subElementsWithTimings.length;

        if (subElementCount <= 0) {
            return;
        }

        const topTuple = this.subElementsWithTimings[subElementCount - 1];
        const element = topTuple[0];
        const endTimeInSecs: number = topTuple[1];

        // Kicks off some async work of minimal consequence, no need to await it currently.
        this.setHighlightToAsync({
            newElement: element,
            shouldScrollToElement: true,
            suppressHighlightIfNoAudio: false, // Should be false when playing sub-elements, because the highlighted sub-element doesn't have audio. The audio belongs to parent.
        });

        const mediaPlayer: HTMLMediaElement = this.getMediaPlayer();
        let currentTimeInSecs: number = mediaPlayer.currentTime;
        if (currentTimeInSecs <= 0) {
            currentTimeInSecs = startTimeInSecs;
        }

        // Handle cases where the currentTime has already exceeded the nextStartTime
        //   (might happen if you're unlucky in the thread queue... or if in debugger, etc.)
        // But instead of setting time to 0, set the minimum highlight time threshold to 0.1 (this threshold is arbitrary).
        const durationInSecs = Math.max(endTimeInSecs - currentTimeInSecs, 0.1);

        this.scheduleSubElementHighlightTimeout(() => {
            this.onSubElementHighlightTimeEnded(originalSessionNum);
        }, durationInSecs * 1000);
    }

    // Handles a timeout indicating that the expected time for highlighting the current subElement has ended.
    // If we've really played to the end of that subElement, highlight the next one (if any).
    // originalSessionNum: The value of this.currentAudioSessionNum at the time when the audio file started playing.
    //     This is used to check in the future if the timeouts we started are for the right session
    private onSubElementHighlightTimeEnded(originalSessionNum: number) {
        // Check if the user has changed pages since the original audio for this started playing.
        if (originalSessionNum !== this.currentAudioSessionNum) {
            return;
        }

        const subElementCount = this.subElementsWithTimings.length;
        if (subElementCount <= 0) {
            console.assert(
                false,
                "Unexpected: subElementsWithTimings is empty but the function was expecting at least one element. If this happens deterministically, it is an error.",
            );
            return;
        }

        const mediaPlayer: HTMLMediaElement = this.getMediaPlayer();
        if (mediaPlayer.ended || mediaPlayer.error) {
            return;
        }
        const playedDurationInSecs: number | undefined | null =
            mediaPlayer.currentTime;

        // Peek at the next sentence and see if we're ready to start that one. (We might not be ready to play the next audio if the current audio got paused).
        const subElementWithTiming =
            this.subElementsWithTimings[subElementCount - 1];
        const nextStartTimeInSecs = subElementWithTiming[1];

        if (
            playedDurationInSecs &&
            playedDurationInSecs < nextStartTimeInSecs
        ) {
            // Still need to wait. Exit this function early and re-check later.
            const minRemainingDurationInSecs =
                nextStartTimeInSecs - playedDurationInSecs;
            this.scheduleSubElementHighlightTimeout(() => {
                this.onSubElementHighlightTimeEnded(originalSessionNum);
            }, minRemainingDurationInSecs * 1000);

            return;
        }

        this.subElementsWithTimings.pop();

        this.highlightNextSubElement(originalSessionNum, nextStartTimeInSecs);
    }

    private scheduleSubElementHighlightTimeout(
        callback: () => void,
        delayMs: number,
    ) {
        clearTimeout(this.subElementHighlightTimeoutToken);
        this.subElementHighlightTimeoutToken = setTimeout(() => {
            this.subElementHighlightTimeoutToken = undefined;
            callback();
        }, delayMs);
    }

    private clearSubElementHighlightTimeout() {
        clearTimeout(this.subElementHighlightTimeoutToken);
        this.subElementHighlightTimeoutToken = undefined;
    }

    // 'Listen' is shorthand for playing all the sentences on the page in sequence.
    // Returns a promise that is fulfilled when the play has been STARTED (not completed).
    // onFinished, if given, is called once the last sentence has finished playing (at once if
    // there is nothing to play), but not when stopListen() cuts the listen short.
    public async listenAsync(
        canvasToExclude?: HTMLElement,
        onFinished?: () => void,
    ): Promise<void> {
        this.resetAudioIfPaused();
        this.listenFinishedCallback = onFinished;

        this.elementsToPlayConsecutivelyStack = jQuery
            .makeArray(this.sortByTabindex(this.getAudioElements(false)))
            .reverse();
        if (canvasToExclude) {
            // If we are in a motion preview, we want to exclude descendents of the
            // canvas we are animating, since we prefer to play the copies in the animation.
            this.elementsToPlayConsecutivelyStack =
                this.elementsToPlayConsecutivelyStack.filter(
                    (e) => !canvasToExclude.contains(e),
                );
        }

        const stackSize = this.elementsToPlayConsecutivelyStack.length;
        if (stackSize === 0) {
            this.notifyListenFinished();
            return;
        }
        const firstElementToPlay =
            this.elementsToPlayConsecutivelyStack[stackSize - 1]; // Remember to pop it when you're done playing it. (i.e., in playEnded)

        this.listening = true;
        await this.setSoundAndHighlightAsync({
            newElement: firstElementToPlay,
            shouldScrollToElement: true,
            suppressHighlightIfNoAudio: true,
        });
        // Playback may have been stopped while we waited (a click on the bar above the page, for
        // one); then there is nothing to start.
        if (!this.listening) {
            return;
        }
        this.setStatus("listen", Status.Active);
        return this.playCurrentInternalAsync();
    }
    private listening = false;
    private listenFinishedCallback: (() => void) | undefined;

    // Calls the onFinished callback of the listen in progress, if it has one, and forgets it, so
    // that it is called only once.
    private notifyListenFinished(): void {
        const callback = this.listenFinishedCallback;
        this.listenFinishedCallback = undefined;
        callback?.();
    }

    /** True while Play, Check or Listen to the Whole Page is playing. */
    public isPlaying(): boolean {
        return this.listening || !this.getMediaPlayer().paused;
    }

    // This is currently used in Motion, which removes all the current
    // audio markup afterwards. If we use it in this tool, we need to do more,
    // such as setting the current state of controls. See stopPlaybackAsync().
    public stopListen(): void {
        this.listening = false;
        this.listenFinishedCallback = undefined;
        this.clearSubElementHighlightTimeout();
        this.getMediaPlayer().pause();
    }

    /**
     * Does the Adjust Timings dialog apply to the text box that currently has the recording
     * highlight? It only makes sense for a whole-text-box recording: a by-sentence box has one
     * audio file per sentence and no whole-box timings, so the dialog would have no waveform
     * and no segments to show. We ask the box itself rather than trusting the recordingMode
     * field, which is re-derived as playback moves from box to box. (BL-16276)
     */
    public canAdjustTimingsForCurrentTextBox(): boolean {
        const currentTextBox = this.getCurrentTextBox();
        return (
            !!currentTextBox &&
            this.getRecordingModeOfTextBox(currentTextBox) ===
                RecordingMode.TextBox
        );
    }

    /**
     * Fully stops any playback in progress (Play/Check or Listen to the Whole Page),
     * leaving things in the state they would be in had the playback finished normally:
     * no pending highlight timeouts, empty play queues, the highlight back on the element
     * we RECORD rather than on whichever sub-segment was being played, the temporary
     * highlighting markup reverted, and the buttons no longer showing play as active.
     * Callers that need the page to be in a settled state before they do something else
     * (e.g. opening the Adjust Timings dialog, BL-16276) should await this. What the returned
     * promise guarantees is that the PAGE has settled; refreshing the toolbox buttons is
     * deliberately left to finish on its own (see the last line).
     */
    public async stopPlaybackAsync(): Promise<void> {
        this.stopListen();
        // Rewind and empty the play queues, so that a later Play starts over rather than
        // trying to resume something we have now discarded.
        this.resetAudioIfPaused();

        // While playing in text box mode we move the recording highlight onto each
        // sub-segment (sentence) in turn. Put it back on the recording element, since that is
        // what the rest of the tool, and the Adjust Timings dialog, expect to find it on.
        // The conditions here are the same ones playEndedAsync() uses: in sentence mode the
        // highlight is already on the element we record, so leave it wherever it was, and
        // don't reset (and thereby activate) an element in a motion preview.
        if (this.recordingMode === RecordingMode.TextBox) {
            const currentTextBox = this.getCurrentTextBox();
            if (
                currentTextBox &&
                !currentTextBox.closest("." + animateStyleName)
            ) {
                await this.setCurrentAudioElementBasedOnRecordingModeAsync(
                    currentTextBox,
                    false,
                );
            }
        }

        this.refreshAudioTextHighlights();

        // As in playEndedAsync(), Split is the natural next step. ("next" is automatically
        // substituted for "split" if we're in a mode where "split" does not apply.)
        // Deliberately NOT awaited. This only refreshes the toolbox buttons, but it does so via
        // API calls; if we made the returned promise wait on those, a single failed request would
        // reject it, and our caller would never get as far as opening the Adjust Timings dialog --
        // the click would appear to do nothing. Firing it un-awaited is also what the other
        // callers in this file do, including this method's own caller in the #audio-split handler.
        this.changeStateAndSetExpectedAsync("split");
    }

    private async playEndedAsync(): Promise<void> {
        this.clearSubElementHighlightTimeout();

        if (!this.doesEffectiveToolPlayAudio()) {
            this.elementsToPlayConsecutivelyStack = [];
            this.subElementsWithTimings = [];
            this.listening = false;
            this.notifyListenFinished();
            return;
        }

        if (
            this.elementsToPlayConsecutivelyStack &&
            this.elementsToPlayConsecutivelyStack.length > 0
        ) {
            const currentElement = this.elementsToPlayConsecutivelyStack.pop();
            const newStackCount = this.elementsToPlayConsecutivelyStack.length;
            if (newStackCount > 0) {
                // More items to play
                const nextElement =
                    this.elementsToPlayConsecutivelyStack[newStackCount - 1];
                await this.setSoundAndHighlightAsync({
                    newElement: nextElement,
                    shouldScrollToElement: true,
                    suppressHighlightIfNoAudio: true,
                    oldElement: currentElement,
                });
                return this.playCurrentInternalAsync();
            } else {
                // Nothing left to play
                this.elementsToPlayConsecutivelyStack = [];
                this.subElementsWithTimings = [];
                ++this.currentAudioSessionNum;
                this.listening = false;

                if (this.recordingMode === RecordingMode.TextBox) {
                    // The playback mode could've been playing in Sentence mode (and highlighted the Playback Segment: a sentence)
                    // But now we need to switch the highlight back to show the Recording segment.
                    const currentTextBox = this.getCurrentTextBox();
                    console.assert(
                        !!currentTextBox,
                        "CurrentTextBox not expected to be null",
                    );
                    if (
                        currentTextBox &&
                        // don't need to reset (and activate) a motion preview element.
                        !currentTextBox.closest("." + animateStyleName)
                    ) {
                        await this.setCurrentAudioElementBasedOnRecordingModeAsync(
                            currentTextBox,
                            false,
                        );
                    }
                }

                this.refreshAudioTextHighlights();
                // Last, after we have finished with the page's elements, because the caller may
                // remove the elements that it had us play (a Motion preview's copies) once told.
                this.notifyListenFinished();

                // For Play (Check) in sentence mode, no need to adjust the current highlight. Just leave it on whatever it was on before.
                //  (Assumption: Record by Sentence, Play by Text Box mode combination is not allowed)

                // Enhance: Or maybe for Listen To Whole Page, it should remember what the highlight was on before and move it back to there?
            }
        } else {
            this.refreshAudioTextHighlights();
        }

        // Change state to "Split" if possible but fallback to Next if not.
        // TODO: Maybe we should fallback to Listen to Whole Page if Next is not available (A.k.a. you just checked the last thing)
        //  What if you reached here by listening to the whole page? Does it matter that we'll push them toward listening to it again?
        return this.changeStateAndSetExpectedAsync("split");
    }

    // makes the audio devices menu disappear by setting the uiState
    // that determines whether it should be shown or not.
    public closeDeviceSelectMenu(): void {
        if (this.uiState.shouldShowDeviceMenu) {
            this.uiState.shouldShowDeviceMenu = false;
            this.notifyStateChanged();
        }
    }

    // make the selected audio device be the current audio device
    public setInputDevice(device: any): void {
        this.closeDeviceSelectMenu();
        axios
            .post("/bloom/api/audio/currentRecordingDevice", device, {
                headers: { "Content-Type": "text/plain" },
            })
            .then((result) => {
                this.updateInputDeviceDisplay();
            })
            .catch((error) => {
                toastr.error(error.statusText);
            });
    }

    public changeInputDevice(): void {
        // REVIEW: this may in fact be unneeded but I'm just trying to get eslint set up and conceivably it is intentional
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        get("audio/devices", (result) => {
            const data = result.data; // Axios apparently recognizes the JSON and parses it automatically.
            // Retrieves JSON generated by AudioRecording.AudioDevicesJson
            // Something like {"devices":["microphone", "Logitech Headset"], "productName":"Logitech Headset", "genericName":"Headset" },
            // except that in practice currrently the generic and product names are the same and not as helpful as the above.
            if (data.devices.length <= 1) return; // no change is possible.

            if (data.devices.length == 2) {
                // Just toggle between them
                const device =
                    data.devices[0] == data.productName
                        ? data.devices[1]
                        : data.devices[0];
                this.setInputDevice(device);
                return;
            }

            // pass a list of the available audio devices to
            // the talking book tool via state, so that it can
            // display them in its Mui menu
            this.uiState.audioDevices = [];
            for (let i = 0; i < data.devices.length; i++) {
                this.uiState.audioDevices.push(data.devices[i]);
            }
            this.uiState.shouldShowDeviceMenu = true;
            this.notifyStateChanged();
        });
    }

    private updateInputDeviceDisplay(): void {
        get("audio/devices", (result) => {
            const data = result.data;
            // See selectInputDevice for what is retrieved.
            const genericName = data.genericName || "";
            const productName = data.productName || "";

            const defaultSrcPath = "/bloom/bookEdit/toolbox/talkingBook/";
            const nameToImageSrc = [
                ["internal", defaultSrcPath + "computer.svg"],
                // checking for "Array" is motivated by JohnT's dell laptop, where the internal microphone
                // comes up as "Microphone Array (2 RealTek Hi".
                ["array", defaultSrcPath + "computer.svg"],
                ["webcam", defaultSrcPath + "webcam.svg"],
                // checking for "Headse" is motivated by JohnT's Logitech Headset, which comes up as "Microphone (Logitech USB Headse".
                ["headse", defaultSrcPath + "headset.svg"],
                ["usb audio", defaultSrcPath + "headset.svg"], // we don't really know... should we just show a USB icon?
                ["plantronics", defaultSrcPath + "headset.svg"],
                ["andrea", defaultSrcPath + "headset.svg"], //usb-to-line
                ["vxi", defaultSrcPath + "headset.svg"], // headsets and usb-to-line
                ["line", defaultSrcPath + "lineaudio.svg"],
                ["high def", defaultSrcPath + "lineaudio.svg"],
                ["zoom", defaultSrcPath + "recorder.svg"],
            ];
            // Default if we don't recognize anything significant in the name of the current device.
            let imageSrc = defaultSrcPath + "microphone.svg";
            for (let i = 0; i < nameToImageSrc.length; i++) {
                const [pattern, imageSrcValue] = nameToImageSrc[i];
                if (
                    genericName.toLowerCase().indexOf(pattern) > -1 ||
                    productName.toLowerCase().indexOf(pattern) > -1
                ) {
                    imageSrc = imageSrcValue;
                    break;
                }
            }

            // Don't mislead user if we couldn't find any devices due to an error or lack of device.
            // (See https://issues.bloomlibrary.org/youtrack/issue/BL-7272.)
            if (!data.genericName && !data.productName)
                imageSrc = "/bloom/images/Attention.svg";

            // create the inputDevice state variable if it doesn't exist,
            // otherwise just change its values
            if (!this.uiState.inputDevice) {
                this.uiState.inputDevice = {
                    iconSrc: imageSrc,
                    title: productName,
                };
            } else {
                this.uiState.inputDevice.iconSrc = imageSrc;
                this.uiState.inputDevice.title = productName;
            }
            this.notifyStateChanged();
        });
    }

    // Clear the recording for this sentence
    public async clearRecordingAsync(): Promise<void> {
        toastr.clear();

        this.resetAudioIfPaused();

        if (!this.isEnabledOrExpected("clear")) {
            return;
        }
        // First determine which IDs we need to delete.
        const elementIdsToDelete: string[] = [];
        if (this.recordingMode === RecordingMode.Sentence) {
            elementIdsToDelete.push(this.currentAudioId);
        } else {
            // i.e., AudioRecordingMode = TextBox
            // In particular, AudioRecordingMode = TextBox but PlaybackMode = Sentence is more complicated.
            // Need to delete all the segments (sentences) in this text box.
            // (TextBox/TextBox is easy and works either way, whether same as Sentence/Sentence or using the logic to find all segments within the text box used for TextBox/Sentence)
            const sentences = this.getAudioSegmentsInCurrentTextBox();
            for (let i = 0; i < sentences.length; ++i) {
                elementIdsToDelete.push(sentences[i].id);
            }
        }

        // Now go about sending out the API calls to actually delete them.
        const promisesToAwait: Promise<void>[] = [];
        for (let i = 0; i < elementIdsToDelete.length; ++i) {
            const idToDelete = elementIdsToDelete[i];

            const request = axios
                .post("/bloom/api/audio/deleteSegment?id=" + idToDelete)
                .then((result) => {
                    // data-duration needs to be deleted when the file is deleted.
                    // See https://silbloom.myjetbrains.com/youtrack/issue/BL-3671.
                    // Note: this is not foolproof because the durationchange handler is
                    // being called asynchronously with stale data and sometimes restoring
                    // the deleted attribute.
                    const current = this.getPageDocBodyJQuery().find(
                        "#" + idToDelete,
                    );
                    if (current.length !== 0) {
                        current.first().removeAttr("data-duration");
                    }
                })
                .catch((error) => {
                    toastr.error(error.statusText);
                });
            promisesToAwait.push(request);
        }

        // Remove the recording md5(s)
        const current = this.getAudioCurrentElement();
        if (current) {
            const recordable = new Recordable(current);
            recordable.unsetChecksum();

            this.clearAudioSplit();
        }

        this.updatePlayerStatus();

        await Promise.all(promisesToAwait);

        if (
            this.isWholeTextBoxRecordingDisabled() &&
            this.recordingMode === RecordingMode.TextBox
        ) {
            await this.setRecordingModeAsync(RecordingMode.Sentence);
        }

        // Re-establish the yellow current highlight (BL-15300). clearAudioSplit() above
        // removed the blue split (::highlight) paint, but with pseudo-element highlighting
        // nothing puts the yellow current highlight back the way removing bloom-postAudioSplit
        // from the .ui-audioCurrent box used to do under the old background-color model. Without
        // this, clearing a split whole-text-box recording leaves the box with no highlight.
        // (When we switched to Sentence mode just above, setRecordingModeAsync already selected
        // and highlighted the first sentence; refreshing again is harmless.)
        this.refreshAudioTextHighlights();

        await this.changeStateAndSetExpectedAsync("record");
        this.updateDisplay();
    }

    private doesRecordingExistForCurrentSelection(): boolean {
        return this.getStatus("play") === Status.Enabled;
    }

    // Update the input element (checkbox) and turn on the playback order controls on the visible
    // translation-groups.
    public async setShowPlaybackOrderMode(isOn: boolean) {
        this.inShowPlaybackOrderMode = isOn;
        const docBody = this.getPageDocBody();
        if (!docBody) {
            return;
        }
        if (this.inShowPlaybackOrderMode) {
            this.showPlaybackOrderUi(docBody);
        } else {
            this.removePlaybackOrderUi(docBody);
            // Not sure we really want to make 'record' the expected action if it already
            // has a recording. However, we do this in all kinds of places where a new
            // element is being selected, so at least this is consistent.
            await this.changeStateAndSetExpectedAsync("record");
        }
        this.updateDisplay();
    }

    // It's a bit of a toss-up whether this function belongs here or in talkingBook.ts. It's primary
    // responsibility is to toggle the checkbox which is in toolbox land, so in that way it would
    // be more at home in talkingBooks.ts, which manages the toolbox. But many of the side effects
    // of switching it on (and especially off) involve functions here, and it affects the content
    // page as well as the toolbox. Another reason is that other checkboxes in the toolbox, like
    // Show playback order buttons, have their logic here, so it feels cleaner to keep their handling
    // together in one place.
    // keepUsableHighlight: handleNewPageReady passes true on a repeated call for a page it has
    // already set up (see setupAndUpdateMarkupAsync). Turning the checkbox on leaves it false,
    // so the highlight moves to the first segment as before.
    public async setShowingImageDescriptions(
        isOn: boolean,
        keepUsableHighlight: boolean = false,
    ) {
        const page = this.showOrHideImageDescriptions(isOn);
        if (this.showingImageDescriptions && page) {
            // Make sure audio recording is set up for the image descriptions, whether
            // they are new (and empty) or they already exist.  See BL-14436.
            await this.setupAndUpdateMarkupAsync(keepUsableHighlight);
            // The main reason for this is that we may need to change the enabled state
            // of buttons so the audio highlight can be moved into the image description.
            await this.changeStateAndSetExpectedAsync("record");
        }
        // If the highlight was on something not currently visible, move the selection
        const current = this.getCurrentHighlight();
        if (page && current && !this.isVisible(current)) {
            this.removeAudioCurrentFromPageDocBody();
            await this.setCurrentAudioElementToDefaultAsync();
        }
        // Whether or not we had to move the selection, some button states may need to change.
        // For example, perhaps there was previously nowhere for the 'next' button to take us,
        // but now we revealed a canvas element which is set to be after the current element.
        await this.updateButtonStateAsync("record");
        this.updateDisplay();
    }

    // Shows the page's image descriptions (setting them up if they are not there yet) or hides
    // them, and returns the page body (null when there is no page).
    private showOrHideImageDescriptions(isOn: boolean): HTMLElement | null {
        this.showingImageDescriptions = isOn;
        const page = getPageIframeBody();
        if (!page) {
            return null;
        }
        if (isOn) {
            showImageDescriptions(page);
            setupImageDescriptions(
                page,
                () => {},
                () => {},
            );
        } else {
            hideImageDescriptions(page);
        }
        return page;
    }

    // Puts the playback order controls on each visible translation group. It runs again while
    // they show (handleNewPageReady re-runs on the same page), so it clears the old ones first:
    // each group must have exactly one set, wired to the playbackOrderCache built here.
    private showPlaybackOrderUi(docBody: HTMLElement) {
        this.removeAudioCurrentFromPageDocBody();
        this.removePlaybackOrderContainers(docBody);
        this.playbackOrderCache = [];
        const translationGroups = this.getVisibleTranslationGroups(docBody);
        if (translationGroups.length < 1) {
            // no point in displaying playback order if there aren't any recordable divs
            return;
        }

        for (let i = 0; i < translationGroups.length; i++) {
            const currentTranslationGroup = translationGroups[i];
            const newDiv = `<div class="bloom-ui ${kPlaybackOrderContainerClass}"></div>`;
            currentTranslationGroup.insertAdjacentHTML("afterbegin", newDiv);
            const containerDivs =
                currentTranslationGroup.parentElement!.getElementsByClassName(
                    kPlaybackOrderContainerClass,
                );
            if (containerDivs.length !== 1) {
                continue; // paranoia, we just put it there!
            }
            const containerDiv = <HTMLDivElement>containerDivs[0];
            if (containerDiv === null) {
                continue; // paranoia, we just put it there!
            }
            const existingTabindex =
                currentTranslationGroup.getAttribute("tabindex");
            this.playbackOrderCache.push({
                containerDiv: containerDiv,
                sourceTranslationGroup: currentTranslationGroup,
                // Give any translationGroup that doesn't already have a tabindex, an index of 999.
                myPosition: existingTabindex ? Number(existingTabindex) : 999,
            });
        }
        this.sortOutTabindexValues();
        this.renderPlaybackControls();
        this.uiState.inShowPlaybackOrderMode = true;
        this.notifyStateChanged();
        this.inShowPlaybackOrderMode = true;
    }

    private renderPlaybackControls() {
        const cacheLength = this.playbackOrderCache.length;
        for (let i = 0; i < cacheLength; i++) {
            // "birth" the React component inside the containerDiv
            const playbackOrderObj = this.playbackOrderCache[i];
            this.renderOnePlaybackOrderButtonSet(cacheLength, playbackOrderObj);
        }
    }

    private sortOutTabindexValues() {
        this.playbackOrderCache.sort((a, b) => {
            return a.myPosition - b.myPosition;
        });
        // Some of the translationGroups don't yet have a tabindex; reset all of them.
        for (let i = 0; i < this.playbackOrderCache.length; i++) {
            const playbackOrderInfo = this.playbackOrderCache[i];
            this.setTabindexInCacheAndHtml(playbackOrderInfo, i + 1); // NOT zero-based
        }
    }

    private setTabindexInCacheAndHtml(
        playbackOrderInfo: IPlaybackOrderInfo,
        index: number,
    ) {
        playbackOrderInfo.sourceTranslationGroup.setAttribute(
            "tabindex",
            index.toString(),
        );
        playbackOrderInfo.myPosition = index;
    }

    private renderOnePlaybackOrderButtonSet(
        listSize: number,
        playbackOrderInfo: IPlaybackOrderInfo,
    ): void {
        renderRoot(
            React.createElement(PlaybackOrderControls, {
                maxOrder: listSize,
                orderOneBased: playbackOrderInfo.myPosition,
                onIncrease: bumpUp,
                onDecrease: bumpDown,
            }),
            playbackOrderInfo.containerDiv,
        );
    }

    // 'bumpUp' means increase 'myOrderNum' (Add button), or move this translationGroup
    // closer to the end of the recording order.
    public bumpUp(whichPositionToBump: number) {
        if (
            whichPositionToBump >= this.playbackOrderCache.length ||
            whichPositionToBump < 1
        ) {
            return; // The React controls should ensure this anyway.
        }
        const srcInfo = this.playbackOrderCache[whichPositionToBump - 1];
        const destInfo = this.playbackOrderCache[whichPositionToBump];
        this.setTabindexInCacheAndHtml(srcInfo, whichPositionToBump + 1);
        this.setTabindexInCacheAndHtml(destInfo, whichPositionToBump);

        // re-sort
        this.sortOutTabindexValues();
        this.renderPlaybackControls();
    }

    // 'bumpDown' means decrease 'myOrderNum' (Remove button), or move this translationGroup
    // closer to the beginning of the recording order.
    public bumpDown(whichPositionToBump: number) {
        if (
            whichPositionToBump < 2 ||
            whichPositionToBump > this.playbackOrderCache.length
        ) {
            return; // The React controls should ensure this anyway.
        }
        const srcInfo = this.playbackOrderCache[whichPositionToBump - 1];
        const destInfo = this.playbackOrderCache[whichPositionToBump - 2];
        this.setTabindexInCacheAndHtml(srcInfo, whichPositionToBump - 1);
        this.setTabindexInCacheAndHtml(destInfo, whichPositionToBump);

        // re-sort
        this.sortOutTabindexValues();
        this.renderPlaybackControls();
    }

    // NOTE: This function kicks off some async work, but doesn't await them. (yet?)
    private removePlaybackOrderUi(
        docBody: HTMLElement,
        leaveChecked: boolean = false,
    ) {
        this.removePlaybackOrderContainers(docBody);
        this.uiState.inShowPlaybackOrderMode = false;
        this.notifyStateChanged();
        if (!leaveChecked) {
            // If we're staying on the same page, update the display to show the highlighted
            // audio element.  If we're leaving the page, don't try to update the display.
            // This leads to an unterminated recursion that freezes Bloom.  See BL-14898.
            this.setCurrentAudioElementToDefaultAsync();
        }
    }

    // Takes the playback order controls off every translation group in the page, unmounting
    // the React root that each set of controls was rendered into.
    private removePlaybackOrderContainers(docBody: HTMLElement) {
        Array.from(
            docBody.getElementsByClassName(kPlaybackOrderContainerClass),
        ).forEach((container) => {
            unmountRoot(container);
            container.remove();
        });
    }

    private getVisibleTranslationGroups(
        docBody: HTMLElement,
    ): HTMLDivElement[] {
        const result: HTMLDivElement[] = [];
        const transGroups = docBody.getElementsByClassName(
            kBloomTranslationGroupClass,
        );
        for (let i = 0; i < transGroups.length; i++) {
            const currentTranslationGroup = <HTMLDivElement>transGroups.item(i);
            if (!this.isVisible(currentTranslationGroup)) {
                continue;
            }
            const visibleEditables = Array.from(
                currentTranslationGroup.getElementsByClassName(
                    "bloom-editable",
                ),
            ).filter((elem) => this.isVisible(elem));
            if (visibleEditables.length > 0) {
                result.push(currentTranslationGroup);
            }
        }
        return result;
    }

    // Update the input element (e.g. checkbox) which visually represents the recording mode and updates the textbox markup to reflect the new mode.
    public async setRecordingModeAsync(
        recordingMode: RecordingMode,
        forceOverwrite: boolean = false,
    ): Promise<void> {
        // Which branch we take below depends on the mode the current text box is in *before*
        // this switch. Use this.recordingMode, which is re-derived from the current box/page
        // (initializeAudioRecordingMode). We must NOT use a remembered
        // "previous mode" field here: this is a session-long singleton and such a field is not
        // reset when the page or current box changes, so a stale value sends us down the wrong
        // branch and skips the textbox->sentence markup conversion. That was BL-15300: after
        // clearing a whole-text-box recording and switching to Record by Sentence, the whole
        // box was highlighted instead of the first sentence, because the box was never split
        // into per-sentence spans.
        const modeBeforeSwitch = this.recordingMode;
        this.recordingMode = recordingMode;

        // Check if there are any audio recordings present.
        //   If so, these would become invalidated (and deleted down the road when the book's unnecessary files gets cleaned up)
        //   Warn the user if this deletion could happen
        //   We detect this state by relying on the same logic that turns on the Listen button when an audio recording is present
        if (!forceOverwrite && this.doesRecordingExistForCurrentSelection()) {
            if (
                this.recordingMode === RecordingMode.TextBox &&
                this.getCurrentPlaybackMode() === RecordingMode.TextBox
            ) {
                return;
            }
        }

        // Update the collection's default recording span mode to the new value
        // Note: We don't actually await the completion of this work.
        postJson("talkingBook/defaultAudioRecordingMode", this.recordingMode);
        this.cachedCollectionDefaultRecordingMode = this.recordingMode;

        let result;
        // Update the UI after clicking the checkbox
        if (modeBeforeSwitch === RecordingMode.TextBox) {
            // This also implies converting the playback mode to Sentence, because we disallow Recording=Sentence,Playback=TextBox.
            // Enhance: Maybe don't bother if the current playback mode is already sentence?
            // Enhance: Maybe it means that you should be less aggressively trying to convert Markup into Playback=TextBox. Or that Clear should be more aggressively attempting ton convert into Playback=Sentence.

            const currentTextBox = this.getCurrentTextBox();
            if (currentTextBox) {
                this.updateMarkupForTextBox(
                    currentTextBox,
                    this.recordingMode,
                    RecordingMode.Sentence,
                );
            }
            await this.resetCurrentAudioElementAsync();

            this.clearAudioSplit();

            // Enhance: Maybe could be Play if the current sentence already has text available?
            // Enhance: Maybe this function could have a Fallback optional parameter. And it would try to set Play, but switch to Record if not available.
            result = this.changeStateAndSetExpectedAsync("record");
        } else {
            // From Sentence -> TextBox, we don't convert the playback mode.
            // (since until/unless the user actually makes a new whole-text-box recording, we actually still have by-sentence recordings we can play)
            // Note: Calling updateMarkup to switch to TextBox and then calling it again to switch back to Sentence will generate different ID's
            // which means that existing audio will be purged soon and lost.
            // So, we delay actually changing the markup until the user actually records something
            // (Alternatively, I guess you can change here but you need to add UI to prevent the user from accidentally losing their recordings).

            const currentTextBox = this.getCurrentTextBox();
            if (currentTextBox) {
                this.persistRecordingMode(currentTextBox, this.recordingMode);
                await this.setCurrentAudioElementBasedOnRecordingModeAsync(
                    currentTextBox,
                );
                result = this.changeStateAndSetExpectedAsync("record");
            }
        }
        return result;
    }

    public persistRecordingMode(
        element: Element,
        recordingMode: RecordingMode = this.recordingMode,
    ) {
        console.assert(
            recordingMode !== RecordingMode.Unknown,
            "AudioRecordingMode should not be set to Unknown",
        );
        if (this.isSentenceBoxSavedAsTextBox(element)) {
            // Keep the saved mode. When Bloom 4.5 split a whole-text-box recording into one per
            // sentence, it kept the original, which Bloom deletes as unused once the saved mode is
            // not TextBox.
            return;
        }
        element.setAttribute("data-audiorecordingmode", recordingMode);

        // This only set the RECORDING mode. Don't touch the audio-sentence markup, which represents the PLAYBACK mode.
    }

    // The body of the editable page, a root for searching for document content.
    // (This survives only because it is part of IAudioRecorder, which lets other code and the
    // unit tests get at the page body through the recorder; the lookup itself lives in shared.ts.)
    public getPageDocBody(): HTMLElement | null {
        return getPageIframeBody();
    }

    // The body of the editable page, a root for searching for document content.
    public getPageDocBodyJQuery(): JQuery {
        // Enhance: Delete all references one day
        const body = this.getPageDocBody();
        if (!body) return $();
        return $(body);
    }

    // Returns the element (could be either div, span, etc.) which is currently highlighted.
    public getCurrentHighlight(): HTMLElement | null {
        // ENHANCE: I don't think this really needs to be here?
        if (!this.getPageDocBodyJQuery().length) {
            // The first one is probably the right one when this case is triggered, but even if not, it's better than nothing.
            this.setCurrentAudioElementToDefaultAsync();
        }

        return this.highlightedElement;
    }

    // Returns the text of the currently highlighted element
    public getCurrentText(): string {
        const currentHighlight = this.getCurrentHighlight();
        if (currentHighlight) {
            return currentHighlight.innerText;
        }
        return "";
    }

    public getFirstAudioSentenceWithinElement(
        element: Element | null,
    ): Element | null {
        const audioSentences = this.getAudioSegmentsWithinElement(element);
        if (!audioSentences || audioSentences.length === 0) {
            return null;
        }

        return audioSentences[0];
    }

    public getAudioSegmentsWithinElement(element: Element | null): Element[] {
        const audioSegments: Element[] = [];

        if (element) {
            if (element.classList.contains(kAudioSentence)) {
                audioSegments.push(element);
            } else {
                const collection =
                    element.getElementsByClassName(kAudioSentence);
                for (let i = 0; i < collection.length; ++i) {
                    const audioSentenceElement = collection.item(i);
                    if (audioSentenceElement) {
                        audioSegments.push(audioSentenceElement);
                    }
                }
            }
        }

        return audioSegments;
    }

    // Returns a list of the audio segments (those with class "audio-sentence") in the text box (definitely a div) corresponding to the currently highlighted element (not necessariliy a div)
    public getAudioSegmentsInCurrentTextBox(): Element[] {
        const currentTextBox = this.getCurrentTextBox();
        const audioSegments =
            this.getAudioSegmentsWithinElement(currentTextBox);
        return audioSegments;
    }

    // Returns the Text Box div with the Current Highlight on it (that is, the one with .ui-audioCurrent class applied)
    // One difference between this function and getCurrentHighlight is that if the currently-highlighted element is not a div, then getCurrentTextBox() walks up the tree to find its most recent ancestor div. (whereas getCurrentHighlight can return non-div elements)
    // This function will also attempt to set it in case no such Current Highlight exists (which is often an erroneous state arrived at by race condition)
    public getCurrentTextBox(maySetHighlight = true): HTMLElement | null {
        const pageBody = this.getPageDocBody();
        if (
            !pageBody ||
            // Tests may not have a value for 'showPlaybackInput'.
            this.inShowPlaybackOrderMode
        ) {
            return null;
        }

        let current = this.getHighlightOnThisPage(pageBody);
        if (current && !this.isVisible(current)) current = null;

        if (!current && maySetHighlight) {
            // Oops, highlightedElement not set or not visible. Just going to have to stick it onto the first element.

            // ENHANCE: Theoretically, we should await this. (Or at least, the end of the function should await this promise
            // That means all the callers should be async'ify'd, which is like... everything. :(
            // But the only asynchronous work done is if you try to fallback by setting the current audio element
            // Luckily for us, setCurrentAudioElementToFirstAudioElementAsync() does enough work synchronously to allow
            // the rest of this function to complete without bothering to await the asynchronous work.
            //
            // So, I've made two versions of this function.
            // 1) This original version (that includes the asynchronous fallback)
            // 2) Also a synchronous (but no fallback) version of this function called getCurrentTextBoxSync()
            this.setCurrentAudioElementToDefaultAsync();
            current = this.getHighlightOnThisPage(pageBody);
        }

        return current
            ? <HTMLElement | null>this.getTextBoxOfElement(current)
            : null;
    }

    // The highlighted element as it is in the page now. After a page change, or when the page's
    // content is replaced, highlightedElement can still be an element of the old content, which is
    // no longer in the page; then this is the element of the page with the same id, or null when
    // the page has none (a picture-only page after a page of text, BL-17501). It does not move the
    // highlight: reestablishCurrentHighlightIfNeeded does that, and refreshes what the page shows.
    private getHighlightOnThisPage(pageBody: HTMLElement): HTMLElement | null {
        const current = this.highlightedElement;
        if (!current || pageBody.contains(current)) return current;
        return current.id
            ? pageBody.ownerDocument.getElementById(current.id)
            : null;
    }

    public getAudioCurrentElement(): HTMLElement | null {
        return this.highlightedElement;
    }

    // Gets the current text box. If none exists, immediately returns null.
    public getCurrentTextBoxSync(): HTMLElement | null {
        // TODO: Refactor the old getCurrentTextBox to something like: getCurrentTextBoxWithFallbackAsync
        // After that, you can rename this function to getCurrentTextBox

        if (
            !this.getPageDocBody() ||
            // Tests may not have a value for 'showPlaybackInput'.
            this.inShowPlaybackOrderMode
        ) {
            return null;
        }

        const currentItem = this.highlightedElement;
        if (!currentItem) {
            // Oops, highlightedElement not set. Just give up.
            return null;
        }

        const currentTextBox = this.getTextBoxOfElement(currentItem);
        console.assert(!!currentTextBox, "CurrentTextBox should not be null");
        return <HTMLElement>currentTextBox;
    }

    // Returns the text box corresponding to this element.
    //   If element is a sentence span, it would return its most recent ancestor div which is a text box.
    //   If element is already a text box, it will return itself.
    //   Returns null if no ancestor which is a text box could be found.
    private getTextBoxOfElement(element: Element | null): Element | null {
        let currToExamine: Element | null = element;

        while (
            currToExamine &&
            !this.isRecordableDiv(currToExamine, true, false)
        ) {
            // Recursively go up the tree to find the enclosing div, if necessary
            currToExamine = currToExamine.parentElement; // Will return null if no parent
        }

        return currToExamine;
    }

    // Determines which element should receive the Current Highlight
    //   (Notably, checks to see if we should move from the existing Current Highlight (determined via CSS classes) to the actively focused element instead.)
    private async getWhichTextBoxShouldReceiveHighlightAsync(): Promise<HTMLElement | null> {
        const pageFrame = getPageIFrame();

        // Determine which element should receive the current highlight
        if (
            pageFrame &&
            pageFrame.contentDocument &&
            pageFrame.contentDocument.activeElement &&
            this.isRecordableDiv(pageFrame.contentDocument.activeElement)
        ) {
            // FYI: The active element is the one that has "focus."  It may be a lot of other elements on the page, so definitely make sure to check that it is valid first (e.g. check IsRecordableDiv())
            // If the cursor is within a span within a div, it is the div that is the activeElement.  This is both a good thing (when we want to know what div the user is in) and a bad thing (in by sentence mode, we'd really prefer to know what span they're in but this is not trivial)
            return pageFrame.contentDocument.activeElement as HTMLElement;
        } else {
            const currentTextBox = this.getCurrentTextBox();

            if (currentTextBox) {
                return currentTextBox;
            } else {
                return await this.setCurrentAudioElementToDefaultAsync();
            }
        }
    }

    // showImageDescriptions: whether the page's image descriptions should show now; leave it out
    // to keep the current setting.
    public async handleNewPageReady(
        deshroudPhraseDelimiters?: (page: HTMLElement | null) => void,
        showImageDescriptions?: boolean,
    ): Promise<void> {
        this.haveAudio = false; // assume the new page has no audio until we find out otherwise
        // Changing the page causes the previous page's audio to stop playing (be "emptied").
        ++this.currentAudioSessionNum;

        // FYI, it is possible for handleNewPageReady to be called without updateMarkup() being called
        // (e.g. when opening the toolbox with an empty text box).
        this.initializeAudioRecordingMode();
        const docBody = this.getPageDocBody();

        // Defensive cleanup: strip any ui-audioCurrent class left by older Bloom versions that used DOM marking.
        // Modern code tracks the highlight via this.highlightedElement instead.
        Array.from(
            docBody?.getElementsByClassName("ui-audioCurrent") ?? [],
        ).forEach((el) => el.classList.remove("ui-audioCurrent"));

        // The playback-order UI below numbers only the boxes that show, so the page's image
        // descriptions must already show (or be hidden) as asked.
        if (showImageDescriptions !== undefined) {
            this.showOrHideImageDescriptions(showImageDescriptions);
        }

        // This check needs to be before the check for recordable divs below (which may return immediately), because sometimes
        // we may have empty textboxes that should nevertheless show the playback order UI.
        if (this.inShowPlaybackOrderMode) {
            if (docBody) {
                this.showPlaybackOrderUi(docBody);
            }
        }

        // The toolbox calls newPageReady() a second time soon after the first (see
        // useToolLifecycle.ts), and the visibility observer calls this again on the same
        // page. By then the user may have moved the highlight (Next, Back, a click), so on
        // a page we have already set up, a highlight that is still usable stays where it is.
        const isPageAlreadySetUp = !!docBody && docBody === this.pageBodySetUp;
        this.pageBodySetUp = docBody ?? undefined;
        if (docBody && !isPageAlreadySetUp) {
            // A page change leaves the highlight in the previous page's document. Carry it onto
            // this page by id, or drop it, so that nothing reads the previous page's box.
            this.highlightedElement = this.getHighlightOnThisPage(docBody);
        }

        // The proper display setup must be in place before trying to update the audio markup.
        // See BL-14436.
        await this.setShowingImageDescriptions(
            this.showingImageDescriptions,
            isPageAlreadySetUp,
        );

        this.watchElementsThatMightChangeAffectingVisibility(); // before we might return early if there are none!
        this.watchForHighlightGettingDetached();
        const editable = this.getRecordableDivs(true, false);
        docBody?.addEventListener(
            "mousedown",
            this.moveRecordingHighlightToClick,
            {
                capture: true,
            },
        );
        if (editable.length === 0) {
            // no editable text on this page.
            this.haveAudio = false; // appropriately disables some advanced controls
            const result = this.changeStateAndSetExpectedAsync("");
            this.updateDisplay();
            return result;
        } else {
            if (deshroudPhraseDelimiters)
                deshroudPhraseDelimiters(this.getPageDocBody());
            await this.setupAndUpdateMarkupAsync(isPageAlreadySetUp);

            // See comment on this method.
            this.ensureHighlight(20);
        }

        this.updateDisplay();
    }

    // Declared in this unusual way so we can use it as an event handler without messing with bind
    // and still get the right 'this'.
    private moveRecordingHighlightToClick = async (event: MouseEvent) => {
        const target = event.target as HTMLElement;
        // Ignore clicks on CKEditor's floating UI. Its formatting toolbar (.cke_float) and its
        // popups -- combo/dropdown panels (.cke_panel), the color picker (.cke_colorpanel), and
        // the context menu (.cke_menu) -- all float inside the page's document body, so this
        // capture-phase mousedown listener catches them. None of them is (or contains) an audio
        // element, so moveRecordingHighlightToElement would treat such a click as "clicked outside
        // everything" and remove the current talking-book highlight (also disabling the recording
        // controls via changeStateAndSetExpectedAsync("")). These widgets act on the text box that
        // is already highlighted, so we must leave the highlight alone. The inline-editable content
        // is not inside any of these containers, so real content clicks still move the highlight.
        // (Keyboard formatting shortcuts such as Ctrl+B don't fire mousedown, which is why they
        // were unaffected.)
        if (
            target.closest(".cke_float, .cke_panel, .cke_colorpanel, .cke_menu")
        )
            return;
        await this.moveRecordingHighlightToElement(target);
    };

    // If we can somehow set audio recording to something associated with the argumennt, do so
    // and return true. (If it's already the current highlight, do nothing and return true).
    // If the element is something like a canvas element image that can't be recorded,
    // highlight nothing and return false.
    private async moveRecordingHighlightToElement(
        target: HTMLElement,
    ): Promise<boolean> {
        // Probably redundant, but some nasty things can happen when we try to changeStateAndSetExpectedAsync()
        // when setSoundAndHighlightAsync() didn't actually set the highlight because we're in another tool.
        // This makes things a little safer.
        if (!this.doesEffectiveToolPlayAudio()) return false;
        let boxToSelect = target.closest(kAudioSentenceClassSelector);
        if (!boxToSelect) {
            // if it isn't one and isn't inside one, see if it contains one
            boxToSelect = target.getElementsByClassName(kAudioSentence)[0];
        }
        if (boxToSelect) {
            const textBox = this.getTextBoxOfElement(boxToSelect);
            if (!this.isRecordableDiv(textBox)) {
                // we just can't select anything here (probably it's empty)
                boxToSelect = null;
            }
            if (
                this.getRecordingModeOfTextBox(textBox) ===
                RecordingMode.TextBox
            ) {
                boxToSelect = textBox;
            }
        }
        const oldHighlight = this.getCurrentHighlight();
        if (!boxToSelect) {
            this.resetAudioIfPaused();
            this.removeAudioCurrentFromPageDocBody();
            await this.changeStateAndSetExpectedAsync("");
            this.updateDisplay(false);
            return false;
        }
        if (boxToSelect !== oldHighlight) {
            this.resetAudioIfPaused();

            await this.setSoundAndHighlightAsync({
                newElement: boxToSelect,
                shouldScrollToElement: true,
            });
            await this.changeStateAndSetExpectedAsync("record");
        }
        return true;
    }

    private visibilityObserver: MutationObserver | null = null;

    private removeVisibilityObserver() {
        if (this.visibilityObserver) {
            this.visibilityObserver.disconnect();
            this.visibilityObserver = null;
        }
    }

    private highlightIntegrityObserver: MutationObserver | null = null;
    // The body the integrity observer is currently watching, so repair code can notice when
    // the page frame has navigated to a new document that isn't being watched yet.
    private highlightIntegrityObservedBody: HTMLElement | null = null;

    private removeHighlightIntegrityObserver() {
        if (this.highlightIntegrityObserver) {
            this.highlightIntegrityObserver.disconnect();
            this.highlightIntegrityObserver = null;
        }
        this.highlightIntegrityObservedBody = null;
    }

    // CKEditor's initialization can replace paragraphs inside an editable a beat after the
    // page loads. That silently detaches the nodes the current highlight's Ranges point at:
    // the highlight stays registered but paints nothing, so it visibly flashed off until the
    // next ensureHighlight tick (up to 200ms later) re-registered it (BL-15300). Instead,
    // watch for DOM changes that kill the highlight and repair it on the spot -- a
    // MutationObserver callback runs before the browser paints the frame containing the
    // mutation, so the repair never shows.
    private watchForHighlightGettingDetached() {
        this.removeHighlightIntegrityObserver();
        const pageBody = this.getPageDocBody();
        if (!pageBody) {
            return;
        }
        this.highlightIntegrityObserver = new MutationObserver(() => {
            // Repair-in-place only. Never select something new from here: during typing, the
            // markup update replaces spans and then moves the highlight itself, and a
            // select-the-default round from this observer would race it.
            // Also do nothing if this instance is not the current AudioRecording (mainly a
            // concern in unit tests, which create several instances against a shared page).
            if (
                !this.isTalkingBookToolRunning ||
                !this.highlightedElement ||
                (theOneAudioRecorder && theOneAudioRecorder !== this)
            ) {
                return;
            }
            const currentPageBody = this.getPageDocBody();
            if (currentPageBody) {
                this.repairCurrentHighlightInPlace(currentPageBody);
            }
        });
        this.highlightIntegrityObserver.observe(pageBody, {
            childList: true,
            subtree: true,
        });
        this.highlightIntegrityObservedBody = pageBody;
    }

    private watchElementsThatMightChangeAffectingVisibility() {
        this.removeVisibilityObserver();
        this.visibilityObserver = new MutationObserver((_) => {
            this.handleNewPageReady();
        });
        const divs = this.getDivsThatMightChangeAffectingVisibility();
        for (let i = 0; i < divs.length; i++) {
            this.visibilityObserver.observe(divs[i], {
                attributes: true,
                // Currently, the only elements that change causing visibility issues are
                // the keywords associated with slider items and the parent of the page,
                // changes to which can cause correct and wrong items to appear and disappear
                // in Bloom Games as we change modes or check answers (etc).
                // In all these cases, the only attribute that affects visibility
                // is currently class. If that changes, we'll need to add more attributes.
                attributeFilter: ["class"],
            });
        }
    }

    private getDivsThatMightChangeAffectingVisibility() {
        const pageBody = this.getPageDocBody();
        if (!pageBody) {
            return []; // shouldn't happen
        }
        const result = Array.from(
            // I don't much like that this function knows about this class, which belongs to a particular kind
            // of item in a particular kind of game. But I don't see how to encapsulate it better.
            // Slider: this line is only neded for the drag-word-slider game, which is mostly commented
            // out for now. But if we remove it here we have to further complicate things by providing
            // an alternative to convert to an array. I decided to just leave it in.
            pageBody.getElementsByClassName("bloom-wordChoice"),
        );
        result.push(pageBody.parentElement!);
        return result;
    }

    private ensureHighlightToken?: ReturnType<typeof setTimeout>;
    private subElementHighlightTimeoutToken?: ReturnType<typeof setTimeout>;
    private startRecordTimeoutToken?: ReturnType<typeof setTimeout>;

    // This is a monumentally ugly workaround for BL-10471, a problem where a page has an image description
    // recorded in sentence mode that comes before a main body recorded in text mode. Somehow, things happen
    // out of order, such that although various things (including early calls to getCurrentTextBox)
    // put the highlight on the first sentence of the image description, later on that element is replaced
    // by another that does not have the highlight. I've confirmed this with debug code that sets an extra
    // attribute on the span when adding the highlight class: nothing else touches the new attribute, yet
    // it is missing from the page along with the highlight.
    // On the other hand, a mutation observer added at to the page at the same time as the highlight detects
    // no unexpected changes after setting the highlight.
    // The problem rarely happens in Firefox 92, perhaps once in 20 times, so I have had no luck using the
    // debugger to break when the object is modified.
    // The problem happens more often, though not always, when debugging in Firefox 60. However, Firefox 60
    // does not have the break-on-modification capability.
    // I added alerts everywhere that I could think of that might be modifying the DOM; parts of
    // makeAudioSentenceElements seemed most likely. None triggered when the problem happened.
    // After spending two days without useful progress, and considering that this only happens in a very rare
    // special case, I decided to just do this: at short intervals for a few seconds after initializing
    // the page, if we don't have a highlight we'll try again to make one.
    // Note that we don't stop this loop when we detect that there is a highlight, or after making one;
    // the problem we're trying to fix is that even though we have one it may unexpectedly go away.
    // We could go on doing this forever...there should always be something highlighted while this tool is
    // active, if there's any recordable text...but the problem seems to be transient so we may as well stop
    // and not go on using up cpu cycles forever. On my computer, 4 seconds is very generous...a half second
    // would do it...but other computers are slower.
    private ensureHighlight(repeats: number) {
        // Stop the loop if the tool has been hidden (toolbox closed or a different tool selected).
        // Otherwise we would re-establish the highlight that handleToolHiding just cleared, leaving
        // it stuck on the page after the tool is gone (BL-15300). getEffectiveToolId() can still be
        // "talkingBook" right after closing, so isTalkingBookToolRunning -- which handleToolHiding clears -- is the
        // reliable signal that the tool is actually running.
        if (!this.isTalkingBookToolRunning) {
            return;
        }
        this.reestablishCurrentHighlightIfNeeded();
        if (repeats > 0) {
            this.ensureHighlightToken = setTimeout(
                () => this.ensureHighlight(repeats - 1),
                200,
            );
        }
    }

    // Make sure the current-audio pseudo-element highlight is actually registered against the
    // *live* page document. This runs repeatedly for a few seconds after a page loads (see
    // ensureHighlight).
    //
    // The visible highlight is a ::highlight registered in the page frame's CSS.highlights, over
    // Ranges pointing at nodes in the page document. this.highlightedElement holds those nodes.
    // When the page frame reloads (which can happen a beat after we first select the current
    // element), this.highlightedElement is left pointing at a node in the *previous*, now
    // detached document. refreshHighlights then reads the highlight registry from that node's
    // window -- which is null for a detached document -- and silently does nothing, so no
    // highlight appears. This is intermittent because it depends on whether a reload lands after
    // we selected the element (BL-15300: "on page change, text is rarely highlighted").
    //
    // isVisible()/isConnected can't catch this: a node in a detached document is still
    // "connected" to that old document. So we test membership in the *current* page document
    // instead, re-point at the equivalent live node by id, and re-register the highlight.
    private reestablishCurrentHighlightIfNeeded(): void {
        // Never (re-)establish the highlight while the tool is hidden; that would put back the
        // highlight handleToolHiding cleared when the toolbox was closed (BL-15300).
        if (!this.isTalkingBookToolRunning) {
            return;
        }
        const pageBody = this.getPageDocBody();
        if (!pageBody) {
            return;
        }
        if (!this.repairCurrentHighlightInPlace(pageBody)) {
            // Nothing is selected, or the selected element no longer exists on this page;
            // select the default (which also registers the highlight).
            this.setCurrentAudioElementToDefaultAsync();
        }
    }

    // Repair the current highlight in place after the DOM changed under it: re-point
    // this.highlightedElement at the live element with the same id if its document was
    // replaced, and re-register the ::highlight if it is missing or its Ranges point at
    // detached nodes (CKEditor's initialization can replace the paragraphs they lived in,
    // leaving a highlight that paints nothing). Deliberately does NOT choose a new selection:
    // returns false when there is no highlighted element, or its element no longer exists on
    // the page at all, and leaves what to do about that to the caller. Returns true when the
    // highlight is healthy (repaired, already fine, or intentionally suppressed).
    private repairCurrentHighlightInPlace(pageBody: HTMLElement): boolean {
        const liveDocument = pageBody.ownerDocument;

        // The previous page's ensureHighlight ticks can carry the highlight onto a NEW page
        // document (repairing by id below) well before that page's own handleNewPageReady has
        // attached the integrity observer. Without an observer, a CKEditor paragraph
        // replacement in that window kills the highlight visibly. So make sure whatever
        // document we are repairing into is being watched.
        if (pageBody !== this.highlightIntegrityObservedBody) {
            this.watchForHighlightGettingDetached();
        }

        const current = this.highlightedElement;
        if (!current) {
            return false;
        }

        if (this.currentHighlightSuppressed || this.inShowPlaybackOrderMode) {
            // The highlight is intentionally not showing; nothing to repair.
            return true;
        }

        let mustRefresh = false;
        // When current belongs to a previous (detached) version of the page, or was replaced
        // within it, re-point at the equivalent live element, matched by id.
        const onThisPage = this.getHighlightOnThisPage(pageBody);
        if (!onThisPage) {
            return false;
        }
        if (onThisPage !== current) {
            this.highlightedElement = onThisPage;
            mustRefresh = true;
        }

        // Also refresh if the highlight simply isn't registered (the "it unexpectedly went away"
        // case the ensureHighlight loop was originally written for), or if it is registered but
        // its Ranges are dead. But don't needlessly re-register (and re-run color lookups) when
        // it is already present and healthy.
        const liveWindow = liveDocument.defaultView as
            | (Window & { CSS?: { highlights?: Map<string, unknown> } })
            | null;
        const alreadyRegistered =
            !!liveWindow?.CSS?.highlights?.has(currentHighlightName);
        if (
            mustRefresh ||
            !alreadyRegistered ||
            this.audioHighlightManager.currentHighlightHasDeadRanges(pageBody)
        ) {
            this.refreshAudioTextHighlights(this.highlightedElement);
        }
        return true;
    }
    public clearTimeouts() {
        this.clearSubElementHighlightTimeout();
        clearTimeout(this.ensureHighlightToken);
        this.ensureHighlightToken = undefined;
        this.clearStartRecordTimeout();
    }

    private clearStartRecordTimeout() {
        clearTimeout(this.startRecordTimeoutToken);
        this.startRecordTimeoutToken = undefined;
    }

    // Should be called when whatever tool uses this is about to be hidden (e.g., changing tools or closing toolbox)
    public handleToolHiding() {
        this.isTalkingBookToolRunning = false;
        this.wiredPlayer = null;
        // This ensures that no in-progress playback gets resumed by a timeout or end-play handler
        // after the tool closes.
        ++this.currentAudioSessionNum;
        this.stopListeningForLevels();
        // In case this initialize loop is still going, stop it. Passing an invalid value won't hurt.
        this.clearTimeouts();

        // Need to clear out any state. The next time this tool gets reopened, there is no guarantee that it will be reopened in the same context.
        this.recordingMode = RecordingMode.Unknown;
        this.pageBodySetUp = undefined;
        // Don't want to leave this markup around to confuse other things.
        this.removeAudioCurrentFromPageDocBody();
        this.removeVisibilityObserver();
        this.removeHighlightIntegrityObserver();
        this.getPageDocBody()?.removeEventListener(
            "mousedown",
            this.moveRecordingHighlightToClick,
            {
                capture: true,
            },
        );
        this.uiState.shouldShowDeviceMenu = false;
    }

    // Called upon handleNewPageReady(). Calls updateMarkup
    // keepUsableHighlight: leave the current highlight where it is if it is still usable on
    // this page (see isCurrentHighlightUsable), rather than moving it to the first segment.
    public async setupAndUpdateMarkupAsync(
        keepUsableHighlight: boolean = false,
    ): Promise<void> {
        // For this purpose we want to include canvas elements even if they are hidden to show an image description,
        // since they may become visible when the show image description checkbox is deselected without
        // this code running again.
        const recordables = this.getRecordableDivs(true, true, false);

        // Changing the mode of a box is a change that gets saved, so a save must wait for it.
        const mayChangeModes = recordables.some(
            (elem) =>
                this.isInDisallowedTextBoxMode(elem) ||
                this.isSentenceBoxSavedAsTextBox(elem),
        );
        const pageToHoldSavesOf = mayChangeModes
            ? getEditablePageBundleExports()
            : null;
        const delayId = "changeTextBoxesToSentenceMode";
        pageToHoldSavesOf?.addRequestPageContentDelay(delayId);
        try {
            const asyncTasks: Promise<() => void>[] = recordables.map(
                async (elem) => {
                    await new Recordable(elem).setMd5IfMissingAsync();
                    return this.tryGetUpdateMarkupForTextBoxActionAsync(elem);
                },
            );
            const updateFuncs = await Promise.all(asyncTasks);
            updateFuncs.forEach((x) => x());
        } finally {
            pageToHoldSavesOf?.removeRequestPageContentDelay(delayId);
        }

        // seting the current audio element right now is optional - we could also just wait around
        // for the first thing that calls getCurrentTextbox.
        // But let's just do it explicitly instead.
        if (!(keepUsableHighlight && this.isCurrentHighlightUsable())) {
            await this.resetCurrentAudioElementAsync();
        }

        return this.changeStateAndSetExpectedAsync("record");
    }

    // True if the current highlight is on the page being shown (re-pointed by id if the markup
    // update replaced its element), in a recordable text box, and of the kind the recording
    // mode records: a whole text box in TextBox mode, a segment within one in Sentence mode.
    private isCurrentHighlightUsable(): boolean {
        const pageBody = this.getPageDocBody();
        // The repair returns true without re-pointing a suppressed highlight, or one in
        // playback-order mode, so the highlight can still be off the page after it.
        if (
            !pageBody ||
            !this.repairCurrentHighlightInPlace(pageBody) ||
            this.isHighlightStale()
        ) {
            return false;
        }
        const current = this.highlightedElement!;
        // getTextBoxOfElement finds only a recordable box, but skips the check for one that
        // is hidden for now (a turned-off box header), which isVisible makes.
        const textBox = this.getTextBoxOfElement(current);
        if (!textBox || !this.isVisible(textBox)) {
            return false;
        }
        return (
            (current === textBox) ===
            (this.recordingMode === RecordingMode.TextBox)
        );
    }

    // Entry point for TalkingBookTool's updateMarkupAsync() function. Does similar but less work than setupAndUpdateMarkupAsync.
    // Makes no changes itself, just figures out what they should be and returns a function that will quickly do the update.
    // (Typically, the function will be executed immediately unless the user has further edited the document in the meantime.)
    public async getUpdateMarkupAction(
        editedBox: HTMLElement,
    ): Promise<() => void> {
        // Basic outline:
        // * This function gets called when the user types something
        // * First, see if we should update the Current Highlight to the element with the active focus instead.
        // * If the edited box is not the current one (after any move to the focus), bring its markup up to date;
        //   if the highlight did not move, that is all.
        // * Change the current box's HTML markup with the audio-sentence classes, ids, etc.
        // * Adjust the Current Highlight appropriately.
        const editables = this.getRecordableDivs(true, false);
        if (editables.length === 0) {
            // no editable text on this page.
            this.changeStateAndSetExpectedAsync("");
            return () => {
                // No updates needed because no editables
            };
        }

        // A click outside every box removes the highlight and disables the controls; looking for
        // the current box below then puts the highlight on the first box, without the controls.
        const hadHighlight = !!this.highlightedElement;
        // First, see if we should update the Current Highlight to the element with the active focus instead.
        const movedHighlight = await this.moveCurrentTextboxIfNeededAsync();
        const currentTextBox = this.getCurrentTextBox();

        // This runs a moment after the typing stops, and by then the person may have moved on
        // from the box they edited, such as to the Format dialog or into another box (BL-17462).
        // The edited box's markup must still catch up, or its text is never offered for
        // recording, but the highlight is not moved back to it (that would take the focus from
        // where the person now is). If the highlight stayed where it was in this pass, only Next
        // and Back are refreshed; if it moved, or was only now put on a box, the usual path below
        // handles that box and brings every button up to date.
        const editedBoxIsElsewhere =
            editedBox !== currentTextBox && editables.includes(editedBox);
        const updateEditedBox = editedBoxIsElsewhere
            ? await this.tryGetUpdateMarkupForTextBoxActionAsync(editedBox)
            : () => {};
        if (editedBoxIsElsewhere && hadHighlight && !movedHighlight) {
            return () => {
                updateEditedBox();
                // The new sentences may give Next or Back somewhere to go. Only those two are
                // refreshed: the person may already be recording or playing the highlighted
                // box, and the other buttons show that.
                if (this.highlightedElement) {
                    this.updateNextAndBackButtons();
                }
            };
        }

        if (!currentTextBox) {
            // This could be reached if you create a new page with the talking book tool open, or
            // while Show Playback Order hides the highlight. There is no current box to update,
            // but the edited box's markup still catches up.
            return updateEditedBox;
        }

        // Now we can carry on with changing the HTML markup with the audio-sentence classes, ids, etc.
        // Because the user has edited the document, any existing recordings are suspect.
        // Although some might still be useful, and some may survive, we think at this point it is more important
        // that the markup is consistent with the current text in preparation for updating the recordings to match.
        const updateTheElement =
            await this.tryGetUpdateMarkupForTextBoxActionAsync(currentTextBox);

        return async () => {
            updateEditedBox();
            // Save the index (position) of the highlighted sentence among its siblings
            // before markup changes the DOM.  IDs are regenerated when text changes, so
            // we use ordinal position instead — it survives ordinary edits.
            let previousHighlightIndex = -1;
            if (
                this.highlightedElement &&
                this.highlightedElement.isConnected &&
                currentTextBox
            ) {
                const sentences = Array.from(
                    currentTextBox.getElementsByClassName(kAudioSentence),
                );
                previousHighlightIndex = sentences.indexOf(
                    this.highlightedElement as Element,
                );
            }

            updateTheElement();
            // Adjust the current highlight appropriately
            // Regardless of whether it's present, we always need to set the current audio element
            // Obviously, when we update current markup, we normally set the current audio element afterward too.
            // The tricky case is when opening a hard split (version 4.5) book that has existing audio.
            // updateMarkupForCurrentText() does not run, but we still need it to move the current audio element.

            // I'd be happier if these functions didn't do anything async. But as far as I can tell, they
            // don't change anything that would interfere with typing if the user presses another key before
            // the async actions complete.
            await this.resetCurrentAudioElementAsync(currentTextBox);

            // cleanUpNbsps() in pageEditingMarkup.ts runs synchronously while we are suspended at the
            // first await above.  It unconditionally sets editableDiv.innerHTML, detaching
            // the span that resetCurrentAudioElementAsync just registered as highlightedElement.
            // IDs are preserved through that replacement, so we can recover the live DOM node.
            if (
                this.highlightedElement &&
                !this.highlightedElement.isConnected &&
                this.highlightedElement.id
            ) {
                const pageBody = this.getPageDocBody();
                const freshHighlight = pageBody
                    ? (pageBody.querySelector(
                          `#${this.highlightedElement.id}`,
                      ) as HTMLElement | null)
                    : null;
                if (freshHighlight) {
                    this.highlightedElement = freshHighlight;
                }
            }

            // resetCurrentAudioElementAsync always resets to the first sentence, but the
            // user was editing a specific sentence.  Restore by ordinal index; IDs are
            // regenerated when text changes so they cannot be used to find the same sentence.
            if (previousHighlightIndex >= 0 && currentTextBox) {
                const sentences =
                    currentTextBox.getElementsByClassName(kAudioSentence);
                const targetSentence = sentences.item(
                    previousHighlightIndex,
                ) as HTMLElement | null;
                if (targetSentence) {
                    this.highlightedElement = targetSentence;
                }
            }

            await this.changeStateAndSetExpectedAsync("record");
            this.refreshAudioTextHighlights(this.highlightedElement);
        };
    }

    // Note: This may temporarily put things into a funny state. We ask to move the highlight to the whole div regardless of what the recording mode is.
    // We have a bit of a chicken and egg problem here. The new recording mode still needs to be determined, and the audio-sentence markup is not applied yet either,
    // but it's easier to determine the recording mode and apply the audio-sentence markup if we move the current highlight first than vice-versa.
    // Calling resetCurrentAudioelement() should get us back into a 100% valid state.
    //
    // Returns true if the current text box was moved, false otherwise.
    private async moveCurrentTextboxIfNeededAsync(): Promise<boolean> {
        const currentTextBox = this.getCurrentTextBox();
        let selectedTextBox: HTMLElement | null;
        try {
            selectedTextBox =
                await this.getWhichTextBoxShouldReceiveHighlightAsync();
        } catch {
            // Don't bother moving it if there's any errors from awaiting it
            return false;
        }

        // Enhance: it would be nice/significantly more intuitive if this (or a stripped-down version that just moves the highlight/audio recording mode) could run when the mouse focus changes.
        if (selectedTextBox && currentTextBox != selectedTextBox) {
            this.setSoundAndHighlightAsync({
                newElement: selectedTextBox,
                // No need to scroll in this case... if it's changed becasue the user typed, something else (maybe CKEditor?) brings the text box into view.
                // And if it changed for some other reason, it's just some automatic setting of the current upon initialization.
                // We don't want to scroll in that case because may not be explicit user interaction
                shouldScrollToElement: false,
            });

            // We need to redo initialization
            this.initializeAudioRecordingMode();
            return true;
        }

        return false;
    }

    // Asynchronously works out how to update the markup on the specified text box, but only if the operation is currently allowed.
    // Returns a function which will actually do the update. A caller may drop it if further edits happened in the meantime;
    // run late, it marks up the text as it is then.
    // Exception: it corrects a wrong saved recording mode at once, since that does not affect the markup.
    private async tryGetUpdateMarkupForTextBoxActionAsync(
        textBox: HTMLElement,
    ): Promise<() => void> {
        const mustSplit = this.isInDisallowedTextBoxMode(textBox);
        // If the box has a whole-text-box recording, we leave its saved mode alone, because
        // changing it would orphan the recording.
        if (
            (mustSplit || this.isSentenceBoxSavedAsTextBox(textBox)) &&
            !(textBox.id && (await Recordable.isSentenceRecordedAsync(textBox)))
        ) {
            if (mustSplit) {
                return () => this.changeTextBoxToSentenceMode(textBox);
            }
            // The sentences may have recordings, so only the saved mode changes. Duplicating and
            // pasting go by it when they copy recordings.
            textBox.setAttribute(
                "data-audiorecordingmode",
                RecordingMode.Sentence,
            );
        }

        const recordable = new Recordable(textBox);

        const shouldUpdateMarkup = await recordable.shouldUpdateMarkupAsync();

        if (shouldUpdateMarkup) {
            const recordingMode = this.getRecordingModeOfTextBox(textBox);
            const playbackMode = this.getPlaybackMode(textBox);
            return this.getUpdateMarkupForTextBoxAction(
                textBox,
                recordingMode,
                playbackMode,
            );
        } else {
            return () => {
                // Just keep the code from changing the splits.
                // No notification right now, which I think in many cases would be fine
                // But if you want to add some notification UI, it can go here.
            };
        }
    }

    // True if the collection's subscription does not allow recording by whole text box.
    // (False if we don't know yet.)
    private isWholeTextBoxRecordingDisabled(): boolean {
        return this.wholeTextBoxAudioFeatureStatus?.enabled === false;
    }

    // True if the text box is set up for recording by whole text box, which the subscription
    // does not allow.
    private isInDisallowedTextBoxMode(textBox: HTMLElement): boolean {
        return (
            this.isWholeTextBoxRecordingDisabled() &&
            this.getRecordingModeOfTextBox(textBox) === RecordingMode.TextBox
        );
    }

    // Changes a text box that is set up for a single recording of the whole box, but doesn't have one,
    // so that it can be recorded by sentence. Needed when a book that was set up by someone whose
    // subscription allows recording by whole text box is edited in a collection whose subscription
    // doesn't (BL-17522).
    private changeTextBoxToSentenceMode(textBox: HTMLElement): void {
        // These describe a recording of the whole box, which this box doesn't have.
        // (They can be copied from the box that this one's text came from.)
        this.removeAudioSplitMarkup(textBox);
        textBox.removeAttribute("recordingmd5");

        this.updateMarkupForTextBox(
            textBox,
            RecordingMode.Sentence,
            RecordingMode.Sentence,
        );
        // Callers go on to choose what to highlight according to this.recordingMode.
        if (this.getCurrentTextBoxSync() === textBox) {
            this.recordingMode = RecordingMode.Sentence;
        }
    }

    // Called on initial setup and on toolbox updateMarkup(), including when a new page is created with Talking Book tab open
    // The 'playback' mode here is needed to distinguish how the markup elements are arranged
    // to store any current recording, as opposed to the recording mode which indicates how
    // we will make any new recording. The main case in which they are different is a textbox
    // recording that has been split in 4.5, which actually broke the recording up and
    // created audio-sentence elements with ids pointing to distinct recording files,
    // so that markup/playback were done as sentence mode, while a new recording would
    // be made at the textbox level.
    // Review: possibly 'audioMarkupMode' would be a better name than 'audioPlaybackMode'?
    private updateMarkupForTextBox(
        textBox: HTMLElement,
        audioRecordingMode: RecordingMode,
        audioPlaybackMode,
    ): void {
        const updateAction = this.getUpdateMarkupForTextBoxAction(
            textBox,
            audioRecordingMode,
            audioPlaybackMode,
        );
        updateAction();
    }
    private getUpdateMarkupForTextBoxAction(
        textBox: HTMLElement,
        audioRecordingMode: RecordingMode,
        audioPlaybackMode,
    ): () => void {
        return this.getActionToMakeAudioSentenceElements(
            $(textBox),
            audioRecordingMode,
            audioPlaybackMode,
        );
    }

    private async resetCurrentAudioElementAsync(
        currentTextBox?: HTMLElement | null,
    ): Promise<void> {
        if (currentTextBox === undefined) {
            currentTextBox = this.getCurrentTextBox();
        }

        if (!currentTextBox) {
            currentTextBox = await this.setCurrentAudioElementToDefaultAsync();
        } else {
            await this.setCurrentAudioElementBasedOnRecordingModeAsync(
                currentTextBox,
            );
        }

        // The below section of code is believed to be no longer necessary
        // * By the end of version 4.5 it doesn't seem necessary anymore but hard to say for sure because it only triggers non-deterministically
        // * Version 4.9 development: still wasn't observed to be necessary.
        // * Another version 4.9 test: 60 times in a row with no problem and no flash without this code.
        // TODO: Maybe we can try deleting the commented-out code in Version 4.10

        // Note: Marking up the Current Element needs to happen after CKEditor's onload() fully finishes.  (onload sets the HTML of the bloom-editable to its original value, so it can wipe out any changes made to the original value).
        //   There is a race condition as to which one finishes first.  We need to  finish AFTER Ckeditor's onload()
        //   Strange because... supposedly this gets called through:
        //   applyToolboxStateToUpdatedPage() -> doWhenPageReady() -> doWhenCkEditorReady() -> ... setupForRecording() -> updateMarkupAndControlsToCurrentText()
        //   That means that this is some code which EXPECTS the CkEditor to be fully loaded, but somehow onload() is still getting called afterward. needs more investigation.
        //     I suspect it might be a 2nd call to onload(). In some cases with high delays, you can observe that the toolbox is waiting for something (probaby CKEditor) to finish before it loads itself.
        //
        // Enhance (long-term): Why is onload() still called after doWhenCkEditorReady()?  Does updating the markup trigger an additional onload()?
        // In the short-term, to deal with that, we just call the function several times at various delays to try to get it right.
        //
        // Estimated failure rates:
        //   Synchronous (no timeout): 10/31 failure rate
        //   Nested timeouts (20, 20): I estimated 2/13 fail rate
        //   Nested timeouts (20, 100): 3/30 failure rate.  (Note: ideally we want at least 10 failures before we can semi-accurately estimate the probability)
        //   Parallel timeouts (20, 100, 500): 0/30 failure rate.  Sometimes (probably 30%) single on-off-on flash of the highlight.
        //   Parallel timeouts (20, exponential back-offs starting from 100): 0/30 failure rate. Flash still problematic.

        // We don't want this stuff to run in unit tests, because it adds async behavior onto this function
        // and messes up any asynchronous test code.
        // if (!(window as any).__karma__) {
        //     let delayInMilliseconds = 20;
        //     while (delayInMilliseconds < 1000) {
        //         // Keep setting the current highlight for an additional roughly 1 second
        //         setTimeout(() => {
        //             if (currentTextBox) {
        //                 this.setCurrentAudioElementBasedOnRecordingMode(
        //                     currentTextBox
        //                 );
        //             }
        //         }, delayInMilliseconds);

        //         delayInMilliseconds *= 2;
        //     }
        // }
    }

    public async setCurrentAudioElementBasedOnRecordingModeAsync(
        element: Element,
        isEarlyAbortEnabled: boolean = false,
    ): Promise<void> {
        if (isEarlyAbortEnabled && !this.isTalkingBookToolRunning) {
            // e.g., the tool was closed during the timeout interval. We must not apply any markup
            return;
        }

        if (this.recordingMode == RecordingMode.Sentence) {
            return this.setCurrentAudioElementToFirstAudioSentenceWithinElementAsync(
                element,
                isEarlyAbortEnabled,
            );
        }
        console.assert(this.recordingMode == RecordingMode.TextBox);

        if (!this.getPageDocBody()) {
            return;
        }

        if (isEarlyAbortEnabled && this.highlightedElement !== null) {
            // audioCurrent highlight is already working, so don't bother trying to fix anything up.
            // I think this probably can also help if you rapidly check and uncheck the checkbox, then click Next.
            // We wouldn't want multiple things highlighted, or end up pointing to the wrong thing, etc.
            return;
        }
        const changeTo = this.getTextBoxOfElement(element);
        if (changeTo) {
            return this.setSoundAndHighlightAsync({
                newElement: changeTo,
                // Don't automatically scroll because tool is possibly being initialized (we only want it to scroll on explicit user interaction like Next/Prev)
                shouldScrollToElement: false,
                oldElement: this.highlightedElement,
            });
        }
    }

    public async setCurrentAudioElementToFirstAudioSentenceWithinElementAsync(
        element: Element,
        isEarlyAbortEnabled: boolean = false,
    ) {
        if (isEarlyAbortEnabled && !this.isTalkingBookToolRunning) {
            // e.g., the tool was closed during the timeout interval. We must not apply any markup
            return;
        }

        if (isEarlyAbortEnabled && this.highlightedElement !== null) {
            // audioCurrent highlight is already working, so don't bother trying to fix anything up.
            // I think this probably can also help if you rapidly check and uncheck the checkbox, then click Next.
            // We wouldn't want multiple things highlighted, or end up pointing to the wrong thing, etc.
            return;
        }

        let changeTo: Element | null;
        if (element.classList.contains(kAudioSentence)) {
            // The element itself is already an audio-sentence. Easy, just use itself.
            changeTo = element;
        } else {
            const sentencesWithinCurrentElement =
                element.getElementsByClassName(kAudioSentence);
            if (sentencesWithinCurrentElement.length > 0) {
                changeTo = sentencesWithinCurrentElement.item(0);
            } else {
                // Confused, not supposed to be here, just try to set it to the first audio-sentence in any text box as a last resort
                const firstSentence = this.getPageDocBodyJQuery()
                    .find(kAudioSentenceClassSelector)
                    .first();
                if (firstSentence.length === 0) {
                    // no recordable sentence found.
                    return;
                }

                changeTo = firstSentence.get(0);
            }
        }

        if (changeTo) {
            await this.setSoundAndHighlightAsync({
                newElement: changeTo,
                // Don't automatically scroll because tool is possibly being initialized (we only want it to scroll on explicit user interaction like Next/Prev)
                shouldScrollToElement: false,
            });
        }
    }

    // This is used to prevent unterminated recursive calls to setSoundAndHighlightAsync.
    // The reproduction steps to achieve this are a bit unlikely, but it can happen in at
    // least two related ways (BL-14898).  One can be prevented by not calling this method,
    // but the other cannot be avoided so easily.
    private canvasElementBeingHighlighted: HTMLElement | undefined;

    public async setCurrentAudioElementToDefaultAsync(): Promise<HTMLElement | null> {
        // Seems very strange that we would be doing this when the talking book tool is not running.
        // Unfortunately there's a weird sequence of events that happens when we add a page that calls
        // for a particular tool (e.g., Game) and the toolbox isn't open. In the process of opening
        // the toolbox, we call newPageReady() for the (default) talking book tool. Various things
        // get initiated but not awaited. Then we finish switching to the desired tool. Eventually,
        // one of the async tasks completes and this gets called. On various paths it tries to
        // select something, but setSoundAndHighlightAsync doesn't do it because the tool isn't running.
        // Then there's a loop in changeStateAndSetExpectedAsync that keeps trying to get something
        // selected...we can get into a recursive await/call stack that freezes Bloom.
        // This is one of several places where we give up trying to select something if the tool
        // isn't running to prevent such problems.
        if (!this.doesEffectiveToolPlayAudio()) return null;
        const pageDocBody = this.getPageDocBody();
        if (!pageDocBody) {
            return null;
        }
        const activeCanvasElement =
            getCanvasElementManager()?.getActiveElement();
        // Only defer to the active canvas element if it actually belongs to the current page.
        // The CanvasElementManager is a page-frame singleton whose activeElement is not reliably
        // cleared on page navigation, so after paging it can still point at a detached element
        // from a previous page. If we honored that stale reference we would return without
        // highlighting any text and never fall through to the first-audio-sentence code below,
        // leaving the new page with no highlight at all (BL-15300: "after 2 or 3 pages, text
        // blocks are not highlighted").
        if (activeCanvasElement && pageDocBody.contains(activeCanvasElement)) {
            // Stop if this appears to be a recursive call. See BL-14898.
            if (activeCanvasElement !== this.canvasElementBeingHighlighted) {
                this.canvasElementBeingHighlighted = activeCanvasElement;
                await this.moveRecordingHighlightToElement(activeCanvasElement);
                this.canvasElementBeingHighlighted = undefined;
            }
            // That may or may not make a highlight. In either case, given that there's an active canvas element,
            //  we don't want to highlight anything else.
            return null;
        }

        // Find the relevant audioSentences (already sorted)
        const firstSentenceArray = this.getAudioElements();
        if (firstSentenceArray.length === 0) {
            // no recordable sentence found.
            return null;
        }

        const firstSentence = firstSentenceArray[0];

        // If in Hard Split mode, should actually set it to the Text Box, not the Sentence.
        let nextHighlight: Element = firstSentence;
        const textBoxOfFirst = this.getTextBoxOfElement(firstSentence);
        if (textBoxOfFirst) {
            const textBoxRecordingMode =
                this.getRecordingModeOfTextBox(textBoxOfFirst);
            if (textBoxRecordingMode === RecordingMode.TextBox) {
                nextHighlight = textBoxOfFirst;
            }
        }
        await this.setSoundAndHighlightAsync({
            newElement: nextHighlight,
            // Don't automatically scroll because tool is possibly being initialized (we only want it to scroll on explicit user interaction like Next/Prev)
            shouldScrollToElement: false,
        });

        // In Sentence/Sentence mode: OK to move.
        // Text/Sentence mode: Ok to swap.
        // In Text/Text mode: Not OK to swap because we don't support Sentence/Text mode.
        // This possibly moved the highlight to a different text box, so we need to re-compute settings.
        // if (
        //     this.recordingMode == RecordingMode.TextBox &&
        //     this.getCurrentPlaybackMode() == RecordingMode.TextBox &&
        //     AudioRecording.this.haveAudio
        // ) {
        //     this.disableRecordingModeControl();
        // } else {
        //     this.enableRecordingModeControl();
        // }

        return firstSentence;
    }

    public setLevelCanvas(canvas: HTMLCanvasElement | null) {
        this.levelCanvas = canvas;
    }

    // This gets invoked via websocket message. It draws a series of bars
    // (reminiscent of leds in a hardware level meter) within the canvas in the
    //  top right of the bubble to indicate the current peak level.
    public setStaticPeakLevel(level: string): void {
        if (!this.levelCanvas) return;
        const ctx = this.levelCanvas.getContext("2d");
        if (!ctx) return;
        const height = 15;
        const width = 80;

        ctx.clearRect(0, 0, width, height);

        // Draw the appropriate number and color of bars
        const gap = 2;
        const barWidth = 4;
        const interval = gap + barWidth;
        const bars = Math.floor(width / interval);
        const loudBars = 2;
        const quietBars = 2;
        const mediumBars = Math.max(bars - (loudBars + quietBars), 1);
        const showBars = Math.floor(bars * parseFloat(level)); // + 1;
        ctx.fillStyle = "#D2D2D2"; // should match text color or "#00FF00";
        for (let i = 0; i < showBars; i++) {
            const left = interval * i;
            if (i >= quietBars) ctx.fillStyle = "#0C8597";
            if (i >= quietBars + mediumBars) ctx.fillStyle = "#FF0000"; //red
            ctx.fillRect(left, 0, barWidth, height);
        }
    }

    // Currently only used in testing, this just calls getActionToMakeAudioSentenceElements
    // and then executes the action.
    public makeAudioSentenceElementsTest(
        rootElementList: JQuery,
        audioRecordingMode: RecordingMode,
        audioPlaybackMode: RecordingMode = this.recordingMode,
    ): void {
        const doUpdate = this.getActionToMakeAudioSentenceElements(
            rootElementList,
            audioRecordingMode,
            audioPlaybackMode,
        );
        doUpdate();
    }

    // AudioRecordingMode=Sentence: We want to make out of each sentence in root a span which has a unique ID.
    // AudioRecordingMode=TextBox: We want to turn the bloom-editable text box into the unit which will be
    // recorded. (It needs a unique ID too). No spans will be created though.
    // If the text is already so marked up, we want to keep the existing ids
    // AND the recordingID checksum attribute (if any) that indicates what
    // version of the text was last recorded.
    // makeAudioSentenceElementsLeaf does this for roots which don't have children (except a few
    // special cases); this root method scans down and does it for each such child
    // in a root (possibly the root itself, if it has no children).
    // To facilitate dynamic updates during typing, this doesn't usually change the elements itself.
    // Rather, it returns a function which makes the change. Typing drops it if another keystroke
    // came first; run late, it marks up the text as it is then.
    // A few kinds of change that don't happen during typing are made immediately.
    public getActionToMakeAudioSentenceElements(
        rootElementList: JQuery,
        audioRecordingMode: RecordingMode,
        audioPlaybackMode: RecordingMode = this.recordingMode,
    ): () => void {
        // Preconditions:
        //   bloom-editable ids are not currently used / will be robustly handled in the future / are agnostic to the specific value and format
        //   The first node(s) underneath a bloom-editable should always be <p> elements
        console.assert(
            audioPlaybackMode != RecordingMode.Unknown,
            "updateMarkupForTextBox() should not be passed mode unknown",
        );

        // Each recursive call and each call to the "leaf" function returns a function that needs to be called...
        // if all the updates are not out of date. We accumulate them here; then our final result will be
        // a function that executes all of them.
        let updateFuncs: Array<() => void> = [];
        const result = () => updateFuncs.forEach((x) => x());

        let needAnotherTry = true; // in pathological situations we need to start over. Usually only true for one iteration.
        while (needAnotherTry) {
            needAnotherTry = false;
            updateFuncs = [];

            rootElementList.each((index: number, root: Element) => {
                // These mode change operations are allowed to change the DOM, as they don't happen during typing.
                if (audioPlaybackMode == RecordingMode.Sentence) {
                    if (this.isRootRecordableDiv(root)) {
                        this.persistRecordingMode(root, audioRecordingMode);

                        // Cleanup markup from AudioRecordingMode=TextBox
                        root.classList.remove(kAudioSentence);
                    }
                } else if (audioPlaybackMode == RecordingMode.TextBox) {
                    // Note: Includes cases where you are in Soft Split mode. (You will return without running makeAudioSentenceElementsLeaf()
                    if (this.isRootRecordableDiv(root)) {
                        // Save the RECORDING (not the playback) setting  used, so we can load it properly later
                        this.persistRecordingMode(root, audioRecordingMode);

                        // Cleanup markup from AudioRecordingMode=Sentence
                        $(root)
                            .find(kAudioSentenceClassSelector)
                            .each((index, element) => {
                                if (
                                    !element.classList.contains(
                                        "bloom-editable",
                                    )
                                ) {
                                    this.deleteElementAndPushChildNodesIntoParent(
                                        element,
                                    );
                                }
                            });

                        // Add the markup for AudioRecordingMode = TextBox
                        root.classList.add(kAudioSentence);
                        if (
                            root.id == undefined ||
                            root.id == null ||
                            root.id == ""
                        ) {
                            root.id = createValidXhtmlUniqueId();
                        }

                        // All done, no need to process any of the remaining children
                        return true; //(but continue the each loop in case there are more roots)
                    } else if (
                        $(root).find(kBloomEditableTextBoxSelector).length <= 0
                    ) {
                        // Trust that it got setup correctly, which if so means there is nothing to do for any children
                        return true; // but continue the each loop
                    }
                    // Else: Need to continue recursively making our way down the tree until we find that textbox that we can see is somewhere down there
                }

                const children = $(root).children();
                let processedChild: boolean = false; // Did we find a significant child?

                for (let i = 0; i < children.length; i++) {
                    const child: HTMLElement = children[i];

                    if (
                        $(child).is(kAudioSentenceClassSelector) &&
                        $(child).find(kAudioSentenceClassSelector).length > 0
                    ) {
                        // child is spurious; an extra layer of wrapper around other audio spans.
                        // (Normally, this method is not allowed to change the DOM except in the action
                        // function it returns. However, this is fixing a pathological legacy situation.
                        // If it occurs at all, it should get fixed when the page is first loaded,
                        // and not happen during typing.)
                        // Note: we want to use contents() here rather than html(), partly because it saves
                        // the work of parsing the HTML, but also, using the old html() could preserve
                        // (pathological) nested elements with the audio-sentence class that would otherwise
                        // be removed by other iterations of this loop.
                        $(child).replaceWith($(child).contents()); // clean up.
                        needAnotherTry = true; // start the whole method over.
                        return false; // break the 'each' loop
                    }

                    // Recursively process non-leaf nodes
                    const name = child.nodeName.toLowerCase();
                    // Review: is there a better way to pick out the elements that can occur within content elements?
                    if (
                        name != "span" &&
                        name != "br" &&
                        name != "i" &&
                        name != "b" &&
                        name != "strong" && // ckeditor uses this for bold
                        name != "em" && // ckeditor italics
                        name != "u" && // ckeditor underline
                        name != "sup" && // ckeditor superscript
                        name != "a" && // Allow users to manually insert hyperlinks 4.5, and support 4.6 hyperlinks
                        !$(child).hasClass("bloom-ui") && // don't process transient UI elements (e.g. the format button)
                        // Don't process contenteditable="false" elements inside the text, such
                        // as an inline image (bloom-inlineImage). They hold no text to record,
                        // and recursing into one reaches the img element, which this code would
                        // then treat as a leaf and add audio markup to.
                        child.getAttribute("contenteditable") !== "false"
                    ) {
                        processedChild = true;
                        updateFuncs.push(
                            this.getActionToMakeAudioSentenceElements(
                                $(child),
                                audioRecordingMode,
                                audioPlaybackMode,
                            ),
                        );
                    }
                }

                if (!processedChild) {
                    // root is a leaf; process its actual content
                    updateFuncs.push(
                        this.getActionToMakeAudioSentenceElementsLeaf($(root)),
                    );
                }
                return true; // continue the 'each' loop
            });
        }
        // Review: is there a need to handle elements that contain both sentence text AND child elements with their own text?
        return result;
    }

    // Currently only used in testing.
    public makeAudioSentenceElementsLeafTest(elt: JQuery): void {
        const doUpdate = this.getActionToMakeAudioSentenceElementsLeaf(elt);
        doUpdate();
    }

    // The goal for existing markup is that if any existing audio-sentence span has an md5 that matches the content of a
    // current sentence, we want to preserve the association between that content and ID (and possibly recording).
    // Where there aren't exact matches, but there are existing audio-sentence spans, we keep the ids as far as possible,
    // just using the original order, since it is possible we have a match and only spelling or punctuation changed.
    // We also attempt to use any sentence IDs specified by this.sentenceToIdListMap.
    // N.B. If Bloom comes in here with spans that have no audio-sentence class, we may end up wrapping spans in spans.
    // public to allow unit testing.
    // Returns an action to actually make the change. If elt's content has changed by the time the
    // action runs, the action works the markup out again from the content as it is then.
    public getActionToMakeAudioSentenceElementsLeaf(elt: JQuery): () => void {
        // Another pass (typing, say) may mark elt up before the action runs, and its ids may
        // already name recordings; markup worked out from older content would replace them.
        const htmlWhenCopied = elt.html();
        const copy = elt.clone(); // don't modify elt except in the function we return
        // When all text is deleted, we get in a temporary state with no paragraph elements, so the root editable div
        // may be processed...and if this happens during editing, transient UI elements (marked with the bloom-ui
        // class, such as the format button or the current-audio marker) may be present. The body of this function
        // will do weird things with them (wrap them in a sentence span, for example) so the easiest thing is to
        // remove them all at the start. The format button gets reinstated at the end; fortunately its position
        // is predictable.
        const formatButton = copy.find("#formatButton");
        copy.find(".bloom-ui").remove(); // remove transient UI elements (nothing happens if none found)

        this.cleanUpCkEditorHtml(elt.get(0), copy.get(0));

        const markedSentences = copy.find(
            `${kAudioSentenceClassSelector},.${kSegmentClass}`,
        );
        //  TODO: Shouldn't re-use audio if the text box has a different lang associated. "Jesus" pronounced differently in differently langs.
        // The existing sentences marked up for audio in the element.
        const reuse: SavedRecording[] = [];
        const root = copy.get(0);
        // If caller has manually specified a custom ID list, then let's say (for now) that we won't allow IDs to be re-used
        markedSentences.each(function (index) {
            const textBefore = root.ownerDocument.createRange();
            textBefore.setStart(root, 0);
            textBefore.setEndBefore(this);
            const start = textBefore.toString().length;
            reuse.push({
                id: $(this).attr("id"),
                md5: $(this).attr("recordingmd5"),
                start,
                end: start + (this.textContent ?? "").length,
            });
            $(this).replaceWith($(this).contents()); // strip out the audio-sentence wrapper so we can re-partition.
        });
        const rootTextLength = (root.textContent ?? "").length;

        const htmlFragments =
            AudioRecording.elementToSentencesWithCleanup(copy);
        let textFragments: TextFragment[] | null = this.stringToSentences(
            elt.text(),
        );

        // Try to use textFragments for hopefully more reliable comparison purposes compared to htmlFragments. See if we can easily align the two.
        if (htmlFragments.length != textFragments.length) {
            // Hmm, doesn't align perfectly :(

            if (
                htmlFragments.length == textFragments.length + 1 &&
                htmlFragments[htmlFragments.length - 1].text.indexOf("<br") >= 0
            ) {
                // Well, it's only off by a newline at the end. It's probably fine.
            } else {
                // The two can't be easily aligned, so mark textFragments as invalid.
                textFragments = null;
            }
        }

        this.attachSavedRecordings(htmlFragments, reuse, rootTextLength);

        // Assemble the new HTML, reusing old IDs where possible and generating new ones where needed.
        let newHtml = "";
        for (let i = 0; i < htmlFragments.length; i++) {
            const htmlFragment = htmlFragments[i];

            if (!this.isRecordable(htmlFragment)) {
                // this is inter-sentence space (or white space before first sentence).
                newHtml += htmlFragment.text;
            } else {
                let newId: string | null = null;
                let newMd5: string = "";
                let reuseThis = (<any>htmlFragment).matchingAudioSpan;
                if (!reuseThis && reuse.length > 0) {
                    reuseThis = reuse[0]; // use first if none matches (preserves order at least)
                    reuse.splice(0, 1);
                }
                if (reuseThis) {
                    // SOMETHING remains we can reuse. It's md5 does not match any current sentence,
                    // but it DOES match the ID we are reusing, which means it matches the text that
                    // was last recorded with that ID, so it's valid (if we ever care) to tells us
                    // that the recording does not match the current text. (But don't clutter things
                    // by converting a missing recordingmd5 to an explicit "undefined".)
                    newId = reuseThis.id;
                    if (reuseThis.md5 && reuseThis.md5 !== "undefined") {
                        newMd5 = ' recordingmd5="' + reuseThis.md5 + '"';
                    }
                }
                if (!newId) {
                    let text: string;
                    if (textFragments && i < textFragments.length) {
                        text = textFragments[i].text;
                    } else {
                        text = htmlFragments[i].text;
                    }

                    // Enhance: This ID mapping is so brittle, it really needs a more reliable mechanism than text-matching in the face of CKEditor modifications.
                    const normalizedText = AudioRecording.normalizeText(text);
                    if (normalizedText in this.sentenceToIdListMap) {
                        const idList = this.sentenceToIdListMap[normalizedText];

                        if (idList.length >= 1) {
                            newId = idList[0];

                            // We're done processing this id, so get rid of it.
                            // This allows us to use the next ID if there are multiple sentences with the same fragment text.
                            idList.shift();
                        }
                    }

                    if (!newId) {
                        newId = createValidXhtmlUniqueId();
                    }
                }

                newHtml +=
                    `<span id="${newId}" class="${kAudioSentence}" ${newMd5}>` +
                    htmlFragment.text +
                    "</span>";
            }
        }

        return () => {
            if (elt.html() !== htmlWhenCopied) {
                this.getActionToMakeAudioSentenceElementsLeaf(elt)();
                return;
            }
            // Set the html, but only if it actually differs from what is already there. newPageReady fires
            // twice for each page change (a known toolbox behavior), so this action typically
            // runs a second time with markup identical to what the first run just produced.
            // Unconditionally re-setting innerHTML re-creates the audio-sentence spans, which
            // repaints the text and detaches the audio ::highlight registered over those spans --
            // the highlight then has to be re-registered, producing a visible "renders twice,
            // once without the highlight and then with it" flicker (BL-15300). Comparing against
            // the current content (minus transient bloom-ui elements such as the format button
            // and current-audio marker, which are not part of newHtml) lets the redundant pass
            // leave the DOM -- and the highlight -- untouched. When the markup genuinely changed
            // (typing, first setup, mode switch) the strings differ and we rewrite exactly as before.
            const contentWithoutTransientChildren = elt.clone();
            contentWithoutTransientChildren.find(".bloom-ui").remove();
            // Normalize newHtml through the browser's serializer so the comparison isn't defeated
            // by trivial differences (attribute spacing/order) between our hand-built string and
            // what the DOM produces.
            const normalizer = elt[0].ownerDocument.createElement("div");
            normalizer.innerHTML = newHtml;
            if (
                contentWithoutTransientChildren.html() === normalizer.innerHTML
            ) {
                return;
            }
            elt.html(newHtml);
            elt.append(formatButton);
        };
    }

    // When we switched to webview2, we started getting errant zero-width spaces in the text from ckeditor.
    // The "right" way to get text from ckeditor boxes is to call getData(). So that's what we're doing here.
    // It does clean up at least most of the zero-width spaces.
    // See BL-12391.
    // Note, there is similar logic in EditableDivUtils.doCkEditorCleanup().
    // But, unfortunately, the complication here of element vs copy means we can't easily share the code.
    private cleanUpCkEditorHtml(element: HTMLElement, copy: HTMLElement) {
        const editableDiv = element.closest(".bloom-editable") as HTMLElement;
        if (!editableDiv) return;

        const ckeditorOfThisBox = (<any>editableDiv).bloomCkEditor;
        if (!ckeditorOfThisBox) return;

        if (editableDiv.innerHTML !== ckeditorOfThisBox.getData()) {
            // Flag the element we are processing so we can find it in the version we make from ckeditor's getData().
            element.setAttribute("data-element-we-are-processing", "this-one");

            // Create a dummy element just so we can stash the result of getData() and then find our element in it.
            // getData() is for the whole text box, but we are processing one of the child elements.
            const newElement = document.createElement("div");
            // have to call getData() again so it contains data-element-we-are-processing
            EditableDivUtils.safelyReplaceContentWithCkEditorData(
                newElement,
                ckeditorOfThisBox.getData(),
            );
            const newChild = newElement.querySelector(
                "[data-element-we-are-processing]",
            );
            copy.innerHTML = newChild!.innerHTML;

            // Make sure we remove the flag; we don't want to modify the original element.
            element.removeAttribute("data-element-we-are-processing");
        }
    }

    // Normalization rules for text which has already been processed by CKEditor
    // Note that the text seems to have 3 variations when running AutoSegment, which may represent extraneous whitespace differently:
    // 1) Raw Form - Directly after typing text, immediately upon clicking AutoSegment, before anything is modified
    // 2) Processing Form - After clicking AutoSegment and the response is being proc, during MakeAudioSentenceElementsLeaf
    // 3) Saved Form - After saving the page.
    // We want all 3 forms to be able to map to the same string after normalizing.
    public static normalizeText(text: string): string {
        if (!text) {
            return text;
        }

        text = text.replace(/\r/g, "").replace(/\n/g, ""); // Raw form may inject extraneous newlines upon inserting punctuation like '('
        text = text.replace(/<br \/>/g, ""); // Processing form will contain <br />.
        text = text.replace(/&nbsp;/g, String.fromCharCode(160)); // Saved form will store multiple spaces as Unicode decimal 160 = non-breaking space
        text = text.replace(/ {2}/g, " "); // Handle consecutive spaces

        return text;
    }

    private deleteElementAndPushChildNodesIntoParent(element) {
        if (element == null) {
            return;
        }

        const parent = element.parentElement;

        const childNodesCopy = Array.from(element.childNodes); // Create a copy because e.childNodes is getting modified as we go
        for (let i = 0; i < childNodesCopy.length; ++i) {
            parent.insertBefore(childNodesCopy[i], element);
        }
        element.remove();
    }

    private isRootRecordableDiv(element: Element): boolean {
        if (element == null) {
            return false;
        }

        return $(element).is(kBloomEditableTextBoxSelector);
    }

    private isRecordable(fragment: TextFragment): boolean {
        if (fragment.isSpace) return false; // this seems to be reliable
        // initial white-space fragments may currently be marked sentence
        let test = fragment.text.replace(/<br *[^>]*\/?>/g, " ");
        // and some may contain only nbsp
        test = test.replace("&nbsp;", " ");
        if (this.isWhiteSpace(test)) return false;
        return this.isTextOrHtmlWithText(test);
    }

    private isTextOrHtmlWithText(textOrHtml: string): boolean {
        const parser = new DOMParser();
        const doc = parser.parseFromString(textOrHtml, "text/html");
        if (doc && doc.documentElement) {
            //paranoia
            // on error, parseFromString returns a document with a parseerror element
            // rather than throwing an exception, so check for that
            if (doc.getElementsByTagName("parsererror").length > 0) {
                return false;
            }
            // textContent is the aggregation of the text nodes of all children
            const content = doc.documentElement.textContent;
            return !this.isWhiteSpace(content ? content : "");
        }
        return false;
    }

    private isWhiteSpace(test: string): boolean {
        if (test.match(/^\s*$/)) return true;
        return false;
    }

    // ------------ State Machine ----------------

    // Note: button states may not change immediately. If you call it rapidly in succession with different values, you may not see valid results.
    public async changeStateAndSetExpectedAsync(
        expectedVerb: string,
        numRetriesRemaining: number = 1,
    ): Promise<void> {
        // console.log("changeState(" + expectedVerb + ")");

        // Call with "" verb if there's nothing specific to highlight, just need to check if these controls should be disabled.
        // (e.g. when we have found that the current page has no divs with recording content, and we may possible want to disable
        // the audio recording controls.)
        if (expectedVerb == "") {
            this.disableInteraction();
            return;
        }

        // Note: It's best not to modify the Enabled/Disabled state more than once if possible.
        //       It is subtle but it is possible to notice the flash of an element going from
        //       enabled -> disabled -> enabled. (And it is extremely noticeable if this function gets
        //       called several times in quick succession.)
        // Enhance: Consider whether it'd be a good idea to disable click events on these buttons,
        //       but still leave the buttons in their previous visual state.
        //       In theory, there can be a small delay between when we are supposed to change state
        //       (right now) and when we actually determine the correct state (after a callback).

        // Finding no audioCurrent is only unexpected if there are non-zero number of audio elements
        if (
            this.highlightedElement === null &&
            this.containsAnyAudioElements()
        ) {
            // We have reached an unexpected state :(
            // (It can potentially happen if changes applied to the markup get wiped out and
            // overwritten e.g. by CkEditor Onload())
            if (numRetriesRemaining > 0) {
                // It's best not to leave everything disabled.
                // The user will be kinda stuck without any navigation.
                // Attempt to set the markup to the first element
                // Practically speaking, it's most likely to get into this erroneous state when
                // loading which will be on the first element. Even if the first element is
                // "wrong"... the alternative is it points to nothing and you are stuck.
                // IMO pointing to the first element is less wrong than disabling the whole toolbox.
                await this.setCurrentAudioElementToDefaultAsync();
                return this.changeStateAndSetExpectedAsync(
                    expectedVerb,
                    numRetriesRemaining - 1,
                );
            } else {
                // We have reached an error state and attempts to self-correct it haven't
                // succeeded either. :(
                this.disableInteraction();
                return;
            }
        }

        return this.updateButtonStateAsync(expectedVerb);
    }

    private async updateButtonStateAsync(expectedVerb: string): Promise<void> {
        this.setEnabledOrExpecting("record", expectedVerb);

        await this.updateListenButtonStateAsync();

        let idsToCheck: string;
        if (this.recordingMode === RecordingMode.Sentence) {
            const currentElementIds = this.getSegmentIdsWithinCurrent();
            idsToCheck = currentElementIds.toString();
        } else {
            console.assert(this.recordingMode === RecordingMode.TextBox);

            const currentTextBox = this.getCurrentTextBox();
            if (currentTextBox) {
                idsToCheck = currentTextBox.id;
            } else {
                idsToCheck = "";
            }
        }

        const response: AxiosResponse<any> = await axios.get(
            `${kAnyRecordingApiUrl}${idsToCheck}`,
        );

        this.updateButtonStateHelper(expectedVerb, response);

        // The helper just recomputed this.haveAudio from the server, for whatever element is
        // current now. The Advanced section's Recording Mode radio buttons are driven by values
        // derived from it, so they have to be recomputed here too. Several paths that change which
        // box is current (clicking in another text box, Next/Back, typing new text) refresh the
        // buttons through here and nothing else, which left the radio buttons describing the
        // *previous* box. That is BL-16632: after recording By Whole Text Box and then clicking a
        // box with no recording, "By Sentence" stayed disabled, saying to use Clear first, even
        // though Clear itself was (correctly) disabled because that box has no audio.
        this.updateAudioStateInDisplay();
    }

    private updateButtonStateHelper(
        expectedVerb: string, // e.g. "record", "play", "check", etc.
        elementResponse: AxiosResponse<any>,
    ): void {
        // This var is true if the Currently Highlighted Element contains audio
        // (If RecordingMode=TextBox but PlaybackMode=Sentence, this means if any of the sentences of the currently highlighted element contain audio)
        const doesElementAudioExist: boolean =
            doesNarrationExist(elementResponse);

        // Clear and Play (Check) buttons
        if (doesElementAudioExist) {
            this.setStatus("clear", Status.Enabled);
            this.setEnabledOrExpecting("play", expectedVerb);
            this.haveAudio = true;
        } else {
            this.setStatus("clear", Status.Disabled);
            this.setStatus("play", Status.Disabled);
            this.haveAudio = false;
        }

        if (
            doesElementAudioExist &&
            this.recordingMode === RecordingMode.TextBox
        ) {
            this.setEnabledOrExpecting("split", expectedVerb);
        } else {
            this.setStatus("split", Status.Disabled);
        }

        // Next button
        if (this.getNextAudioElement()) {
            // Next exists. Set the Next button to at least Enabled, if not Expected.

            const shouldNextButtonOverrideSplit: boolean =
                expectedVerb === "split" &&
                this.getStatus("split") === Status.Disabled;
            if (!shouldNextButtonOverrideSplit) {
                // Normal case for Next
                this.setEnabledOrExpecting("next", expectedVerb);
            } else {
                // Alternatively, if expectedVerb was split but Split isn't enabled, then Next should become Expected in the place of Split
                this.setStatus("next", Status.Expected);
            }
        } else {
            this.setStatus("next", Status.Disabled);
        }

        // Prev (back) button
        if (this.getPreviousAudioElement()) {
            this.setStatus("prev", Status.Enabled);
        } else {
            this.setStatus("prev", Status.Disabled);
        }
    }

    // Brings Next and Back up to date with the sentences on the page, leaving every other button,
    // and a Next that is already enabled or expected, as it is.
    private updateNextAndBackButtons(): void {
        if (!this.getNextAudioElement()) {
            this.setStatus("next", Status.Disabled);
        } else if (this.getStatus("next") === Status.Disabled) {
            this.setStatus("next", Status.Enabled);
        }
        this.setStatus(
            "prev",
            this.getPreviousAudioElement() ? Status.Enabled : Status.Disabled,
        );
    }

    private async updateListenButtonStateAsync(): Promise<void> {
        // Set listen button based on whether we have an audio at all for this page

        // First collect all the ids on this page.
        const ids: any[] = [];
        this.getAudioElements().forEach((element) => {
            ids.push(element.id);
        });

        const response = await axios.get(`${kAnyRecordingApiUrl}${ids}`);
        if (response.data === true) {
            this.setStatus("listen", Status.Enabled);
        } else {
            this.setStatus("listen", Status.Disabled);
        }
    }

    // Returns the ids of each segment within current
    private getSegmentIdsWithinCurrent(): string[] {
        const currentHighlight = this.getCurrentHighlight();
        return this.getSegmentIdsWithinElement(currentHighlight);
    }

    // Returns the ids of each segment within the specified element
    private getSegmentIdsWithinElement(element: Element | null): string[] {
        const currentElementIds: string[] = [];

        if (element) {
            const segmentList = this.getAudioSegmentsWithinElement(element);
            for (let i = 0; i < segmentList.length; ++i) {
                const audioSentenceElement = segmentList[i];
                if (audioSentenceElement) {
                    const id = audioSentenceElement.getAttribute("id");
                    if (id) {
                        currentElementIds.push(id);
                    }
                }
            }
        }

        return currentElementIds;
    }

    public setEnabledOrExpecting(verb: string, expectedVerb: string) {
        if (expectedVerb === verb) this.setStatus(verb, Status.Expected);
        else this.setStatus(verb, Status.Enabled);
    }

    private isEnabledOrExpected(verb: string): boolean {
        return (
            this.uiState.buttons[verb] === Status.Enabled ||
            this.uiState.buttons[verb] === Status.Expected
        );
    }

    private getStatus(which: string): Status {
        return this.uiState.buttons[which];
    }

    private setStatus(which: string, to: Status): void {
        this.uiState.buttons[which] = to;
        if (to === Status.Active) {
            // Doesn't make sense to expect something while something else is active.
            this.removeExpectedStatusFromAll();
        }
        this.notifyStateChanged();
    }

    // Review: Where is the best place to put this function?
    public static ToCamelCaseFromPascalCase(text: string) {
        return text[0].toLowerCase() + text.slice(1);
    }

    private removeExpectedStatusFromAll(): void {
        const expectableButtonNames = ["record", "play", "split", "next"]; // only the buttons which have a possibility of being in Expected state.
        for (let i = 0; i < expectableButtonNames.length; ++i) {
            const buttonName = expectableButtonNames[i];
            if (this.getStatus(buttonName) === Status.Expected) {
                this.setStatus(buttonName, Status.Enabled);
            }
        }
    }

    // Called when the user chooses "Use Aeneas to guess timings" (with no argument) or
    // "Apply Timings file" (with the file name).
    // This will return a new set of split timings (like we store in data-audioRecordingEndTimes),
    // or just possibly undefined if there was an error (already reported).
    // The basic steps are:
    // * Split the text into fragments (sentences)
    // * Call API server to split the whole audio file into pieces, one piece per sentence.
    //   (or, if we're passed a mnualTimingsPath, just get the times extracted from that)
    // *   (Black Box internals:  by using Aeneas to find the timing of each sentence start, then FFMPEG to split)
    // The data returned is used to update the Adjust Timings dialog, and makes its way back to the
    // document from there if OK is clicked.
    private split = async (
        manualTimingsPath?: string,
    ): Promise<string | undefined> => {
        // First, check if there's even an audio recorded yet. (Not sure if we could ever get called in this
        // situation; I think the adjust timings dialog couldn't even be launched.)
        if (this.getStatus("play") === Status.Disabled) {
            this.displaySplitError();
            this.setStatus("split", Status.Disabled); // Remove active/expected highlights
            return undefined;
        }
        this.showBusy();
        this.resetAudioIfPaused();

        const currentTextBox = this.getCurrentHighlight();
        if (!currentTextBox) {
            // At this point, not going to be able to get the ID of the div so we can't figure out how to get the filename...
            // So just give up.
            this.displaySplitError();
            this.setStatus("split", Status.Enabled); // Remove active/expected highlights
            this.endBusy();
            return undefined;
        }

        const fragmentIdTuples =
            this.extractFragmentsAndSetSpanIdsForAudioSegmentation();

        if (fragmentIdTuples.length > 0) {
            const inputParameters = {
                audioFilenameBase: currentTextBox.id,
                audioTextFragments: fragmentIdTuples,
                lang: this.getAutoSegmentLanguageCode(),
                manualTimingsPath,
            };

            // this.setStatus("split", Status.Active);  // Now we decide to just keep it disabled instead.
            let result: void | AxiosResponse<any>;
            try {
                result = await postJsonAsync(
                    "audioSegmentation/getForcedAlignmentTimings", // Or can use "audioSegmentation/autoSegmentAudio" to create hard splits of the audio
                    JSON.stringify(inputParameters),
                );
            } catch (error) {
                // This always needs to happen regardless of what happens
                // Otherwise, classes like cursor-progress will not go away upon a C# exception.
                // It can even be persisted into the saved HTML file and re-loaded with the cursor-progress state still applied
                this.endBusy();
                this.updateDisplay();
                return undefined;
            }

            this.endBusy(); // This always needs to happen regardless of what path through processAutoSegmentResponse the code takes.
            if (result && result.data) {
                return this.processAutoSegmentResponse(result);
            }
        }
        return undefined;
    };

    public displaySplitError() {
        theOneLocalizationManager
            .asyncGetText(
                "EditTab.Toolbox.TalkingBookTool.SplitError",
                "Something went wrong while splitting the recording.",
                "This text appears if an error occurs while performing automatic splitting of audio (an audio file corresponding to an entire text box will be split into multiple sections, one section per sentence).",
            )
            .done((localizedMessage) => {
                toastr.error(localizedMessage);
            });
    }

    // Finds the current text box, gets its text, split into sentences, then return each sentence with a UUID.
    public extractFragmentsAndSetSpanIdsForAudioSegmentation(): AudioTextFragment[] {
        const currentText = this.getCurrentText();

        const textFragments: TextFragment[] =
            this.stringToSentences(currentText);

        // Note: We will just create all new IDs for this. Which I think is reasonable.
        // If splitting the audio file, reusing audio recorded from by-sentence mode is probably less smooth.

        const fragmentObjects: AudioTextFragment[] = [];
        for (let i = 0; i < textFragments.length; ++i) {
            const fragment = textFragments[i];
            if (this.isRecordable(fragment)) {
                const newId = createValidXhtmlUniqueId();

                // Sometimes extraneous newlines can be injected (by CKEditor?). They may get removed later (maybe after the CKEditor reloads when the text box's underlying HTML is modified???)
                // However, some processing needs the text immediately, and others are after the text is cleaned.
                // In order to reconcile the two, just normalize the text immediately.
                fragment.text = AudioRecording.normalizeText(fragment.text);

                let idList: string[] = [];
                if (fragment.text in this.sentenceToIdListMap) {
                    idList = this.sentenceToIdListMap[fragment.text];
                }
                idList.push(newId); // This is saved so MakeSentenceAudioElementsLeaf can recover it
                this.sentenceToIdListMap[fragment.text] = idList;

                // NOTE: sentenceToIdListMap above doesn't want the prettify-ing of this text.
                // It needs to match the normalizing algorithm that makeAudioSentenceElementsLeaf() uses.
                const textForAeneas = this.prepareTextForAeneas(fragment.text);

                fragmentObjects.push(
                    new AudioTextFragment(textForAeneas, newId),
                );
            }
        }

        return fragmentObjects;
    }

    // Beautify the fragments sent to Aeneas.
    // It was observed that punctuation can sometimes make a difference in the timing splits
    // Note: SOMETIMES, not always.
    // So, we remove the "|" delimiters (phrase delimiters)
    private prepareTextForAeneas(text: string): string {
        let textForAeneas = text;
        textForAeneas = textForAeneas.replace(/\|+$/, ""); // Delete trailing pipes (phrase delimiters)
        textForAeneas = textForAeneas.replace(/\s+$/, ""); // Delete trailing whitespace
        textForAeneas = textForAeneas.replace(/^\s+/, ""); // Delete leading whitespace

        return textForAeneas;
    }

    public stringToSentences(text: string): TextFragment[] {
        // Used to have a caching layer. Now we just always call it directly.
        // The cache was added to ensure that the same input returns the same ouput (at least for the same run),
        // but the underlying library has been pretty deterministic, so no real concern about different results there.
        //
        // The caching feature, if returned, should ideally only be live when you are running AutoSegment.
        return theOneLibSynphony.stringToSentences(text);
    }

    // Sets matchingAudioSpan on each recordable fragment that gets one of the saved recordings in reuse
    // (removing it from reuse). rootTextLength is the length of the text the fragments were split from,
    // in which each saved recording's start and end were measured.
    private attachSavedRecordings(
        htmlFragments: TextFragment[],
        reuse: SavedRecording[],
        rootTextLength: number,
    ): void {
        htmlFragments.forEach((fragment) => {
            (<any>fragment).matchingAudioSpan = null; // remove obsolete audio info from possibly cached value (BL-9221)
        });
        if (reuse.length === 0) {
            return;
        }
        // A recording's checksum is made from the sentence's plain text (see Recordable.setChecksum),
        // but fragment.text is HTML, so inline markup such as <strong> must be stripped before comparing.
        let fragmentStart = 0;
        const sentences: SentenceToMatch[] = htmlFragments.map((fragment) => {
            const { text, textWithoutBreaks } = AudioRecording.fragmentText(
                fragment.text,
            );
            const start = fragmentStart;
            fragmentStart += textWithoutBreaks.length;
            return {
                fragment,
                md5: getChecksum(text),
                md5WithoutBreaks: getChecksum(textWithoutBreaks),
                start,
                end: fragmentStart,
            };
        });
        const recordableSentences = sentences.filter((sentence) =>
            this.isRecordable(sentence.fragment),
        );
        // If any new sentence has an md5 that matches a saved one, attach that id/md5 pair to that fragment.
        // When several sentences have the same words, the recording goes first to the one that lies inside
        // the span it was recorded in, so that a sentence edited to read like another recorded one does not
        // take its recording. That needs the sentences to hold exactly the element's text, which they should.
        // Inside its span, a sentence also matches without its line breaks, since a <br> added after a
        // sentence with no final punctuation joins that sentence without changing its words. Exact matches
        // inside a span are claimed first, so that a pasted copy that differs only by a line break does not
        // take the recording from the sentence that was recorded.
        const rangesAreReliable = fragmentStart === rootTextLength;
        const claimMatches = (
            matches: (
                sentence: SentenceToMatch,
                saved: SavedRecording,
            ) => boolean,
        ) => {
            recordableSentences.forEach((sentence) => {
                if ((<any>sentence.fragment).matchingAudioSpan) {
                    return;
                }
                const j = reuse.findIndex((saved) => matches(sentence, saved));
                if (j >= 0) {
                    // It's convenient here (very locally) to add a field to fragment which is not part
                    // of its spec in theOneLibSynphony.
                    (<any>sentence.fragment).matchingAudioSpan = reuse[j];
                    reuse.splice(j, 1); // don't reuse again
                }
            });
        };
        if (rangesAreReliable) {
            const isInsideSpan = (
                sentence: SentenceToMatch,
                saved: SavedRecording,
            ) => sentence.start >= saved.start && sentence.end <= saved.end;
            claimMatches(
                (sentence, saved) =>
                    sentence.md5 === saved.md5 && isInsideSpan(sentence, saved),
            );
            claimMatches(
                (sentence, saved) =>
                    sentence.md5WithoutBreaks === saved.md5 &&
                    isInsideSpan(sentence, saved),
            );
        }
        claimMatches((sentence, saved) => sentence.md5 === saved.md5);
    }

    // Returns the text that an HTML fragment shows, without its markup and with its entities decoded,
    // as innerText gives it for a recorded sentence: "The <strong>dog</strong> &amp; cat<br>" gives
    // "The dog & cat\n". Also returns its textContent, in which a <br> is empty: "The dog & cat".
    // The fragment is parsed into a template's content, which is inert, so that an inline image in it
    // is not fetched. (visibleTextOfHtmlString and mapVisibleText add newlines at block edges and merge
    // line breaks, so their text would not match a recording's checksum.)
    private static fragmentText(html: string): {
        text: string;
        textWithoutBreaks: string;
    } {
        const template = document.createElement("template");
        template.innerHTML = html;
        const holder = template.content;
        const textWithoutBreaks = holder.textContent ?? "";
        // innerText, which recorded checksums are made from, gives a newline for each <br>.
        holder.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
        return { text: holder.textContent ?? "", textWithoutBreaks };
    }

    // Return the html of the element broken up into sentences. Each sentence is a complete
    // HTML unit; markup which extends across sentence boundaries in the original is
    // ended at the end of one sentence and restarted at the start of the next.
    // The element being split undergoes some cleanup: various empty elements are removed,
    // and any span elements that have no attributes are unwrapped.
    // Review: possibly we should do this in more places where we pass element.html() to stringToSentences
    // if we really care about the result being valid HTML fragments. I think all the callers of
    // stringToSentences (above) are OK, but there are a few places where we call theOneLibSynphony.stringToSentences
    // connected with the leveled reader tool.
    public static elementToSentencesWithCleanup(
        element: JQuery,
    ): TextFragment[] {
        const copyElt = element.get(0);
        // We should never keep text inside bloom-linebreak spans. If present, move it out so
        // sentence splitting doesn't propagate bloom-linebreak markup onto sentence spans.
        EditableDivUtils.normalizeBloomLineBreakSpansInElement(copyElt);

        // review: possibly this cleanup should be part of stringToSentences(),
        // remove any em, strong, b, i, u, sup elements that are empty.
        // Don't remove spans here, some of them (with attributes) are important even if empty
        // (for example, soft returns are represented as <span class="bloom-linebreak"></span>),
        // and if there are no attributes, they will get removed below.
        // stringToSentences doesn't handle empty elements reliably, and they just add clutter
        element
            .find(
                "em:empty, strong:empty, b:empty, i:empty, u:empty, sup:empty",
            )
            .remove();
        // unwrap any span elements that have no attributes and so change nothing
        // This will get rid of at least some empty spans, and it reduces clutter
        for (const span of Array.from(copyElt.getElementsByTagName("span"))) {
            if (span.attributes.length === 0) {
                // This span has no attributes, so it doesn't change anything.
                // We can just unwrap it.
                const parent = span.parentNode;
                if (parent) {
                    while (span.firstChild) {
                        parent.insertBefore(span.firstChild, span);
                    }
                    parent.removeChild(span);
                }
            }
        }
        return theOneLibSynphony.stringToSentences(element.html());
    }

    public getAutoSegmentLanguageCode(): string {
        const langCodeFromAutoSegmentSettings = ""; // TODO: IMPLEMENT ME after we convert to having the recording mode setting only apply to the current text box. It'll make this set of settings easier to figure out.
        let langCode = langCodeFromAutoSegmentSettings;
        if (!langCode) {
            const currentTextBox = this.getCurrentHighlight();
            if (currentTextBox) {
                const langAttributeValue = currentTextBox.getAttribute("lang");
                if (langAttributeValue) {
                    langCode = langAttributeValue;
                }
            }
        }

        // Remove the suffix for strings like "es-BRAI"  (Spanish - Brazil) or "zh-CN"
        // (This language code will be passed into eSpeak eventually, so it should be ones that eSpeak can work with)
        const countryCodeSeparatorIndex = langCode.indexOf("-");
        if (countryCodeSeparatorIndex >= 0) {
            langCode = langCode.substr(0, countryCodeSeparatorIndex);
        }

        return langCode;
    }

    private disableInteraction(): void {
        // We call this method in three cases (so far):
        // 1- When calling changeStateAndSetExpected() with expectedVerb = ""
        // 2- While doing auto segmenting
        // 3- An unrecoverable error has occurred
        // Every path that gets here has nothing recordable selected: the page has no editable
        // text, the click landed on something that can't be recorded, or we could not work out
        // what is current. So the current selection has no audio, by definition. Saying so keeps
        // the Advanced section honest -- otherwise it goes on reporting the audio of the box we
        // were on before, which is the BL-16632 mismatch ("By Sentence" disabled telling you to
        // press Clear, while Clear is disabled because there is nothing to clear).
        this.haveAudio = false;
        this.setStatus("record", Status.Disabled);
        this.setStatus("play", Status.Disabled);
        this.setStatus("split", Status.Disabled);
        this.setStatus("next", Status.Disabled);
        this.setStatus("prev", Status.Disabled);
        this.setStatus("clear", Status.Disabled);
        this.setStatus("listen", Status.Disabled);

        // The Advanced section's controls (the Recording Mode radio buttons, Insert Segment
        // Marker) are driven by derived values that have to be refreshed here too. Otherwise
        // deleting all the text on a page disables every button but leaves those controls enabled,
        // still describing the text that used to be there (BL-16632).
        this.updateAudioStateInDisplay();
    }

    private showBusy(): void {
        const elementsToUpdate = this.getElementsToUpdateForCursor();

        for (let i = 0; i < elementsToUpdate.length; ++i) {
            const element = elementsToUpdate[i];
            if (element) {
                element.classList.add("cursor-progress");
            }
        }
        // One context where we want to show busy is the AdjustTimings dialog.
        // It's a dialog, so it's not in the normal flow of the page. Moreover, to give
        // it the greatest possible width, it's not even in this iframe. It doesn't even
        // have the stylesheet that knows what to do with .cursor-progress.
        // So I'm doing the same thing a different way. Maybe we should forget about
        // using CSS and modify them all directly like this?
        const rootDialogContainer = window.top?.document.getElementsByClassName(
            "MuiDialog-container",
        )[0] as HTMLElement;
        if (rootDialogContainer) {
            rootDialogContainer.style.cursor = "progress";
        }
    }

    private endBusy(): void {
        const elementsToUpdate = this.getElementsToUpdateForCursor();

        for (let i = 0; i < elementsToUpdate.length; ++i) {
            const element = elementsToUpdate[i];
            if (element) {
                element.classList.remove("cursor-progress");
            }
        }
        const rootDialogContainer = window.top?.document.getElementsByClassName(
            "MuiDialog-container",
        )[0] as HTMLElement;
        if (rootDialogContainer) {
            rootDialogContainer.style.cursor = "";
        }
    }

    // Break up the current text box into sentences marked with kSegmentClass.
    // This is the markup used when  recording in text box mode, but a recording has been
    // split somehow. However, we don't add the markup that causes it to be displayed
    // that way, because we don't yet have confirmed splits. Instead, we return a list
    // of proposed end times (which AdjustTimingsControl typically refines)
    public autoSegmentBasedOnTextLength(): number[] {
        const currentTextBox = this.getCurrentTextBox();
        if (!currentTextBox) return [];
        const segments =
            this.extractFragmentsAndSetSpanIdsForAudioSegmentation();
        // Generate crude estimate of audio lengths based on text lengths and total time,
        // which should be known if we have an audio recording to adjust at all.
        const durationText = currentTextBox.getAttribute("data-duration");
        const duration = durationText ? parseFloat(durationText) : 0;
        if (!duration) {
            // should never happen
            return [];
        }
        let textLength = 0;
        for (const segment of segments) {
            // ??1 here and below prevents any segment being completely empty.
            // (Though, I don't think extractFragmentsAndSetSpanIdsForAudioSegmentation
            // should actually make empty segments...belt and braces here.)
            textLength += segment.fragmentText?.length ?? 1;
        }
        const endTimes: number[] = [];
        let start = 0;
        for (const segment of segments) {
            const fragmentLength = segment.fragmentText?.length ?? 1;
            const end = start + (duration * fragmentLength) / textLength;
            endTimes.push(end);
            start = end;
        }

        // Don't do this until the user confirms the splits.
        // currentTextBox.setAttribute(
        //     kEndTimeAttributeName,
        //     endTimes.map(x => x.toString()).join(" ")
        // );

        // Temporarily switch to sentence, to get sentence elements created, using IDs generated
        // in extractFragmentsAndSetSpanIdsForAudioSegmentation
        this.updateMarkupForTextBox(
            currentTextBox,
            this.recordingMode,
            RecordingMode.Sentence,
        );
        // And now back to text box mode, but we'll keep the sentences as auto-segmented fragments
        this.updatePlaybackModeToTextBox();
        // don't do this so it doesn't yet LOOK split.
        //this.markAudioSplit();
        return endTimes;
    }

    // If the result is success, we return the allEndTimesString, a list of end times,
    // such as we store in data-audioRecordingEndTimes
    public processAutoSegmentResponse(
        result: AxiosResponse<any>,
    ): string | undefined {
        const isSuccess = result && result.data;

        if (isSuccess) {
            const autoSegmentResponse = result.data;
            return autoSegmentResponse.allEndTimesString;
        } else {
            this.changeStateAndSetExpectedAsync("record");

            // If there is a more detailed error from C#, it should be reported via ErrorReport.ReportNonFatal[...]

            this.displaySplitError();
            return undefined;
        }
    }

    private updatePlaybackModeToTextBox() {
        const currentTextBox = this.getCurrentTextBox();
        if (currentTextBox) {
            const audioSentencesInCurrentBox =
                currentTextBox.getElementsByClassName(kAudioSentence);
            // Careful! The HTMLCollection can be dynamically modified as you iterate it (and remove classes from it).
            let collectionIndex = 0;
            while (audioSentencesInCurrentBox.length > 0) {
                const audioSentenceElement =
                    audioSentencesInCurrentBox.item(collectionIndex);
                if (audioSentenceElement) {
                    audioSentenceElement.classList.remove(kAudioSentence);
                    audioSentenceElement.classList.add(kSegmentClass);
                } else {
                    ++collectionIndex;
                }
            }

            currentTextBox.classList.add(kAudioSentence);
            this.setCurrentAudioId(currentTextBox.id);
        }
    }

    public markAudioSplit() {
        const currentTextBox = this.getCurrentTextBox();
        if (currentTextBox) {
            currentTextBox.classList.add("bloom-postAudioSplit");
            this.refreshAudioTextHighlights(currentTextBox);
        }
    }

    private clearAudioSplit() {
        const currentTextBox = this.getCurrentTextBox();
        if (currentTextBox) {
            this.removeAudioSplitMarkup(currentTextBox);
        }

        this.audioHighlightManager.clearSplitHighlights(
            currentTextBox ?? undefined,
        );
    }

    private removeAudioSplitMarkup(textBox: HTMLElement) {
        textBox.classList.remove("bloom-postAudioSplit");
        textBox.removeAttribute(kEndTimeAttributeName);
    }

    private getElementsToUpdateForCursor(): (Element | null)[] {
        const elementsToUpdate: (Element | null)[] = [];
        elementsToUpdate.push(document.querySelector(".toolboxRoot"));

        const pageBody = this.getPageDocBody();
        if (pageBody) {
            elementsToUpdate.push(pageBody);
            const editables = pageBody.getElementsByClassName("bloom-editable");
            for (let i = 0; i < editables.length; ++i) {
                elementsToUpdate.push(editables[i]);
            }
        }

        return elementsToUpdate;
    }

    public playESpeakPreview(): void {
        const current = this.getCurrentHighlight();
        if (current) {
            const textToSpeak = current.innerText;

            const inputParameters = {
                text: textToSpeak,
                lang: this.getAutoSegmentLanguageCode(),
            };

            postJson(
                "audioSegmentation/eSpeakPreview",
                JSON.stringify(inputParameters),
                (result) => {
                    if (result && result.data && result.data.filePath) {
                        const convertedText: string = result.data.text;
                        const languageUsed: string = result.data.lang;
                        const fileUsed: string = result.data.filePath;

                        if (convertedText) {
                            theOneLocalizationManager
                                .asyncGetText(
                                    "EditTab.Toolbox.TalkingBookTool.ESpeakPreview.ResultOfOrthographyConversion",
                                    "Result of orthography conversion:",
                                    "After this text, the program will display the text of the current text box after being converted into the script of another language using the settings in the conversion file.",
                                )
                                .done((localizedMessage1) => {
                                    theOneLocalizationManager
                                        .asyncGetText(
                                            "EditTab.Toolbox.TalkingBookTool.ESpeakPreview.LanguageUsed",
                                            "eSpeak language:",
                                            "After this text, the program will display the language code of the language settings that eSpeak used. eSpeak is a piece of software that this program uses to do text-to-speech (have the computer read text out loud).",
                                        )
                                        .done((localizedMessage2) => {
                                            theOneLocalizationManager
                                                .asyncGetText(
                                                    "EditTab.Toolbox.TalkingBookTool.ESpeakPreview.ConversionFileUsed",
                                                    "Conversion file used:",
                                                    "After this text, the program will display the path to the conversion file (the location of the file on this computer). The conversion file specifies a mapping which is used to convert the script for one language into the script for another.",
                                                )
                                                .done((localizedMessage3) => {
                                                    toastr.info(
                                                        `${localizedMessage1} \"${convertedText}\"<br /><br />` +
                                                            `${localizedMessage2} ${languageUsed}<br /><br />` +
                                                            `${localizedMessage3} ${fileUsed}`,
                                                    );
                                                });
                                        });
                                });
                        }
                    }
                },
            );
        }
    }

    public async setRecordingMode(recordingMode: RecordingMode): Promise<void> {
        await this.setRecordingModeAsync(recordingMode);
        this.updateDisplay();
    }

    public insertSegmentMarker(): void {
        const selection = getPageIFrame().contentWindow!.getSelection();
        const range = selection!.getRangeAt(0);
        const marker = document.createTextNode("|");
        range.insertNode(marker);
    }

    public async setShowPlaybackOrder(isOn: boolean): Promise<void> {
        await this.setShowPlaybackOrderMode(isOn);
    }

    // Recompute just the parts of the display that depend on the current audio state: whether the
    // current selection has a recording, whether that recording is a whole-text-box one, and
    // whether the page has anything recordable. This is what the button-state refresh invalidates
    // when it recomputes this.haveAudio, so that refresh calls this rather than the whole of
    // updateDisplay (BL-16632). Deliberately narrow in two ways:
    //  - It does not publish the *mode* fields (recordingMode, inShowPlaybackOrderMode,
    //    showingImageDescriptions). Those belong to the code that changes those modes, and
    //    republishing them from a button refresh fights it -- e.g. it would undo the uiState reset
    //    removePlaybackOrderUi deliberately makes on page change while leaving its own field set.
    //  - It never *changes* anything, so it can't disturb a caller further up the stack: no
    //    highlight is chosen (which would recurse back here via getCurrentTextBox), and
    //    this.recordingMode is left alone -- updateDisplay's subscription downgrade could
    //    otherwise switch the mode out from under button statuses just computed for the old one.
    private updateAudioStateInDisplay(): void {
        const hasRecordableDivs =
            this.getRecordableDivs(true, false).length > 0;
        const currentPlaybackMode = this.getCurrentPlaybackMode(false);
        this.uiState.haveACurrentTextboxModeRecording =
            this.haveAudio && currentPlaybackMode === RecordingMode.TextBox;
        this.uiState.hasAudio = this.haveAudio;
        this.uiState.hasRecordableDivs = hasRecordableDivs;
        this.notifyStateChanged();
    }

    private updateDisplay(maySetHighlight = true): void {
        const hasRecordableDivs =
            this.getRecordableDivs(true, false).length > 0;
        const currentTextBox = this.getCurrentTextBox(maySetHighlight);
        const currentPlaybackMode = currentTextBox
            ? this.getPlaybackMode(currentTextBox)
            : RecordingMode.Sentence;
        // The Advanced section's controls act on the box that has the cursor, so they are
        // enabled only while there is a current box, which always has something to record.
        // Clicking in an empty box leaves no current box, however much text other boxes have.
        const cursorIsInRecordableBox = !!currentTextBox;
        const haveACurrentTextboxModeRecording =
            this.haveAudio && currentPlaybackMode === RecordingMode.TextBox;
        // Only what we show. this.recordingMode must go on matching the current text box, because
        // this can run before we know whether the box has audio, and clearing a whole-text-box
        // recording later depends on it.
        let recordingModeToShow = this.recordingMode;
        if (
            this.isWholeTextBoxRecordingDisabled() &&
            this.recordingMode === RecordingMode.TextBox &&
            (!haveACurrentTextboxModeRecording || !hasRecordableDivs)
        ) {
            // If the feature is disabled, we can't record in TextBox mode, but can still play back.
            // If we don't have any audio, we should show Sentence mode.
            recordingModeToShow = RecordingMode.Sentence;
        }

        // update uiState and rerender the React talking book tool controls
        this.uiState.haveACurrentTextboxModeRecording =
            haveACurrentTextboxModeRecording;
        this.uiState.cursorIsInRecordableBox = cursorIsInRecordableBox;
        this.uiState.inShowPlaybackOrderMode = this.inShowPlaybackOrderMode;
        this.uiState.showingImageDescriptions = this.showingImageDescriptions;
        this.uiState.recordingMode = recordingModeToShow;
        this.notifyStateChanged();
    }

    private applyTimingsFileAsync = async (
        timingsFilePath?: string,
    ): Promise<string | undefined> => {
        const realTimingsFile = timingsFilePath;
        const result = await postJson("fileIO/chooseFile", {
            title: "Choose Timing File",
            fileTypes: [
                {
                    name: "Tab-separated Timing File",
                    extensions: ["txt", "tsv"],
                },
            ],
            defaultPath: realTimingsFile,
        });
        if (!result || !result.data) {
            return;
        }

        return await this.split(result.data);
    };

    private confirmReplaceProps: IConfirmDialogProps = {
        title: "Replace with new audio?",
        titleL10nKey:
            "EditTab.Toolbox.TalkingBookTool.ImportRecording.ConfirmReplace",
        message:
            "If you import this recording, it will replace all the audio for this text box.",
        messageL10nKey:
            "EditTab.Toolbox.TalkingBookTool.ImportRecording.ConfirmReplaceMessage",
        confirmButtonLabel: "Replace",
        confirmButtonLabelL10nKey: "Common.Replace",
        onDialogClose: (dialogResult) => {
            if (dialogResult === DialogResult.Confirm) {
                this.importRecordingAsync();
            }
        },
    };

    // Whether to ask before importing is decided by asking the server about the element that the
    // import will write to, not from the Play button's status: that status is updated only once
    // the server answers for the element just selected, so for a moment after the user moves to
    // another text box it still describes the box they left.
    public async handleImportRecordingClick(): Promise<void> {
        if (await this.doesImportTargetHaveRecordingAsync()) {
            getWorkspaceBundleExports().showConfirmDialog(
                this.confirmReplaceProps,
            );
        } else {
            this.importRecordingAsync();
        }
    }

    // Whether the element that importRecordingAsync will name its file after already has a
    // recording. This does not use audioExistsForIdsAsync, which answers false when the request
    // fails: here that would replace a recording without asking, so a failed request rejects
    // and the import does not start.
    // The page stays live while the server answers, so the user may move to another text box in
    // the meantime; the answer counts only if the import would still write to the element it was
    // asked about, and otherwise the server is asked about the new one.
    private async doesImportTargetHaveRecordingAsync(): Promise<boolean> {
        for (;;) {
            await this.ensureHighlightIsOnTheCurrentPageAsync();
            const targetId = this.getCurrentAudioSentence()?.id;
            if (!targetId) return false;
            const response = await axios.get(
                `${kAnyRecordingApiUrl}${targetId}`,
            );
            if (this.getCurrentAudioSentence()?.id === targetId)
                return doesNarrationExist(response);
        }
    }

    public async importRecordingAsync(): Promise<void> {
        const result = await postJson("fileIO/chooseFile", {
            title: "Choose Audio File",
            fileTypes: [{ name: "MP3 File", extensions: ["mp3"] }],
        });
        if (!result) {
            return;
        }

        const importPath: string = result.data;
        if (!importPath) return;

        // Everything from here changes the page across several server round trips: the owning
        // element gets its id, and finishNewRecordingOrImportAsync rewrites the markup once the
        // copy lands. Hold page saving off until that is finished, or a save can serialize the
        // page before the id is written, and the mp3 then lives under an id the saved book does
        // not contain. The wait starts only here, after the chooser has returned, so browsing for
        // a file does not hold up a save.
        //
        // This narrows the window rather than closing it: requestPageContent abandons any delay
        // after kMaxWaitTimeMs (4s) and captures the page anyway, so an import slower than that --
        // a large mp3 on a slow disk -- can still be caught half-done. That cap belongs to the
        // delay mechanism and is shared by everything that uses it, so it cannot be raised for
        // this path alone.
        await wrapWithRequestPageContentDelay(async () => {
            // The file we are about to write is named after the current selection, so make sure
            // that selection is really on the page being shown before we use it. The recording
            // path does the equivalent in startRecordCurrentAsync.
            await this.ensureHighlightIsOnTheCurrentPageAsync();

            const resultAudioDir = await postJson(
                "fileIO/getSpecialLocation",
                "CurrentBookAudioDirectory",
            );

            if (!resultAudioDir) {
                return;
            }

            // If we ever import audio file types other than .mp3, we will need to update
            // BookCompressor.AudioFileExtensions.
            const targetPath =
                resultAudioDir.data + "/" + this.getCurrentAudioId() + ".mp3";
            await postData(
                "fileIO/copyFile",
                {
                    from: encodeURIComponent(importPath),
                    to: encodeURIComponent(targetPath),
                },
                this.finishNewRecordingOrImportAsync.bind(this),
            );
        }, kImportRecordingDelayId);
    }
}

export class AudioTextFragment {
    public fragmentText: string;
    public id: string;

    public constructor(fragmentText: string, id: string) {
        this.fragmentText = fragmentText;
        this.id = id;
    }
}

// Generally, use getAudioRecorder() instead to make sure you get the one in the right iframe
export let theOneAudioRecorder: AudioRecording;

export function getOrCreateAudioRecorder(): AudioRecording {
    if (!theOneAudioRecorder) {
        theOneAudioRecorder = new AudioRecording();
    }

    return theOneAudioRecorder;
}

// Used by talkingBook when initially showing the tool.
export async function initializeTalkingBookToolAsync(): Promise<void> {
    const audioRecorder = getOrCreateAudioRecorder();
    await audioRecorder.initializeTalkingBookToolAsync();
}

export function bumpUp(whichPositionToBump: number) {
    const audioRecorder = getAudioRecorder();
    if (!audioRecorder) {
        return; // paranoia
    }
    audioRecorder.bumpUp(whichPositionToBump);
}

export function bumpDown(whichPositionToBump: number) {
    const audioRecorder = getAudioRecorder();
    if (!audioRecorder) {
        return; // paranoia
    }
    audioRecorder.bumpDown(whichPositionToBump);
}
