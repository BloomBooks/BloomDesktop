/// <reference path="../typings/bundledFromTSC.d.ts" />
/// <reference path="../typings/jquery.i18n.custom.d.ts" />
// This is the root script for the editable page iframe, which gets transpiled into editablePageBundle.js.

// Note that code in this bundle depends on ckeditor.js also being loaded.
// Currently that is done using a regular script tag in the HTML, not via an import here.

import $ from "jquery";
import { bootstrap, IImageInfo } from "./js/bloomEditing";
import { keepBarLinedUpWithPage } from "./js/pageEdgesForBar";
import { isLongPressAttachedTo } from "./js/longPressSetup";
import { EditableDivUtils } from "./js/editableDivUtils";
import { localizePageUi } from "./js/localizePageUi";
import "../lib/long-press/jquery.longpress.js";
import "../lib/jquery.i18n.custom"; // side-effect: adds .localize() to $.fn (kept via sideEffects allow-list)
import "errorHandler";
import {
    theOneCanvasElementManager,
    CanvasElementManager,
} from "./js/canvasElementManager/CanvasElementManager";
import { kCanvasElementSelector } from "./toolbox/canvas/canvasElementConstants";
import { installPlayModeEditBlocker } from "./js/playModeEditBlocker";
import { keepSelectionToolbarsPlacedWhileScrolling } from "./js/selectionToolbars";
import {
    isShowingOtherPagesHere,
    replayTheClickThatOpenedThisPage,
    setupBookGridView,
    setShowingOtherPages,
    showPageBeingOpened,
    updatePageLayoutIfNeeded,
} from "./js/bookGridView";
import { markPageForRemoval } from "./js/pageRemovalMark";
import {
    kPageLoadNumberAttribute,
    isLiveEditTabPage,
    tryGetWorkspaceBundleExports,
} from "./js/workspaceFrames";
import {
    getPageLoadId,
    isSnapshotStreamIdle,
    notePageContentMayHaveChanged,
    startWatchingPageForSnapshots,
} from "./js/pageSnapshot";
import {
    canRedo,
    canUndo,
    handleRedo,
    handleUndo,
    setUpPageUndo,
} from "./undo/pageUndo";
import { tableCanUndo } from "./undo/tableUndo";
import { getCkeditorsToUndo, undoCkeditorTyping } from "./undo/ckeditorChanges";
import { isInChangeLayoutMode } from "./undo/undoKeys";

function getPageId(): string {
    const page = document.querySelector(".bloom-page");
    if (!page) {
        // alert is tempting here. But possibly the browser control has not yet been added
        // to its parent, so we won't see it, and the loading code will be frozen waiting for
        // a response to the alert. Hopefully the error will show up somewhere.
        throw new Error(
            "Could not find the div.bloom-page; this often means editablePage.ts is being compiled into a bundle where it does not belong",
        );
    }
    return page.getAttribute("id")!;
}
// This notification lets the C# know that this partciular page is ready to edit.
// It is important that this does not get pulled into any other compiled bundle,
// since it will generate errors when loaded into any page that does not have a .bloom-page.
//
// The load id goes with it: once C# answers, it accepts snapshots only from this load (see
// getPageLoadId()), so the page snapshot waits for that answer before it starts.
//
// So does the navigation number C# put in the URL of a page it loads into the Edit tab (see
// EditingModel.GetUrlForCurrentPage). C# acts on the notification only when that number is the
// navigation it is waiting for. Pages loaded any other way have none: the page layout update
// loads every page of the book off-screen, and they must not be taken for the page being edited
// (BL-17089). C# answers them all the same, so everything here carries on as usual.
let pageDomLoadedAnswered: Promise<unknown> | undefined;
function tellCSharpPageDomLoaded(): Promise<unknown> {
    if (!pageDomLoadedAnswered)
        pageDomLoadedAnswered = postJson("editView/pageDomLoaded", {
            pageId: getPageId(),
            loadId: getPageLoadId(),
            // Left out of the JSON when undefined.
            navigationNumber: getNavigationNumber(),
        });
    return pageDomLoadedAnswered;
}

