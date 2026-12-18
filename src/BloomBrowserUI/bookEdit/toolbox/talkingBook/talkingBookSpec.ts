import {
    describe,
    it,
    expect,
    beforeAll,
    beforeEach,
    afterEach,
    vi,
} from "vitest";
import TalkingBookTool from "./talkingBookTool";
import AudioRecording, {
    theOneAudioRecorder,
    AudioMode,
    getAllAudioModes,
} from "./audioRecording";
import { kAnyRecordingApiUrl } from "./audioUtils";
import { RecordingMode } from "./recordingMode";
import {
    SetupIFrameFromHtml,
    getFrameElementById,
    StripPlayerSrcNoCacheSuffix,
    StripRecordingMd5,
    setupForAudioRecordingTests,
} from "./audioRecordingSpec";
import XRegExp from "xregexp";
import axios from "axios";
import { setSentenceEndingPunctuationForBloom } from "../readers/libSynphony/bloom_xregexp_categories";
import $ from "jquery";
import { Status } from "./TalkingBookUiState";

// The recording code asks Bloom for its microphones and default recording mode as it starts.
vi.mock("../../../utils/bloomApi", async (importOriginal) =>
    (await import("./talkingBookTestBloomApi")).withTalkingBookReplies(
        await importOriginal(),
    ),
);

