import {
    kShowImageDescriptionsClass,
    reportImageDescriptionsAbovePage,
    unwrapDescribedImages,
} from "../imageDescription/imageDescriptionUtils";
import { kBloomCanvasClass } from "../canvas/canvasElementConstants";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";
import { beginLoadSynphonySettings } from "../readers/readerTools";
import { IToolboxSettings } from "../toolbox";
import { getPageIframeBody } from "../../../utils/shared";
import { getAudioRecorder, getOrCreateAudioRecorder } from "./audioRecording";
import * as AudioRecorder from "./audioRecording";
import ToolboxToolReactAdaptor from "../toolboxToolReactAdaptor";
import { TalkingBookToolControls } from "./TalkingBookToolControls";
import { kImageDescriptionToolId, kTalkingBookToolId } from "../toolIds";
import { isToolOffered } from "../toolboxState";
// Gets these styles into the toolbox document. (The page frame links the compiled
// audioRecording.css separately; see the styleSheets list in editablePage.ts.)
import "./audioRecording.less";

// This class renders the TalkingBookToolControls React component
// in the toolbox, and passes into it an instance of the audioRecorder.
// Also, this class handles logic such as page markup, loading necessary
// settings, detaching and reattaching the tool to a page, showing and
// hiding the talking book tool, switching between plain "|"'s and
// "bloom-audio-split-marker" spans that appear in the page, and showing
// any existing image descriptions.
export default class TalkingBookTool extends ToolboxToolReactAdaptor {
    imageUpdated(img: HTMLImageElement | undefined): void {
        // No action needed for this tool
    }
    public renderPanel(): JSX.Element {
        return (
            <div>
                <TalkingBookToolControls
                    audioRecorder={getOrCreateAudioRecorder()}
                />
            </div>
        );
    }
    /** This tool saves no state of its own; see ITool.beginRestoreSettings(). */
    public async beginRestoreSettings(
        _settings: IToolboxSettings,
    ): Promise<void> {
        // Nothing to do except that we need the sentence ending punctuation settings
        // from the leveled reader tool.  (We share sentence parsing via libSynphony.)
        await beginLoadSynphonySettings();
    }

    public isAlwaysEnabled(): boolean {
        return true;
    }

    public configureElements(_boxes: JQuery) {
        // one-time setup whether or not the tool is expanded.
    }

    // When are showTool, newPageReady, and updateMarkup called?
    // (The toolbox runs these from a React effect for whichever tool is the expanded tool of
    // a showing toolbox; see useToolLifecycle.ts.) Some scenarios:
    // * Open the toolbox and Talking Book shows up  - showTool, newPageReady
    // * Open a book and Talking Book tool automatically opens - showTool, newPageReady
    // * Creating a new page while tool is expanded - showTool, newPageReady, newPageReady (again)
    // * Changing to an existing page while tool is expanded - same as above.
    // * Typing in a text box while tool is expanded - updateMarkup
    // * Close the toolbox: detachFromPage(), hideTool()
    // * hit the Toolbox's "More" switcher: detachFromPage(), hideTool()
    // * Switching from a different tool to Talking Book Tool - showTool, newPageReady
    // * Add a new text box using Origami ("Change Layout"), then turn off the Origami Editor: newPageReady, updateMarkup
    public async showTool(): Promise<void> {
        // BL-7588 There used to be a enterprise callback that delayed image descriptions and setup until
        // the initialize function had completed, now that it isn't there we need to treat the initialize
        // as the asynchronous method it is.
        await AudioRecorder.initializeTalkingBookToolAsync();
        await getAudioRecorder().setupForRecordingAsync();
    }

    // Called when a new page is loaded.
    public async newPageReady(): Promise<void> {
        this.showImageDescriptionsIfAny();
        const pageReadyPromise = getAudioRecorder().handleNewPageReady(
            TalkingBookTool.deshroudPhraseDelimiters,
        );
        return pageReadyPromise;
    }

    // Replace any span marked as a "bloom-audio-split-marker" with a plain "|".
    // This allows internal processing to proceed without having to contend with
    // that markup.
    public static deshroudPhraseDelimiters(page: HTMLElement | null) {
        if (!page) return;
        const delimitingSpans = page.getElementsByClassName(
            "bloom-audio-split-marker",
        );
        // delimitingSpans is a live collection that changes as we remove spans.
        // So we stick all the values into a real array to ensure we process all of them.
        const spansToReplace = Array.from(delimitingSpans);
        spansToReplace.forEach((span) => {
            span.replaceWith(page.ownerDocument.createTextNode("|"));
        });
    }