// The navigation number in this page's URL, if it has one (see tellCSharpPageDomLoaded). The
// parameter name matches EditingModel.kNavigationNumberUrlParam.
function getNavigationNumber(): number | undefined {
    const value = new URLSearchParams(window.location.search).get("navigation");
    return value === null ? undefined : Number(value);
}
document.addEventListener("DOMContentLoaded", () => {
    void tellCSharpPageDomLoaded();
});

// Which load of the page frame this page is, as the workspace numbered it (see numberPageLoad in
// pageFrame.ts). The page passes it back when it says it is ready to show, because the workspace
// cannot tell from the window: in One Page the frame is reused, and its window is the same object for
// the page being left and the page replacing it.
const kPageLoadNumber = Number(
    window.frameElement?.getAttribute(kPageLoadNumberAttribute),
);

// Resolves once the page looks the way it will: its pictures and the fonts it uses are in, and a
// frame has been drawn with them. Call it after the page has been set up for editing.
//
// It deliberately does not wait for the window's load event. That waits for every script, and once
// the page is set up CKEditor loads its configuration, language and plugin files one after another,
// which takes hundreds of milliseconds and changes nothing on screen. Nothing done when the page is
// shown needs CKEditor: replaying the click that opened the page waits for it separately.
function whenPageIsDrawn(): Promise<void> {
    const pictures = Array.from(
        document.querySelectorAll<HTMLImageElement>(".bloom-page img"),
    ).map((img) =>
        // A picture that cannot be shown is drawn as missing; that is how the page looks.
        img.decode().catch(() => undefined),
    );
    return Promise.all([...pictures, document.fonts.ready]).then(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
            ),
    );
}

// This allows strong typing to be done for exported functions.
// Note: although these function are exported, which I think is necessary to make this cross-iframe
// calling possible, they MUST not simply be imported. Doing so will pull this file into the importing
// bundle, which will cause errors when it is loaded into a page that does not have a .bloom-page
// and other things that are expected to be here. Rather, use code like this:
//      const exports = getEditablePageBundleExports();
//      return exports ? exports.getTheOneCanvasElementManager() : undefined;
// It is theoreically OK to import these functions to code that is only included in the page bundle,
// but I think it is unwise. It is so easy for an extra file to get imported into another bundle,
// and then it will bring this along, with disastrous results.
export interface IPageFrameExports {
    // The combined "page <SPLIT-DATA> userCss" string that a save needs, gathered without
    // disturbing the live page.
    getPageContentForSaveWhenReady(): Promise<string>;
    pageUnloading(): void;
    // Show or hide the other pages of the book around the page being edited.
    setShowingOtherPages(show: boolean): void;
    showPageBeingOpened(pageId: string): void;
    // Bring the page being edited into view and draw a red X across it, while the user confirms
    // removing it. Returns a function that takes the X away.
    markPageForRemoval(): () => void;
    // See pageSnapshot.ts.
    notePageContentMayHaveChanged(): void;
    // See pageSnapshot.ts. For the e2e suite.
    isSnapshotStreamIdle(): boolean;
    // See bloomEditing.ts. For the e2e suite.
    isLongPressAttachedTo(element: Element): boolean;
    copySelection(): void;
    cutSelection(): void;
    pasteClipboard(): void;
    makeElement(
        html: string,
        parent?: JQuery,
        resizableArgs?,
        draggableArgs?,
    ): JQuery;
    SetupElements(container: HTMLElement): void;
    attachToCkEditor(element: any): void;
    showLanguagesInTranslationGroup: typeof showLanguagesInTranslationGroup;
    setUpBoxesBuiltAfterLoad: typeof setUpBoxesBuiltAfterLoad;
    languagesShownBySetting: typeof languagesShownBySetting;

    origamiCanUndo(): boolean;
    origamiUndo(): void;

    getTheOneCanvasElementManager(): CanvasElementManager;

    ckeditorCanUndo(): boolean;
    ckeditorUndo(): boolean;
    imageOperationCanUndo(): boolean;
    imageOperationUndo(): boolean;

    // The one undo stack, which lives in this frame (undo/pageUndo.ts).
    handleUndo(): void;
    canUndo(): boolean;
    handleRedo(): void;
    canRedo(): boolean;
    tableCanUndo(): boolean;