describe("talking book tests", () => {
    beforeAll(async () => {
        await setupForAudioRecordingTests();
    });

    afterEach(() => {
        // Clean up any pending timers to prevent "parent is not defined" errors
        // when tests finish before timers fire
        theOneAudioRecorder?.handleToolHiding();
    });

    describe("- de/enshroudPhraseDelimiters", () => {
        it("enshroud/deshroud phrase delimiters", () => {
            // Setup Initial HTML
            const textBox1 =
                '<div class="bloom-editable" id="div1"><p><span id="1.1" class="audio-sentence ui-audioCurrent">This is a test,| this is only a test.</span></p></div>';
            const textBox2 =
                '<div class="bloom-editable" id="div2"><p><span id="2.1" class="audio-sentence">This test is silly | but that is okay.</span></p></div>';
            SetupIFrameFromHtml(`<div id='page1'>${textBox1}${textBox2}</div>`);
            const page = getFrameElementById("page", "page1");
            expect(
                page?.getElementsByClassName("bloom-audio-split-marker")
                    .length ?? 0,
            ).toBe(0);
            TalkingBookTool.enshroudPhraseDelimiters(page);
            expect(
                page?.getElementsByClassName("bloom-audio-split-marker").length,
            ).toBe(2);
            TalkingBookTool.deshroudPhraseDelimiters(page);
            expect(
                page?.getElementsByClassName("bloom-audio-split-marker")
                    .length ?? 0,
            ).toBe(0);
        });
    });

    describe("- updateMarkup()", () => {
        it("moves highlight after focus changes", async () => {
            setNoAudioFilesPresent();
            // Setup Initial HTML
            const textBox1 =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div1"><p><span id="1.1" class="audio-sentence ui-audioCurrent">1.1</span></p></div></div>';
            const textBox2 =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div2"><p><span id="2.1" class="audio-sentence">2.1</span></p></div></div>';
            SetupIFrameFromHtml(`<div id='page1'>${textBox1}${textBox2}</div>`);

            // Setup talking book tool
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();

            // Simulate a keypress on a different div
            const div2Element = theOneAudioRecorder
                .getPageDocBody()
                ?.querySelector("#div2") as HTMLElement;
            div2Element.tabIndex = -1; // focus() won't work if no tabindex.
            div2Element.focus();

            // System under test - TalkingBook.updateMarkupAsync() is called after typing
            const doUpdate = await tbTool.updateMarkupAsync(div2Element);
            doUpdate();

            // Verification
            const currentTextBox = theOneAudioRecorder.getCurrentTextBox();
            const currentId = currentTextBox?.getAttribute("id");
            expect(currentId).toBe("div2");
        });

        // BL-17462: the markup pass runs half a second after the typing stops, and by then the
        // focus may have moved on, such as to the Format dialog that the box's gear opens. The
        // pass must still mark up the box that was typed in, or its text is never offered for
        // recording, but it leaves the highlight (and with it the focus) where it is.
        it("marks up the box that was typed in after the focus has moved out of it, leaving the highlight where it is", async () => {
            setNoAudioFilesPresent();
            // Closing the tool after the test tells Bloom to stop monitoring the microphone.
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            const recordedBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div1" lang="en"><p><span id="1.1" class="audio-sentence">This page was recorded.</span></p></div></div>';
            const typedInBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div2" lang="fr"><p>Cette page a été enregistrée.</p></div></div>';
            SetupIFrameFromHtml(
                `<div id='page1'>${recordedBox}${typedInBox}<button id="elsewhere">Format</button></div>`,
            );
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            expect(
                theOneAudioRecorder.getCurrentTextBox()?.getAttribute("id"),
                "The tool should start on the recorded box, the only one with markup.",
            ).toBe("div1");

            expect(
                getAudioSentenceSpans("div2"),
                "The typed-in box should start with no markup.",
            ).toHaveLength(0);
            expect(
                theOneAudioRecorder.uiState.buttons.next,
                "With one sentence on the page, Next should start disabled.",
            ).toBe(Status.Disabled);
            getFrameElementById("page", "elsewhere")!.focus();

            const doUpdate = await tbTool.updateMarkupAsync(
                getFrameElementById("page", "div2")!,
            );
            doUpdate();

            expect(
                theOneAudioRecorder.getCurrentTextBox()?.getAttribute("id"),
                "The highlight should stay on the box it was on.",
            ).toBe("div1");
            expect(
                getAudioSentenceSpans("div2").map(
                    (sentence) => sentence.textContent,
                ),
            ).toEqual(["Cette page a été enregistrée."]);
            expect(
                theOneAudioRecorder.uiState.buttons.next,
                "Next should now lead to the typed-in sentence.",
            ).not.toBe(Status.Disabled);
        });

        // BL-17462: when the person clicked into another recorded box before the markup pass,
        // the pass moves the highlight there as it always has, and must bring the controls
        // back for it (a click on an empty paragraph of that box disabled them), as well as
        // marking up the box that was typed in.
        it("moves the highlight to the box clicked after typing, with its controls, and marks up the box that was typed in", async () => {
            setNoAudioFilesPresent();
            // Closing the tool after the test tells Bloom to stop monitoring the microphone.
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            const firstBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div1" lang="en"><p><span id="1.1" class="audio-sentence">First box.</span></p></div></div>';
            const typedInBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div2" lang="fr"><p>Cette page a été enregistrée.</p></div></div>';
            const clickedBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div3" lang="en"><p><span id="3.1" class="audio-sentence">Clicked box.</span></p><p></p></div></div>';
            SetupIFrameFromHtml(
                `<div id='page1'>${firstBox}${typedInBox}${clickedBox}</div>`,
            );
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            expect(
                theOneAudioRecorder.getCurrentTextBox()?.getAttribute("id"),
                "The tool should start on the first box.",
            ).toBe("div1");
            // The click on the clicked box's empty paragraph left nothing highlighted and the
            // controls disabled.
            await theOneAudioRecorder.changeStateAndSetExpectedAsync("");
            const clickedElement = getFrameElementById("page", "div3")!;
            clickedElement.tabIndex = -1; // focus() won't work if no tabindex.
            clickedElement.focus();

            const doUpdate = await tbTool.updateMarkupAsync(
                getFrameElementById("page", "div2")!,
            );
            await doUpdate();

            expect(
                theOneAudioRecorder.getCurrentTextBox()?.getAttribute("id"),
            ).toBe("div3");
            verifyRecordButtonEnabled();
            expect(
                getAudioSentenceSpans("div2").map(
                    (sentence) => sentence.textContent,
                ),
            ).toEqual(["Cette page a été enregistrée."]);
        });

        // BL-17462: Show Playback Order hides the highlight, so there is no current box, but the
        // box that was typed in still gets its markup, ready to record once the mode is off.
        it("marks up the box that was typed in while Show Playback Order is on", async () => {
            setNoAudioFilesPresent();
            // Closing the tool after the test tells Bloom to stop monitoring the microphone.
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            const recordedBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div1" lang="en"><p><span id="1.1" class="audio-sentence">This page was recorded.</span></p></div></div>';
            const typedInBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div2" lang="fr"><p>Cette page a été enregistrée.</p></div></div>';
            SetupIFrameFromHtml(
                `<div id='page1'>${recordedBox}${typedInBox}</div>`,
            );
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            await theOneAudioRecorder.setShowPlaybackOrder(true);
            try {
                const typedInElement = getFrameElementById("page", "div2")!;
                typedInElement.tabIndex = -1; // focus() won't work if no tabindex.
                typedInElement.focus();

                const doUpdate = await tbTool.updateMarkupAsync(typedInElement);
                doUpdate();

                expect(
                    getAudioSentenceSpans("div2").map(
                        (sentence) => sentence.textContent,
                    ),
                ).toEqual(["Cette page a été enregistrée."]);
            } finally {
                await theOneAudioRecorder.setShowPlaybackOrder(false);
            }
        });

        // BL-17462: a click outside every text box (such as the one that closes the Format
        // dialog) removes the highlight and disables the controls. The markup pass that follows
        // puts the highlight back on a box, and must bring the controls back with it, as well as
        // marking up the box that was typed in.
        it("brings the controls back with the highlight after a click outside every box removed it", async () => {
            setNoAudioFilesPresent();
            // Closing the tool after the test tells Bloom to stop monitoring the microphone.
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            const recordedBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div1" lang="en"><p><span id="1.1" class="audio-sentence">This page was recorded.</span></p></div></div>';
            const typedInBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="div2" lang="fr"><p>Cette page a été enregistrée.</p></div></div>';
            SetupIFrameFromHtml(
                `<div id='page1'>${recordedBox}${typedInBox}<button id="elsewhere">Format</button></div>`,
            );
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            // What moveRecordingHighlightToElement does for a click outside every box.
            (
                theOneAudioRecorder as unknown as {
                    removeAudioCurrentFromPageDocBody: () => void;
                }
            ).removeAudioCurrentFromPageDocBody();
            await theOneAudioRecorder.changeStateAndSetExpectedAsync("");
            expect(
                theOneAudioRecorder.getCurrentTextBoxSync(),
                "The click outside every box should remove the highlight.",
            ).toBeNull();
            expect(
                theOneAudioRecorder.uiState.buttons.record,
                "The click outside every box should disable the controls.",
            ).toBe(Status.Disabled);
            getFrameElementById("page", "elsewhere")!.focus();

            const doUpdate = await tbTool.updateMarkupAsync(
                getFrameElementById("page", "div2")!,
            );
            await doUpdate();

            expect(
                theOneAudioRecorder.getCurrentTextBox()?.getAttribute("id"),
                "The pass should put the highlight back on the first box.",
            ).toBe("div1");
            verifyRecordButtonEnabled();
            expect(
                getAudioSentenceSpans("div2").map(
                    (sentence) => sentence.textContent,
                ),
            ).toEqual(["Cette page a été enregistrée."]);
        });
    });

    describe("- newPageReady()", () => {
        // BL-17349: the toolbox calls newPageReady() a second time 600 ms after the first
        // (useToolLifecycle.ts). On a page with an image description, which the tool shows so
        // that it can be recorded, the sentence that Next moved to must stay current.
        it("keeps the sentence Next moved to when newPageReady comes again on a page with an image description", async () => {
            setNoAudioFilesPresent();
            // Closing the tool after the test tells Bloom to stop monitoring the microphone.
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            const imageDescription =
                '<div class="bloom-canvas"><div class="bloom-translationGroup bloom-imageDescription"><div class="bloom-editable bloom-visibility-code-on" id="desc1" lang="en"><p>A bird on a branch.</p></div></div></div>';
            const textBox =
                '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" id="box1" lang="en" data-audiorecordingmode="Sentence"><p><span id="s1" class="audio-sentence">One.</span> <span id="s2" class="audio-sentence">Two.</span></p></div></div>';
            SetupIFrameFromHtml(
                `<div id="page1">${imageDescription}${textBox}</div>`,
            );
            vi.spyOn(
                TalkingBookTool.prototype as unknown as {
                    isImageDescriptionToolOffered: () => boolean;
                },
                "isImageDescriptionToolOffered",
            ).mockReturnValue(true);
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            await tbTool.newPageReady();
            // Start from the text box's first sentence, as a person clicking it would.
            const first = theOneAudioRecorder
                .getPageDocBody()
                ?.querySelector("#s1") as HTMLElement;
            await theOneAudioRecorder.setSoundAndHighlightAsync({
                newElement: first,
                shouldScrollToElement: false,
            });
            await theOneAudioRecorder.moveToNextAudioElement();
            expect(
                theOneAudioRecorder.getAudioCurrentElement()?.textContent,
            ).toBe("Two.");

            // System under test: the toolbox's repeated call.
            await tbTool.newPageReady();

            expect(
                theOneAudioRecorder.getAudioCurrentElement()?.textContent,
            ).toBe("Two.");
        });

        // With Show Playback Order on, arriving at a page renumbers the boxes that show. A page's
        // image description is hidden until the tool shows it, so it must show before then, or
        // the text box takes the description's place in the narration order.
        it("keeps the page's narration order when it arrives with Show Playback Order on and an image description to show", async () => {
            setNoAudioFilesPresent();
            vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
            // As in the page's stylesheet, image descriptions show only when the body asks.
            const style =
                "<style>.bloom-imageDescription { display: none; } .bloom-showImageDescriptions .bloom-imageDescription { display: block; }</style>";
            // The text box comes first in the page, but the description is narrated first.
            const textBox =
                '<div class="bloom-translationGroup" id="boxGroup" tabindex="2"><div class="bloom-editable bloom-visibility-code-on" id="box1" lang="en"><p>The text.</p></div></div>';
            const imageDescription =
                '<div class="bloom-canvas"><div class="bloom-translationGroup bloom-imageDescription" id="descGroup" tabindex="1"><div class="bloom-editable bloom-visibility-code-on" id="desc1" lang="en"><p>A bird on a branch.</p></div></div></div>';
            SetupIFrameFromHtml(
                `${style}<div id="page1">${textBox}${imageDescription}</div>`,
            );
            vi.spyOn(
                TalkingBookTool.prototype as unknown as {
                    isImageDescriptionToolOffered: () => boolean;
                },
                "isImageDescriptionToolOffered",
            ).mockReturnValue(true);
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            // theOneAudioRecorder is shared by every test, so the mode goes back off at the end.
            const recorder = theOneAudioRecorder as unknown as {
                inShowPlaybackOrderMode: boolean;
            };
            recorder.inShowPlaybackOrderMode = true;
            try {
                await tbTool.newPageReady();

                const pageBody = theOneAudioRecorder.getPageDocBody()!;
                expect(
                    pageBody
                        .querySelector("#descGroup")
                        ?.getAttribute("tabindex"),
                ).toBe("1");
                expect(
                    pageBody
                        .querySelector("#boxGroup")
                        ?.getAttribute("tabindex"),
                ).toBe("2");
            } finally {
                await theOneAudioRecorder.setShowPlaybackOrder(false);
                recorder.inShowPlaybackOrderMode = false;
            }
        });
    });

    describe("- tests for sentence splitting", () => {
        // For these tests, we simulate text that was split with \u104A ("၊") as a separator,
        // but now the code has changed so that \u104A is no longer a separator. Only \u104B.
        // We ensure this is the case by setting the SentenceEndingPunctuation again for each test
        beforeEach(() => {
            XRegExp.addUnicodeData([
                {
                    name: "SEP",
                    alias: "Sentence_Ending_Punctuation",
                    bmp: "\u104b",
                },
            ]);
        });

        afterEach(() => {
            // Restore it back to normal.
            setSentenceEndingPunctuationForBloom();
        });

        function setAudioFilesDontExist() {
            // Mark that the recording doesn't exist.
            // FYI - spies only last for the scope of the "describe" or "it" block in which it was defined.
            vi.spyOn(axios, "get").mockImplementation(() => {
                return Promise.resolve({ data: false });
            });
        }

        function setAudioFilesPartiallyPresent(scenario: AudioMode) {
            // Mark that the recording exists.
            // FYI - spies only last for the scope of the "describe" or "it" block in which it was defined.
            let anyPresent: string[] = [];
            let allPresent: string[] = [];
            switch (scenario) {
                case AudioMode.PureSentence:
                case AudioMode.PreTextBox:
                case AudioMode.HardSplitTextBox: {
                    anyPresent = ["1.2", "2.2", "1.1,1.2", "2.1,2.2"];
                    allPresent = ["ids=1.2", "ids=2.2"];
                    break;
                }
                case AudioMode.PureTextBox:
                case AudioMode.SoftSplitTextBox: {
                    throw new Error(`invalid scenario: ${AudioMode[scenario]}`);
                }
                default: {
                    throw new Error(
                        `Unhandled scenario: ${scenario} (${AudioMode[scenario]})`,
                    );
                }
            }

            const urlToResponse = {};
            anyPresent.forEach((params) => {
                const url = kAnyRecordingApiUrl + params;
                urlToResponse[url] = Promise.resolve({ data: true });
            });
            allPresent.forEach((params) => {
                const url = "/bloom/api/audio/checkForAllRecording?" + params;
                urlToResponse[url] = Promise.resolve({ data: true });
            });
            vi.spyOn(axios, "get").mockImplementation((url: string) => {
                const response = urlToResponse[url];
                if (response) {
                    return response;
                } else {
                    if (url.includes(kAnyRecordingApiUrl)) {
                        return Promise.resolve({ data: false });
                    } else {
                        return Promise.reject("Fake 404 error 4.");
                    }
                }
            });
        }

        function getTestMd5s(
            md5ValueSetting: string,
            scenario: AudioMode,
        ): string[] {
            if (md5ValueSetting === "missing") {
                return ["undefined", "undefined", "undefined", "undefined"];
            } else if (md5ValueSetting === "differs") {
                return ["001", "002", "003", "004"];
            } else if (md5ValueSetting === "same") {
                switch (scenario) {
                    case AudioMode.PureSentence:
                    case AudioMode.PreTextBox:
                    case AudioMode.HardSplitTextBox: {
                        return [
                            "28e9f104eacb2cf2afe90c7074733103",
                            "4aaf751627dd525fb2a5ebb7928ff353",
                            "3de477f0b8b44a793a313b344d6687d6",
                            "b82352b9566d3bf74be60fb2d1a81a7b",
                        ];
                    }
                    case AudioMode.PureTextBox:
                    case AudioMode.SoftSplitTextBox: {
                        return [
                            "b65fad901ce36fb8251f21f9aca8e2d0",
                            "ad15831c388fb93285cbb18306a4b734",
                        ];
                    }
                    default: {
                        throw new Error("Unknown scenario: " + scenario);
                    }
                }
            } else {
                throw new Error("Unknown checksum setting: " + md5ValueSetting);
            }
        }

        function getPureSentenceModeHtml(checksums: string[]): string {
            const div1Html = `<div class="bloom-editable bloom-visibility-code-on" id="div1" data-audioRecordingMode="Sentence"><p><span id="1.1" class="audio-sentence ui-audioCurrent" recordingmd5="${checksums[0]}">Sentence 1.1၊</span> <span id="1.2" class="audio-sentence" recordingmd5="${checksums[1]}">Sentence 1.2</span></p></div>`;
            const div2Html = `<div class="bloom-editable bloom-visibility-code-on" id="div2" data-audioRecordingMode="Sentence" recordingmd5=""><p><span id="2.1" class="audio-sentence" recordingmd5="${checksums[2]}">Sentence 2.1၊</span> <span id="2.2" class="audio-sentence" recordingmd5="${checksums[3]}">Sentence 2.2</span></p></div>`;
            return `${div1Html}${div2Html}`;
        }

        function getPreTextBoxModeHtml(checksums: string[]): string {
            const div1Html = `<div class="bloom-editable bloom-visibility-code-on ui-audioCurrent" id="div1" data-audiorecordingmode="TextBox"><p><span id="1.1" class="audio-sentence" recordingmd5="${checksums[0]}">Sentence 1.1၊</span> <span id="1.2" class="audio-sentence" recordingmd5="${checksums[1]}">Sentence 1.2</span></p></div>`;
            const div2Html = `<div class="bloom-editable bloom-visibility-code-on" id="div2" data-audiorecordingmode="TextBox"><p><span id="2.1" class="audio-sentence" recordingmd5="${checksums[2]}">Sentence 2.1၊</span> <span id="2.2" class="audio-sentence" recordingmd5="${checksums[3]}">Sentence 2.2</span></p></div>`;
            return `${div1Html}${div2Html}`;
        }

        function setupPureTextBoxModeHtml(checksums: string[]): string {
            const div1Html = `<div class="bloom-editable bloom-visibility-code-on audio-sentence ui-audioCurrent" id="div1" data-audiorecordingmode="TextBox" recordingmd5="${checksums[0]}"><p>Sentence 1.1၊ Sentence 1.2</p></div>`;
            const div2Html = `<div class="bloom-editable bloom-visibility-code-on audio-sentence" id="div2" data-audiorecordingmode="TextBox" recordingmd5="${checksums[1]}"><p>Sentence 2.1၊ Sentence 2.2</p></div>`;
            return `${div1Html}${div2Html}`;
        }

        function getTextBoxHardSplitHtml(checksums: string[]): string {
            let html = "";
            let checksumIndex = 0;
            for (let i = 1; i <= 2; ++i) {
                // FYI: Yes, it is confirmed that in hardSplit, ui-audioCurrent goes on the div, not the span.
                const divStartHtml = `<div class="bloom-editable bloom-visibility-code-on${
                    i === 1 ? " ui-audioCurrent" : ""
                }" id="div${i}" data-audiorecordingmode="TextBox">`;
                const divInnerHtml = `<p><span id="${i}.1" class="audio-sentence" recordingmd5="${
                    checksums[checksumIndex++]
                }">Sentence ${i}.1၊</span> <span id="${i}.2" class="audio-sentence" recordingmd5="${
                    checksums[checksumIndex++]
                }">Sentence ${i}.2</span></p>`;
                const divHtml = `${divStartHtml}${divInnerHtml}</div>`;
                html += divHtml;
            }
            return html;
        }

        function getTextBoxSoftSplitHtml(checksums: string[]): string {
            let html = "";
            for (let i = 1; i <= 2; ++i) {
                const divStartHtml = `<div class="bloom-editable bloom-visibility-code-on audio-sentence${
                    i === 1 ? " ui-audioCurrent" : ""
                }" id="div${i}" data-audiorecordingmode="TextBox" recordingmd5="${
                    checksums[i - 1]
                }" data-audiorecordingendtimes="1.0 2.0">`;
                const divInnerHtml = `<p><span id="${i}.1" class="bloom-highlightSegment">Sentence ${i}.1၊</span> <span id="${i}.2" class="bloom-highlightSegment">Sentence ${i}.2</span></p>`;

                const divHtml = `${divStartHtml}${divInnerHtml}</div>`;
                html += divHtml;
            }
            return html;
        }

        let originalDiv1Html = "";
        let originalDiv2Html = "";

        function setupSentenceSplitTest(
            scenario: AudioMode,
            checksumSetting: string,
            areRecordingsPresent: string,
        ): void {
            const checksums = getTestMd5s(checksumSetting, scenario);

            let innerHtml: string = "";
            switch (scenario) {
                case AudioMode.PureSentence: {
                    innerHtml = getPureSentenceModeHtml(checksums);
                    break;
                }
                case AudioMode.PreTextBox: {
                    innerHtml = getPreTextBoxModeHtml(checksums);
                    break;
                }
                case AudioMode.PureTextBox: {
                    innerHtml = setupPureTextBoxModeHtml(checksums);
                    break;
                }
                case AudioMode.HardSplitTextBox: {
                    innerHtml = getTextBoxHardSplitHtml(checksums);
                    break;
                }
                case AudioMode.SoftSplitTextBox: {
                    innerHtml = getTextBoxSoftSplitHtml(checksums);
                    break;
                }
                default: {
                    throw new Error(
                        `Unhandled scenario: ${scenario} (${AudioMode[scenario]})`,
                    );
                }
            }

            SetupIFrameFromHtml(
                `<div id="page1"><div class="bloom-translationGroup">${innerHtml}</div></div>`,
            );

            if (scenario === AudioMode.PureSentence) {
                theOneAudioRecorder.recordingMode = RecordingMode.Sentence;
            } else {
                theOneAudioRecorder.recordingMode = RecordingMode.TextBox;
            }

            originalDiv1Html = getFrameElementById("page", "div1")
                ?.outerHTML as string;
            originalDiv2Html = getFrameElementById("page", "div2")
                ?.outerHTML as string;

            if (areRecordingsPresent === "present") {
                setAllAudioFilesPresent();
            } else if (areRecordingsPresent === "partiallyPresent") {
                setAudioFilesPartiallyPresent(scenario);
            } else if (areRecordingsPresent === "missing") {
                setAudioFilesDontExist();
            } else {
                throw new Error(
                    "Unhandled value of areRecordingsPresent: " +
                        areRecordingsPresent,
                );
            }
        }

        async function runShowToolAsync(): Promise<void> {
            const tbTool = new TalkingBookTool();
            await tbTool.showTool();
            await tbTool.newPageReady();
        }

        function verifyCommonAspects(scenario: AudioMode) {
            verifyCurrentHighlight(scenario);
            verifySoundForShowToolTests(scenario);
            verifyRecordButtonEnabled(); // Check that we didn't accidentally disable all the toolbox buttons.
        }

        function verifySplitsUpdated(scenario: AudioMode) {
            verifyHtmlUpdated(scenario);
            verifyCommonAspects(scenario);
        }

        function verifySplitsPreserved(scenario: AudioMode) {
            verifyHtmlPreserved(scenario);
            verifyCommonAspects(scenario);
        }

        function verifyHtmlUpdated(scenario: AudioMode) {
            if (
                scenario === AudioMode.PureSentence ||
                scenario === AudioMode.PreTextBox ||
                scenario === AudioMode.HardSplitTextBox
            ) {
                for (let i = 1; i <= 2; ++i) {
                    const spans = getAudioSentenceSpans(`div${i}`);

                    expect(spans).toHaveLength(1);
                    expect(spans[0].textContent).toBe(
                        `Sentence ${i}.1၊ Sentence ${i}.2`,
                    );
                }
            } else if (scenario === AudioMode.PureTextBox) {
                // There's actually nothing that needs to be updated if it's in TextBox mode.
                // So you should actually get the same result as when you preserve it.
                verifyHtmlPreserved(scenario);
            } else if (scenario === AudioMode.SoftSplitTextBox) {
                // TODO: Maybe now is the time to try changing it.
                //
                // SoftSplit test doesn't have very intuitive results.
                // Historically, it was actually the case that upon Soft Split, it never updated the markup.
                // (That's because the playback mode was identified as text box, and in that case, it never actually runs makeAudioSentenceElementsLeaf())
                // I'm not sure if that was entirely intentional, but it does seem very problematic to risk increasing/decreasing the number of splits while an audio is aligned to it.
                // Now that we do check if it's safe..
                // I guesss now we COULD now update the markup, but it doesn't seem worth the time, complexity, or risk to add that functionality.
                // I guess it's more like if it's not safe, then we do whatever the old behavior was... which in this case, is to not do anything.
                verifyHtmlPreserved(scenario);
            } else {
                throw new Error(
                    `Unhandled scenario: ${scenario} (${AudioMode[scenario]})`,
                );
            }
        }

        // The new highlight code tracks highlighting via highlightedElement instead of DOM
        // class manipulation. setCurrentAudioElementToDefaultAsync() strips ui-audioCurrent
        // from all DOM elements as defensive cleanup, so the class will never appear in
        // outerHTML after showTool() — strip it from both sides before comparing.
        function stripAudioCurrent(html: string): string {
            return html.replace(/\s*\bui-audioCurrent\b/g, "");
        }

        function verifyHtmlPreserved(_scenario: AudioMode) {
            const currentHtml1 = getFrameElementById("page", "div1")
                ?.outerHTML as string;
            expect(StripRecordingMd5(stripAudioCurrent(currentHtml1))).toBe(
                StripRecordingMd5(stripAudioCurrent(originalDiv1Html)),
            );
            const currentHtml2 = getFrameElementById("page", "div2")
                ?.outerHTML as string;
            expect(StripRecordingMd5(stripAudioCurrent(currentHtml2))).toBe(
                StripRecordingMd5(stripAudioCurrent(originalDiv2Html)),
            );
        }

        function expectMd5(id, expectedMd5) {
            const elem = getFrameElementById("page", id);
            expect(elem, `Could not find element "${id}"`).not.toBeNull();
            if (elem) {
                const md5 = elem.getAttribute("recordingmd5");

                if (md5 === null && expectedMd5 === "undefined") {
                    // Not having recordingmd5 is considered an acceptable result for this expectation.
                    // Just return without performing any more expectations
                    return;
                }

                expect(
                    md5,
                    `recordingmd5 does not match for element: ${elem.outerHTML}`,
                ).toBe(expectedMd5);
            }
        }

        function verifyCurrentHighlight(scenario: AudioMode) {
            const div = getFrameElementById("page", "div1");
            if (!div) {
                expect(div, "div1 is null").not.toBeNull();
                return;
            }

            // The new code tracks the current element via highlightedElement rather than
            // the ui-audioCurrent DOM class. Use getCurrentHighlight() instead.
            const currentHighlight = theOneAudioRecorder.getCurrentHighlight();
            expect(
                currentHighlight,
                "getCurrentHighlight() should return a non-null element after showTool",
            ).not.toBeNull();

            switch (scenario) {
                case AudioMode.PureSentence: {
                    const firstSpan = div.querySelector("span.audio-sentence");
                    expect(currentHighlight).toBe(firstSpan);
                    break;
                }

                case AudioMode.PreTextBox:
                case AudioMode.PureTextBox:
                case AudioMode.HardSplitTextBox:
                case AudioMode.SoftSplitTextBox: {
                    expect(currentHighlight).toBe(div);
                    break;
                }

                default: {
                    throw new Error(
                        `Unhandled scenario: ${scenario} (${AudioMode[scenario]})`,
                    );
                }
            }
        }

        function verifySoundForShowToolTests(scenario: AudioMode): void {
            verifySound(scenario, "div1", "1.1");
        }

        // Checks that the audio player's src corresponds to the ID of either the first div or the first span (depending on the scenario)
        function verifySound(
            scenario: AudioMode,
            firstDivId: string,
            firstSpanId: string,
        ): void {
            const player = document.getElementById(
                "player",
            ) as HTMLMediaElement | null;
            if (!player) {
                expect(player, "player is null").not.toBeNull();
                return;
            }

            let expectedSrc: string = "";
            switch (scenario) {
                case AudioMode.PureSentence:
                case AudioMode.PreTextBox:
                case AudioMode.HardSplitTextBox: {
                    expectedSrc = firstSpanId;
                    break;
                }

                case AudioMode.PureTextBox:
                case AudioMode.SoftSplitTextBox: {
                    expectedSrc = firstDivId;
                    break;
                }

                default: {
                    throw new Error("Unhandled scenario: " + scenario);
                }
            }

            expect(StripPlayerSrcNoCacheSuffix(player.src)).toBe(
                `http://localhost:63315/bloom/api/audio/wavFile?id=audio/${expectedSrc}.wav`,
            );
        }

        function verifyChecksumsUpToDate(
            scenario: AudioMode,
            splitUpdateSetting: string,
        ) {
            const expectedMd5s = getTestMd5s("same", scenario);
            if (
                scenario === AudioMode.PureSentence ||
                scenario === AudioMode.PreTextBox ||
                scenario === AudioMode.HardSplitTextBox
            ) {
                expectMd5("1.1", expectedMd5s[0]);
                expectMd5("2.1", expectedMd5s[2]);

                if (splitUpdateSetting !== "updated") {
                    // If the splits are updated in this test scenario,
                    // then it will be down to just one sentence each.
                    // These two won't exist. And that's not worrisome.
                    expectMd5("1.2", expectedMd5s[1]);
                    expectMd5("2.2", expectedMd5s[3]);
                }
            } else {
                expectMd5("div1", expectedMd5s[0]);
                expectMd5("div2", expectedMd5s[1]);
            }
        }

        function verifyChecksumsNotUpdated(
            scenario: AudioMode,
            splitUpdateSetting: string,
        ) {
            if (
                scenario === AudioMode.PureSentence ||
                scenario === AudioMode.PreTextBox ||
                scenario === AudioMode.HardSplitTextBox
            ) {
                expectMd5("1.1", "undefined");
                expectMd5("2.1", "undefined");

                if (splitUpdateSetting === "preserved") {
                    expectMd5("1.2", "undefined");
                    expectMd5("2.2", "undefined");
                } else if (splitUpdateSetting === "updated") {
                    // Don't need to check 1.2 and 2.2 in this case,
                    // because it's been updated down to just 1 span.
                } else {
                    throw new Error(
                        "Unhandled splitUpdateSetting: " + splitUpdateSetting,
                    );
                }
            } else {
                expectMd5("div1", "undefined");
                expectMd5("div2", "undefined");
            }
        }

        function verifyCheckumsStillDiffers(scenario: AudioMode) {
            // Verify that it matches the original value and hasn't been updated
            const expectedMd5s = getTestMd5s("differs", scenario);
            if (
                scenario === AudioMode.PureSentence ||
                scenario === AudioMode.PreTextBox ||
                scenario === AudioMode.HardSplitTextBox
            ) {
                // Expecting differs -> update, which means that there will only be one sentence left. Only need to check the 1st one.
                expectMd5("1.1", expectedMd5s[0]);
                expectMd5("2.1", expectedMd5s[2]);
            } else {
                expectMd5("div1", expectedMd5s[0]);
                expectMd5("div2", expectedMd5s[1]);
            }
        }

        describe("showTool(checksum=missing, audio=missing, scenario=*) => UPDATE", () => {
            getAllAudioModes().forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=missing, audio=missing, scenario=${scenarioName}) => UPDATE`, async () => {
                    return runNoChecksumNoAudioTestAsync(scenario);
                });
            });

            const runNoChecksumNoAudioTestAsync = async (
                scenario: AudioMode,
            ) => {
                // Setup
                const checksumSetting = "missing";
                const audioPresent = "missing";
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System under test
                await runShowToolAsync();

                // Verify
                verifySplitsUpdated(scenario);
                verifyChecksumsNotUpdated(scenario, "updated");
            };
        });

        describe("showTool(checksum=missing, audio=present, scenario=*) => SKIP UPDATE", () => {
            getAllAudioModes().forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=missing, audio=present, scenario=${scenarioName}) => SKIP UPDATE`, async () => {
                    return runNoChecksumYesAudioTestAsync(scenario);
                });
            });

            const runNoChecksumYesAudioTestAsync = async (
                scenario: AudioMode,
            ) => {
                // Setup
                const checksumSetting = "missing";
                const audioPresent = "present";
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System Under Test
                await runShowToolAsync();

                // Verify
                verifySplitsPreserved(scenario);
                verifyChecksumsUpToDate(scenario, "preserved");
            };
        });

        describe("showTool(checksum=same, audio=missing, scenario=*) => UPDATE", () => {
            getAllAudioModes().forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=same, audio=missing, scenario=${scenarioName}) => UPDATE`, async () => {
                    return runSameChecksumNoAudioTestAsync(scenario);
                });
            });

            const runSameChecksumNoAudioTestAsync = async (
                scenario: AudioMode,
            ) => {
                // Setup
                const checksumSetting = "same";
                const audioPresent = "missing";
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System under test
                await runShowToolAsync();

                // Verify
                verifySplitsUpdated(scenario);
                verifyChecksumsUpToDate(scenario, "updated"); // Not really necessary, but make sure it's not messed up
            };
        });

        describe("showTool(checksum=same, audio=partial, scenario=*) => UPDATE", () => {
            // PureTextBox and SoftSplit not applicable, because there's only 1 recording per text box.
            // Can't be partially recorded.
            const scenarios = [
                AudioMode.PureSentence,
                AudioMode.PreTextBox,
                AudioMode.HardSplitTextBox,
            ];
            scenarios.forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=same, audio=partial, scenario=${scenarioName}) => UPDATE`, async () => {
                    return runSameChecksumPartialAudioTestAsync(scenario);
                });
            });

            const runSameChecksumPartialAudioTestAsync = async (
                scenario: AudioMode,
            ) => {
                // Setup
                const checksumSetting = "same";
                const audioPresent = "partiallyPresent";
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System under test
                await runShowToolAsync();

                // Verify
                verifySplitsUpdated(scenario);
            };
        });

        describe("showTool(checksum=same, audio=present, scenario=*) => SKIP UPDATE", () => {
            getAllAudioModes().forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=same, audio=present, scenario=${scenarioName}) => SKIP UPDATE`, async () => {
                    return runSameChecksumYesAudioTestAsync(scenario);
                });
            });

            const runSameChecksumYesAudioTestAsync = async (
                scenario: AudioMode,
            ) => {
                const checksumSetting = "same";
                const audioPresent = "present";
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System under test
                await runShowToolAsync();

                // Verify
                verifySplitsPreserved(scenario);
                verifyChecksumsUpToDate(scenario, "updated");
            };
        });

        describe("showTool(checksum=differs, recording=*, scenario=*) => UPDATE", () => {
            getAllAudioModes().forEach((scenario) => {
                const scenarioName = AudioMode[scenario];
                it(`showTool(checksum=differs, recording=*, scenario=${scenarioName}) => UPDATE`, async () => {
                    return runDifferentChecksumTestAsync(scenario);
                });
            });

            const runDifferentChecksumTestAsync = async (
                scenario: AudioMode,
            ) => {
                // Setup
                const checksumSetting = "differs";
                const audioPresent = "present"; // Value doesn't really matter, but pick the "harder" input.
                setupSentenceSplitTest(scenario, checksumSetting, audioPresent);

                // System under test
                await runShowToolAsync();

                // Verify
                verifySplitsUpdated(scenario);
                verifyCheckumsStillDiffers(scenario);
            };
        });
    });

    describe("phrase level highlighting", () => {
        // This helps power users perform phrase-level highlighting
        // Repro:
        // * Insert | as a delimiter for the phrases. (Note: this is the vertical bar on a standard keyboard, not \u104A)
        // * Record all audio.
        // * Remove the | delimiters.
        it("vertical bar delimits phrases without changing checksum (given fully recorded)", async () => {
            // Setup
            const checksums = [
                "ec04d9efb823169732254a756f9fa641",
                "99070d1ff8cd1dbe8f6273089fce9176",
            ];
            const divHtml = `<div class="bloom-editable" id="div1" data-audioRecordingMode="Sentence"><p><span id="1.1" class="audio-sentence ui-audioCurrent" recordingmd5="${checksums[0]}">Phrase 1|</span> <span id="1.2" class="audio-sentence" recordingmd5="${checksums[1]}">Phrase 2.</span></p></div>`;
            SetupIFrameFromHtml(divHtml);

            setAllAudioFilesPresent();

            // System under test
            // Simulate user deleting the vertical bar character

            getFrameElementById("page", "1.1")!.innerText = "Phrase 1";
            const tbTool = new TalkingBookTool();
            const doUpdate = await tbTool.updateMarkupAsync(
                getFrameElementById("page", "div1")!,
            );
            doUpdate();

            // Verify - That splits were unchanged.
            const spans = getAudioSentenceSpans("div1");
            expect(spans).toHaveLength(2); // Should preserve the phrase splits instead of converting to sentence splits
            expect(spans[0]).toHaveAttribute("recordingmd5", checksums[0]);
            expect(spans[1]).toHaveAttribute("recordingmd5", checksums[1]);
        });
    });

    describe("elementToSentencesWithCleanup tests", () => {
        it("should convert elements to sentences and clean up", async () => {
            // Setup
            const divHtml = $(`
                <div class="bloom-editable" id="div1">
                    <p>
                        <span id="1.1" class="audio-sentence">Sentence<em></em><b></b> <strong>1.</strong> </span>
                        <span id="1.2" class="audio-sentence"><span>Sentence 2</span> 2</span>
                    </p>
                </div>`);
            // System under test
            const fragments =
                await AudioRecording.elementToSentencesWithCleanup(divHtml);

            // Verify
            // removed because empty
            expect(divHtml.get(0).getElementsByTagName("em")).toHaveLength(0);
            expect(divHtml.get(0).getElementsByTagName("b")).toHaveLength(0);
            // kept because it has content
            expect(divHtml.get(0).getElementsByTagName("strong")).toHaveLength(
                1,
            );
            const spans = divHtml.get(0).getElementsByTagName("span");
            // The redundant one around Sentence2 should have been removed.
            expect(spans).toHaveLength(2);
            expect(spans[0]).toHaveTextContent("Sentence 1.");
            expect(spans[1]).toHaveTextContent("Sentence 2 2");
        });

        it("moves text out of bloom-linebreak spans before sentence splitting", async () => {
            const divHtml = $(
                '<div class="bloom-editable" id="div1"><p>A<span class="bloom-linebreak">bad text</span>B.</p></div>',
            );

            await AudioRecording.elementToSentencesWithCleanup(divHtml);

            const lineBreakSpan = divHtml
                .get(0)
                .querySelector("span.bloom-linebreak") as HTMLSpanElement;
            expect(lineBreakSpan).toBeTruthy();
            expect(lineBreakSpan.textContent).toBe("");
            expect(lineBreakSpan.previousSibling?.textContent).toContain(
                "bad text",
            );
        });
    });
});

function getAudioSentenceSpans(divId: string): HTMLSpanElement[] {
    const element = getFrameElementById("page", divId);

    expect(element, `${divId} should exist.`).toBeTruthy();

    const htmlElement = element as HTMLElement;
    const collection = htmlElement.querySelectorAll("span.audio-sentence");
    return Array.from(collection) as HTMLSpanElement[];
}

function verifyRecordButtonEnabled() {
    expect(theOneAudioRecorder.uiState.buttons.record).not.toBe(
        Status.Disabled,
    );
}

function setNoAudioFilesPresent() {
    vi.spyOn(axios, "get").mockImplementation((url: string) => {
        if (url.includes(kAnyRecordingApiUrl)) {
            return Promise.resolve({ data: false });
        } else {
            return Promise.reject("Fake 404 error 7.");
        }
    });
}

function setAllAudioFilesPresent() {
    // Mark that the recording exists.
    // FYI - spies only last for the scope of the "describe" or "it" block in which it was defined.
    vi.spyOn(axios, "get").mockImplementation((url: string) => {
        if (url.includes("/bloom/api/audio/checkForAllRecording?ids=")) {
            return Promise.resolve({ data: true });
        } else if (url.includes(kAnyRecordingApiUrl)) {
            return Promise.resolve({ data: true });
        } else {
            return Promise.reject("Fake 404 error 5");
        }
    });
}