    // Replace each phrase delimiter bar ("|") with a span containing a zero-width space
    // and a class that will result in it being invisible as well as zero-width outside
    // of this tool.
    public static enshroudPhraseDelimiters(page: HTMLElement | null) {
        if (!page || !page.hasChildNodes()) return;
        // page.childNodes is a live collection that changes as we add/remove nodes.
        // So we stick all the values into a real array for processing.
        const children = Array.from(page.childNodes);
        // Processing from the end of the list should prevent problems.
        for (let i = 0; i < children.length; ++i) {
            const node = children[i];
            switch (node.nodeType) {
                case Node.ELEMENT_NODE:
                    this.enshroudPhraseDelimiters(node as HTMLElement);
                    break;
                case Node.TEXT_NODE:
                    {
                        const originalText = node.textContent;
                        if (originalText?.includes("|")) {
                            const matches =
                                originalText.match(/(([^\|]+)|(\|))/g);
                            if (matches && matches.length > 0) {
                                const newNodes = matches.map((val) => {
                                    if (val === "|") {
                                        const newSpan =
                                            page.ownerDocument.createElement(
                                                "span",
                                            );
                                        newSpan.classList.add(
                                            "bloom-audio-split-marker",
                                        );
                                        return newSpan as Node;
                                    } else {
                                        return val;
                                    }
                                });
                                node.replaceWith(...newNodes);
                            }
                        }
                    }
                    break;
            }
        }
    }

    public hideTool() {
        const audioRecorder = getAudioRecorder();
        if (audioRecorder) {
            audioRecorder.handleToolHiding();
        }
    }

    // Stops Play, Check or Listen to the Whole Page, if one is playing. See ITool.stopPlayback.
    // Only then: stopPlaybackAsync also puts the tool's highlight and its next button back as
    // they are after playback, which would disturb an idle tool.
    public stopPlayback() {
        const audioRecorder = getAudioRecorder();
        if (audioRecorder?.isPlaying()) {
            void audioRecorder.stopPlaybackAsync();
        }
    }

    // The bloom-describedImage wrappers and the visible "|" phrase-delimiter spans. Everything else
    // this tool adds is bloom-ui, not in the DOM (the ::highlight registry), or tool state, which
    // detachFromPage deals with.
    public removeToolMarkup(pageOrClone: HTMLElement): void {
        unwrapDescribedImages(pageOrClone);
        TalkingBookTool.enshroudPhraseDelimiters(pageOrClone);
    }

    public detachFromPage() {
        const audioRecorder = getAudioRecorder();
        // not quite sure how this can be called when never initialized, but if
        // we don't have the object we certainly can't use it.
        if (audioRecorder) {
            // Live-only: takes down the playback-order UI and resets the tool's own state.
            audioRecorder.removeRecordingSetup();
        }
        // bloom-showImageDescriptions is on the body, outside the page div that removeToolMarkup()
        // gets. Canvas element editing must not resume until super has removed the wrappers.
        getPageIframeBody()?.classList.remove(kShowImageDescriptionsClass);
        super.detachFromPage();
        getCanvasElementManager()?.resumeCanvasElementEditing();
        // With the image descriptions gone, a game page's Play tab is available again.
        const body = getPageIframeBody();
        if (body) {
            reportImageDescriptionsAbovePage(body);
        }
    }

    // Called whenever the user edits text.
    public async updateMarkupAsync(): Promise<() => void> {
        return getAudioRecorder().getUpdateMarkupAction();
    }

    public updateMarkup() {
        throw "not implemented, use updateMarkupAsync";
    }

    public isUpdateMarkupAsync(): boolean {
        return true;
    }

    private isImageDescriptionToolOffered(): boolean {
        return isToolOffered(kImageDescriptionToolId);
    }

    private showImageDescriptionsIfAny() {
        // If we have any image descriptions we need to show them so we can record them.
        // (BL-8515) Unless the image description tool is not currently active.
        const page = getPageIframeBody();
        if (!page) {
            return;
        }
        if (!this.isImageDescriptionToolOffered()) {
            getAudioRecorder()?.setShowingImageDescriptions(false);
            return;
        }
        const bloomCanvases = page.getElementsByClassName(kBloomCanvasClass);

        for (let i = 0; i < bloomCanvases.length; i++) {
            const bloomCanvas = bloomCanvases[i];
            const imageDescriptions = bloomCanvas.getElementsByClassName(
                "bloom-imageDescription",
            );
            for (let j = 0; j < imageDescriptions.length; j++) {
                const text = imageDescriptions[j].textContent;
                if (text && text.trim().length > 0) {
                    getAudioRecorder()?.setShowingImageDescriptions(true);
                    return;
                }
            }
        }
        getAudioRecorder()?.setShowingImageDescriptions(false);
    }

    public id() {
        return kTalkingBookToolId;
    }

    /** The icon for this tool's header in the toolbox. */
    public iconPath(): string {
        return "/bloom/images/microphone-white.svg";
    }
}