    addRequestPageContentDelay(id: string): void;
    removeRequestPageContentDelay(id: string): void;

    e2eSetActiveCanvasElementByIndex(index: number): boolean;
    e2eSetActivePatriarchBubbleOrFirstCanvasElement(): boolean;
    e2eDeleteLastCanvasElement(): void;
    e2eDuplicateActiveCanvasElement(): void;
    e2eDeleteActiveCanvasElement(): void;
    e2eClearActiveCanvasElement(): void;
    e2eSetActiveCanvasElementBackgroundColor(
        color: string,
        opacity: number,
    ): void;
    e2eGetActiveCanvasElementStyleSummary(): {
        textColor: string;
        outerBorderColor: string;
        backgroundColors: string[];
    };
    e2eResetActiveCanvasElementCropping(): void;
    e2eCanExpandActiveCanvasElementToFillSpace(): boolean;
    e2eOverrideCanExpandToFillSpace(value: boolean): boolean;
    e2eClearCanExpandToFillSpaceOverride(): void;

    SayHello(): void;
    showGamePromptDialog: (onlyIfEmpty: boolean) => void;
    showEditRoundsDialog: () => Promise<void>;
    // See gameExitButton.ts.
    showGamesOfBook: (games: GamesOfBook) => void;
    // The bar of controls above the page calls these (see AbovePageControls.tsx).
    getPageId(): string;
    setChangeLayoutMode(on: boolean): void;
    chooseCoverLayout(
        selection: "standard" | "custom",
        keepCustomLayoutDataWhenSwitchingToStandard: boolean,
    ): Promise<void>;
    setTemplatePageLabel(text: string): void;
    changeImage(imageInfo: IImageInfo): void;
    changeImageByElement(
        imgOrImageContainer: HTMLElement,
        imageInfo: Omit<IImageInfo, "imageId">,
    ): void;
    removeImageId(imageId: string): void;
    applyAiImageEditorReplacements(
        results?: IAiImageEditorCommitResult[],
    ): IAiImageEditorApplyOutcome;
    getAiImageEditorPageMetrics(): IPageMetrics | null;
}

// This exports the functions that should be accessible from other IFrames or from C#.
// For example, workspaceBundle.getEditablePageBundleExports().pageUnloading() can be called.
import {
    getPageContentForSaveWhenReady,
    captureContentForExternalProcessing,
    pageUnloading,
    topBarButtonClick,
    copySelection,
    cutSelection,
    pasteClipboard,
    makeElement,
    SetupElements,
    attachToCkEditor,
    removeImageId,
    changeImage,
    changeImageByElement,
    imageOperationCanUndo,
    imageOperationUndo,
} from "./js/bloomEditing";
import {
    showLanguagesInTranslationGroup,
    setUpBoxesBuiltAfterLoad,
    languagesShownBySetting,
} from "./js/translationGroupLanguages";
import {
    addRequestPageContentDelay,
    removeRequestPageContentDelay,
} from "./js/pageContentDelays";
import { showGamePromptDialog } from "./toolbox/games/GameTool";
import { showEditRoundsDialog } from "./toolbox/games/EditRoundsDialog";
import { showGamesOfBook } from "./js/gameExitButton";
import type { GamesOfBook } from "./toolbox/games/gamesOfBook";
import { setChangeLayoutMode } from "./js/origami";
import { chooseCoverLayout } from "./toolbox/canvas/customXmatterPage";
import { setTemplatePageLabel } from "./js/bloomEditing";
// Called from the AI Image Editor overlay in the top window, which owns the session but
// cannot touch this page itself; see aiImageEditorPageCommands.ts and aiImageEditorOverlay.ts.
import {
    applyAiImageEditorReplacements,
    getAiImageEditorPageMetrics,
    getBookImagesWithSuggestedTargets,
} from "./aiImageEditor/aiImageEditorPageCommands";
import type {
    IAiImageEditorApplyOutcome,
    IAiImageEditorCommitResult,
} from "./aiImageEditor/aiImageEditorShared";
import type { IPageMetrics } from "./js/imageTargetResolution";
export {
    getPageContentForSaveWhenReady,
    captureContentForExternalProcessing,
    pageUnloading,
    notePageContentMayHaveChanged,
    isSnapshotStreamIdle,
    isLongPressAttachedTo,
    topBarButtonClick,
    copySelection,
    cutSelection,
    pasteClipboard,
    makeElement,
    SetupElements,
    attachToCkEditor,
    showLanguagesInTranslationGroup,
    setUpBoxesBuiltAfterLoad,
    languagesShownBySetting,
    removeImageId,
    changeImage,
    changeImageByElement,
    imageOperationCanUndo,
    imageOperationUndo,
    addRequestPageContentDelay,
    removeRequestPageContentDelay,
    getTheOneCanvasElementManager,
    showGamePromptDialog,
    getPageId,
    setChangeLayoutMode,
    chooseCoverLayout,
    setTemplatePageLabel,
    applyAiImageEditorReplacements,
    getAiImageEditorPageMetrics,
    getBookImagesWithSuggestedTargets,
};
import { origamiCanUndo, origamiUndo } from "./js/origami";
import { postJson } from "../utils/bloomApi";
export { origamiCanUndo, origamiUndo };

const styleSheets = [
    "themes/bloom-jqueryui-theme/jquery-ui-1.8.16.custom.css",
    "themes/bloom-jqueryui-theme/jquery-ui-dialog.custom.css",
    "lib/jquery.qtip.css",
    "bookEdit/css/qtipOverrides.css",
    "js/toolbar/jquery.toolbars.css",
    "bookEdit/css/origami.css",
    "bookEdit/css/origamiEditing.css",
    "bookEdit/css/tab.winclassic.css",
    "StyleEditor/StyleEditor.css",
    "bookEdit/TextBoxProperties/TextBoxProperties.css",
    "bookEdit/css/bloomDialog.css",
    "lib/long-press/longpress.css",
    "bookEdit/toolbox/talkingBook/audioRecording.css",
    "react_components/playbackOrderControls.css",
    "bookEdit/css/legacyQuizEditing.css",
];

function getTheOneCanvasElementManager(): CanvasElementManager {
    return theOneCanvasElementManager;
}

function getCanvasElementManagerForE2e(): CanvasElementManager {
    if (!theOneCanvasElementManager) {
        throw new Error("CanvasElementManager is not available.");
    }

    return theOneCanvasElementManager;
}

function getCanvasElementsForE2e(): HTMLElement[] {
    return Array.from(
        document.querySelectorAll(kCanvasElementSelector),
    ) as HTMLElement[];
}

let originalCanExpandToFillSpaceForE2e: (() => boolean) | undefined;

function e2eSetActiveCanvasElementByIndex(index: number): boolean {
    const element = getCanvasElementsForE2e()[index];
    if (!element) {
        return false;
    }

    getCanvasElementManagerForE2e().setActiveElement(element);
    return true;
}

function e2eSetActivePatriarchBubbleOrFirstCanvasElement(): boolean {
    const manager = getCanvasElementManagerForE2e();
    const patriarchBubble = manager.getPatriarchBubbleOfActiveElement?.();
    const patriarchContent = patriarchBubble?.content as
        | HTMLElement
        | undefined;
    if (patriarchContent) {
        manager.setActiveElement(patriarchContent);
        return true;
    }

    const firstCanvasElement = getCanvasElementsForE2e()[0];
    if (!firstCanvasElement) {
        return false;
    }

    manager.setActiveElement(firstCanvasElement);
    return true;
}

function e2eDeleteLastCanvasElement(): void {
    const elements = getCanvasElementsForE2e();
    const lastElement = elements[elements.length - 1];
    if (!lastElement) {
        return;
    }

    const manager = getCanvasElementManagerForE2e();
    manager.setActiveElement(lastElement);
    manager.deleteCurrentCanvasElement();
}

function e2eDuplicateActiveCanvasElement(): void {
    getCanvasElementManagerForE2e().duplicateCanvasElement();
}

function e2eDeleteActiveCanvasElement(): void {
    getCanvasElementManagerForE2e().deleteCurrentCanvasElement();
}

function e2eClearActiveCanvasElement(): void {
    getCanvasElementManagerForE2e().setActiveElement(undefined);
}

function e2eSetActiveCanvasElementBackgroundColor(
    color: string,
    opacity: number,
): void {
    getCanvasElementManagerForE2e().setBackgroundColor([color], opacity);
}

function e2eGetActiveCanvasElementStyleSummary(): {
    textColor: string;
    outerBorderColor: string;
    backgroundColors: string[];
} {
    const manager = getCanvasElementManagerForE2e();
    const textColorInfo = manager.getTextColorInformation?.();
    const bubbleSpec = manager.getSelectedItemBubbleSpec?.();

    return {
        textColor: textColorInfo?.color ?? "",
        outerBorderColor: bubbleSpec?.outerBorderColor ?? "",
        backgroundColors: bubbleSpec?.backgroundColors ?? [],
    };
}

function e2eResetActiveCanvasElementCropping(): void {
    getCanvasElementManagerForE2e().resetCropping?.();
}

function e2eCanExpandActiveCanvasElementToFillSpace(): boolean {
    return getCanvasElementManagerForE2e().canExpandToFillSpace();
}

function e2eOverrideCanExpandToFillSpace(value: boolean): boolean {
    const manager = getCanvasElementManagerForE2e();
    if (!originalCanExpandToFillSpaceForE2e) {
        originalCanExpandToFillSpaceForE2e =
            manager.canExpandToFillSpace.bind(manager);
    }

    manager.canExpandToFillSpace = () => value;
    return true;
}

function e2eClearCanExpandToFillSpaceOverride(): void {
    if (!originalCanExpandToFillSpaceForE2e) {
        return;
    }

    const manager = getCanvasElementManagerForE2e();
    manager.canExpandToFillSpace = originalCanExpandToFillSpaceForE2e;
    originalCanExpandToFillSpaceForE2e = undefined;
}

// This is using an implementation secret of a particular version of ckeditor; but it seems to
// be the only way to get at whether ckeditor thinks there is something it can undo.
// And we really NEED to get at the ckeditor undo mechanism, since ckeditor intercepts paste
// in such a way that after a paste the C# browser object answers false to CanUndo.
// Which box's typing an Undo takes back is decided in undo/ckeditorChanges.ts (getCkeditorsToUndo):
// the box typed in most recently, wherever the focus is now.
export function ckeditorCanUndo(): boolean {
    return getCkeditorsToUndo().length > 0 && typingUndoIsAvailable();
}

/** Undo typing (see undoCkeditorTyping), and say whether anything was undone. */
export function ckeditorUndo(): boolean {
    return typingUndoIsAvailable() && undoCkeditorTyping();
}

// Not in Change Layout mode, where the text cannot be edited and an Undo belongs to the layout.
function typingUndoIsAvailable(): boolean {
    return !isInChangeLayoutMode(document);
}

// The bloom-table library's undo is an entry on the one undo stack (undo/tableUndo.ts). This is
// exported on the bundle only for the e2e tests, which check that a table's history stays out of
// Undo in Change Layout mode.
export { tableCanUndo };

for (let j = 0; j < styleSheets.length; j++) {
    // This doesn't work any more because we are now loading this code as a module,
    // which means it is loaded after the document is parsed.
    // document.write(
    //     '<link rel="stylesheet" type="text/css" href="/bloom/' +
    //         styleSheets[j] +
    //         '">',
    // );
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.type = "text/css";
    link.href = "/bloom/" + styleSheets[j];
    document.head.appendChild(link);
}

// TODO: move script stuff out of book.AddJavaScriptForEditing() and into here:
//var scripts = [
//     'lib/localizationManager/localizationManager.js',
//     'lib/jquery.i18n.custom.js',

// ];

// for (var i = 0; i < scripts.length; i++) {
//     document.write('<script type="text/javascript" src="/bloom/' + scripts[i] + '"></script>');
// }

//PasteImageCredits() is called by a script tag on a <a> element in a tooltip
window["PasteImageCredits"] = () => {
    EditableDivUtils.pasteImageCredits();
};

//UnlockOriginalCredits() is called from the hint bubble on the credits page's
//generated original-copyright sentence. See BookCopyrightAndLicense.SetOriginalCopyrightNoticeHint().
window["UnlockOriginalCredits"] = () => {
    void EditableDivUtils.unlockOriginalCredits();
};

window["RelockOriginalCredits"] = () => {
    void EditableDivUtils.relockOriginalCredits();
};

$(document).ready(() => {
    localizePageUi(document.body);
    bootstrap();
    // Only the live Edit tab has the bar of controls above the page and the book's other pages; the
    // same code also loads pages off-screen to process them.
    if (isLiveEditTabPage()) {
        keepSelectionToolbarsPlacedWhileScrolling();
        // The page being left stays on screen until this one looks the way it will (see
        // switchContentPage), so the Edit tab holds steady while it changes pages.
        void Promise.all([whenPageIsDrawn(), setupBookGridView()]).then(() => {
            // Before the frame shows, so the bar's controls appear with the page, lined up with it.
            keepBarLinedUpWithPage();
            tryGetWorkspaceBundleExports()?.pageFrameIsReadyToShow(
                kPageLoadNumber,
            );
            replayTheClickThatOpenedThisPage();
            if (isShowingOtherPagesHere()) {
                tryGetWorkspaceBundleExports()?.noteAllPagesShown();
            }
            // C# can start the update only once it is editing this page, which it is not until it
            // has answered the notice that the page loaded.
            void tellCSharpPageDomLoaded().then(updatePageLayoutIfNeeded);
        });
    }
    // Step 1 of the off-screen page-capture handshake (see __bloomEditablePageReady in the
    // `declare global` block below): bootstrap()/SetupElements() has now run. That applies the
    // load-time DOM fix-ups (canvas-element layout, image sizing, etc.) — but note that some of them,
    // notably image sizing, finish ASYNCHRONOUSLY after bootstrap() returns (they fetch image info and
    // wait for images to load). Those register requestPageContent delays, and the capture step
    // (captureContentForExternalProcessing) waits for those delays to clear, so setting this flag here
    // just signals that bootstrap itself has run and it is safe to ask for the content. Harmless no-op
    // in the live editor, which never reads this flag.
    window.__bloomEditablePageReady = true;

    // The one undo stack lives in this frame and starts empty with each page load (see
    // undo/pageUndo.ts). This registers the pre-existing undo mechanisms with it and binds Ctrl+Y.
    setUpPageUndo();
    // Keys and clipboard actions don't edit a game page while it is being played.
    installPlayModeEditBlocker(window);
    // Start sending the page's content to C# (see pageSnapshot.ts), but not until C# has accepted
    // this load, or it would refuse what we send. (The notice normally went at DOMContentLoaded;
    // asking again just returns that post.)
    void tellCSharpPageDomLoaded().then(() =>
        startWatchingPageForSnapshots(getPageContentForSaveWhenReady),
    );

    // If the user clicks outside of the page thumbnail context menu, we want to close it.
    // Since it is currently a winforms menu, we do that by sending a message
    // back to c#-land. We have a similar listener in the pageThumbnailList itself.
    // Note that to receive this, the c# code must be listening on this iframe.
    // We can remove this in 5.6, or whenever we replace the winforms context menu with a react menu.
    $(window).click(() => {
        (window as any).chrome?.webview?.postMessage("browser-clicked");
    });
});

export function SayHello() {
    alert("hello from editable page frame.");
}

// Legacy global exposure: mimic old webpack window["editablePageBundle"] contract used by other iframes / C#
// NOTE: Keep this as a minimal curated surface: only expose functions intentionally callable cross-frame.
interface EditablePageBundleApi {
    captureContentForExternalProcessing: typeof captureContentForExternalProcessing;
    getPageContentForSaveWhenReady: typeof getPageContentForSaveWhenReady;
    pageUnloading: typeof pageUnloading;
    setShowingOtherPages: typeof setShowingOtherPages;
    showPageBeingOpened: typeof showPageBeingOpened;
    markPageForRemoval: typeof markPageForRemoval;
    notePageContentMayHaveChanged: typeof notePageContentMayHaveChanged;
    copySelection: typeof copySelection;
    cutSelection: typeof cutSelection;
    pasteClipboard: typeof pasteClipboard;
    topBarButtonClick: typeof topBarButtonClick;
    makeElement: typeof makeElement;
    SetupElements: typeof SetupElements;
    attachToCkEditor: typeof attachToCkEditor;
    showLanguagesInTranslationGroup: typeof showLanguagesInTranslationGroup;
    setUpBoxesBuiltAfterLoad: typeof setUpBoxesBuiltAfterLoad;
    languagesShownBySetting: typeof languagesShownBySetting;
    removeImageId: typeof removeImageId;
    changeImage: typeof changeImage;
    changeImageByElement: typeof changeImageByElement;
    imageOperationCanUndo: typeof imageOperationCanUndo;
    imageOperationUndo: typeof imageOperationUndo;
    origamiCanUndo: typeof origamiCanUndo;
    origamiUndo: typeof origamiUndo;
    getTheOneCanvasElementManager: typeof getTheOneCanvasElementManager;
    ckeditorCanUndo: typeof ckeditorCanUndo;
    ckeditorUndo: typeof ckeditorUndo;
    handleUndo: typeof handleUndo;
    canUndo: typeof canUndo;
    handleRedo: typeof handleRedo;
    canRedo: typeof canRedo;
    tableCanUndo: typeof tableCanUndo;
    addRequestPageContentDelay: typeof addRequestPageContentDelay;
    removeRequestPageContentDelay: typeof removeRequestPageContentDelay;
    e2eSetActiveCanvasElementByIndex: typeof e2eSetActiveCanvasElementByIndex;
    e2eSetActivePatriarchBubbleOrFirstCanvasElement: typeof e2eSetActivePatriarchBubbleOrFirstCanvasElement;
    e2eDeleteLastCanvasElement: typeof e2eDeleteLastCanvasElement;
    e2eDuplicateActiveCanvasElement: typeof e2eDuplicateActiveCanvasElement;
    e2eDeleteActiveCanvasElement: typeof e2eDeleteActiveCanvasElement;
    e2eClearActiveCanvasElement: typeof e2eClearActiveCanvasElement;
    e2eSetActiveCanvasElementBackgroundColor: typeof e2eSetActiveCanvasElementBackgroundColor;
    e2eGetActiveCanvasElementStyleSummary: typeof e2eGetActiveCanvasElementStyleSummary;
    e2eResetActiveCanvasElementCropping: typeof e2eResetActiveCanvasElementCropping;
    e2eCanExpandActiveCanvasElementToFillSpace: typeof e2eCanExpandActiveCanvasElementToFillSpace;
    e2eOverrideCanExpandToFillSpace: typeof e2eOverrideCanExpandToFillSpace;
    e2eClearCanExpandToFillSpaceOverride: typeof e2eClearCanExpandToFillSpaceOverride;
    isSnapshotStreamIdle: typeof isSnapshotStreamIdle;
    isLongPressAttachedTo: typeof isLongPressAttachedTo;
    SayHello: typeof SayHello;
    showGamePromptDialog: typeof showGamePromptDialog;
    showEditRoundsDialog: typeof showEditRoundsDialog;
    showGamesOfBook: typeof showGamesOfBook;
    getPageId: typeof getPageId;
    setChangeLayoutMode: typeof setChangeLayoutMode;
    chooseCoverLayout: typeof chooseCoverLayout;
    setTemplatePageLabel: typeof setTemplatePageLabel;
    applyAiImageEditorReplacements: typeof applyAiImageEditorReplacements;
    getAiImageEditorPageMetrics: typeof getAiImageEditorPageMetrics;
    getBookImagesWithSuggestedTargets: typeof getBookImagesWithSuggestedTargets;
}

declare global {
    interface Window {
        editablePageBundle: EditablePageBundleApi;
        // ── Off-screen page-capture handshake (C# BookProcessor ⇆ this bundle) ──────────────────
        // The "process-book" feature (external/process-book API, used by BloomBridge to run
        // finished books through Bloom's browser-only page fix-ups) re-saves every page of a book
        // WITHOUT opening the live editor. For each page, C# loads it into an off-screen WebView2
        // and runs this three-step handshake against the two globals below:
        //
        //   1. C# polls window.__bloomEditablePageReady until it is true. We set it (once, in
        //      $(document).ready below) the moment bootstrap()/SetupElements() returns. That kicks off
        //      the load-time DOM fix-ups (canvas-element layout, image sizing, ...); some of them finish
        //      asynchronously, which is exactly why step 2 still has to wait for in-flight work to settle.
        //   2. C# calls editablePageBundle.captureContentForExternalProcessing() (defined in
        //      bloomEditing.ts). That waits for any in-flight async DOM work to settle, then stashes
        //      the finished page onto window.__bloomExternalPageContent.
        //   3. C# polls window.__bloomExternalPageContent until it is non-empty and reads it back.
        //
        // Why globals + polling, rather than posting to the editView/pageSnapshot API the way the
        // live editor does:
        //   - That API feeds the live EditingModel; reusing it off-screen would corrupt the real
        //     editor's state. We want the same page-cleanup output, delivered out-of-band.
        //   - C#'s JS runner on this path (RunJavascriptWithStringResult_Sync_Dangerous) is
        //     synchronous, so it can't directly await the capture function's internal async settle.
        //     A plain window field it can poll is the simplest bridge.
        // This looks fragile (two magic globals) but is well-contained: exactly one writer (the
        // capture fn) and one reader (BookProcessor). An off-screen browser loads several pages in
        // turn, so before each navigation BookProcessor clears these globals on the outgoing page;
        // otherwise it could read the previous page's values before the new document replaces it.
        //
        // Step 1's flag: set in $(document).ready below; read in BookProcessor.ProcessOnePage.
        __bloomEditablePageReady?: boolean;
        // Step 2/3's mailbox: the combined "page<SPLIT-DATA>userCss" string, or "ERROR: <message>".
        __bloomExternalPageContent?: string;
    }
}

window.editablePageBundle = {
    captureContentForExternalProcessing,
    getPageContentForSaveWhenReady,
    pageUnloading,
    setShowingOtherPages,
    showPageBeingOpened,
    markPageForRemoval,
    notePageContentMayHaveChanged,
    copySelection,
    cutSelection,
    pasteClipboard,
    topBarButtonClick,
    makeElement,
    SetupElements,
    attachToCkEditor,
    showLanguagesInTranslationGroup,
    setUpBoxesBuiltAfterLoad,
    languagesShownBySetting,
    removeImageId,
    changeImage,
    changeImageByElement,
    imageOperationCanUndo: imageOperationCanUndo,
    imageOperationUndo: imageOperationUndo,
    origamiCanUndo,
    origamiUndo,
    getTheOneCanvasElementManager,
    ckeditorCanUndo,
    ckeditorUndo,
    handleUndo,
    canUndo,
    handleRedo,
    canRedo,
    tableCanUndo,
    addRequestPageContentDelay,
    removeRequestPageContentDelay,
    e2eSetActiveCanvasElementByIndex,
    e2eSetActivePatriarchBubbleOrFirstCanvasElement,
    e2eDeleteLastCanvasElement,
    e2eDuplicateActiveCanvasElement,
    e2eDeleteActiveCanvasElement,
    e2eClearActiveCanvasElement,
    e2eSetActiveCanvasElementBackgroundColor,
    e2eGetActiveCanvasElementStyleSummary,
    e2eResetActiveCanvasElementCropping,
    e2eCanExpandActiveCanvasElementToFillSpace,
    e2eOverrideCanExpandToFillSpace,
    e2eClearCanExpandToFillSpaceOverride,
    isSnapshotStreamIdle,
    isLongPressAttachedTo,
    SayHello,
    showEditRoundsDialog,
    showGamesOfBook,
    showGamePromptDialog,
    getPageId,
    setChangeLayoutMode,
    chooseCoverLayout,
    setTemplatePageLabel,
    applyAiImageEditorReplacements,
    getAiImageEditorPageMetrics,
    getBookImagesWithSuggestedTargets,
};
