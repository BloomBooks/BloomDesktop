import { css } from "@emotion/react";
import * as React from "react";
import { BloomSwitch } from "../../react_components/BloomSwitch";
import {
    kBloomPurple,
    kDarkestBackground,
    lightTheme,
} from "../../bloomMaterialUITheme";
import { CustomPageLayoutMenu } from "../toolbox/canvas/customPageLayoutMenu";
import {
    DragActivityTabControl,
    EditAndPlayTabs,
    kIdForDragActivityTabControl,
} from "../toolbox/games/DragActivityTabControl";
import { makeListeners } from "../../utils/listeners";
import { cleanTemplatePageLabel } from "./templatePageLabel";
import { setToolboxEnabled, useEditingDisabled } from "../workspaceRoot";
import {
    getEditablePageBundleExports,
    getToolboxBundleExports,
} from "./workspaceFrames";
import {
    playBookFromPage,
    stopPlayingBook,
    useIsPlayingBook,
} from "./bookPlayer";
import { playTabIndex } from "../toolbox/games/GameInfo";
import type { IPageFrameExports } from "../editablePage";
import { getCanvasElementManager } from "../toolbox/canvas/canvasElementPageBridge";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

// The bar of controls the Edit tab shows above the page being edited: the Change Layout switch, a
// cover's Standard/Custom layout menu, a game page's tabs (Start, Correct, Wrong, Play), and, in a
// template book, the page's label, which the template's author can rename. It is
// part of the workspace (EditTabPane), directly above the page frame, so nothing in the page can
// scroll under it, and the page frame's window is exactly the part of the page a person can see.
//
// The page decides what the bar shows, and tells it where the page's edges are, so that the
// controls line up with them (pageEdgesForBar.ts). Its code reaches this module through the
// workspace exports (getWorkspaceBundleExports().updateAbovePageControls and
// showTemplatePageLabel), never by importing it, because the state must be the one copy in the
// workspace's window. The state is data only. What the controls do,
// they ask of the page through the page frame's exports (see runPageCommand), so nothing the bar
// holds belongs to a page that has gone. The workspace starts the bar afresh, for the page it is
// about to load, each time it loads one (prepareForPageLoad in workspaceRoot.ts).

export interface IAbovePageControlsState {
    // The page the controls are for, which commands go to (see runPageCommand). Undefined when the
    // page frame is not showing a page of the book.
    pageId?: string;
    isCanvasGamePage: boolean;
    activeGameTab: number;
    // While image descriptions show, a game's Play tab is not available (see the note above
    // isGamePageInPlay in GameTool.tsx) and the Change Layout switch is hidden.
    imageDescriptionsShowing: boolean;
    showChangeLayoutModeToggle: boolean;
    isChangeLayoutMode: boolean;
    showPageLayoutMenu: boolean;
    isCustomPageLayout: boolean;
    disableCustomPage?: boolean;
    // A page of a template book has a label that its author can rename, which the page keeps
    // (div.pageLabel).
    templatePageLabel?: string;
    // How far the page being edited is from the left and from the right edge of the page frame,
    // in pixels, so that the controls can line up with the page's edges. Undefined until the page
    // has been laid out, and the controls are hidden until then. The page sets both together.
    pageLeftGap?: number;
    pageRightGap?: number;
    // Where the page is in its frame, up and down, for the player that covers it (bookPlayer.tsx).
    pageTop?: number;
    pageHeight?: number;
    // Play shows the page in bloom-player, with the rest of the book (bookPlayer.tsx).
    playsWithRestOfBook?: boolean;
}

const defaultState: IAbovePageControlsState = {
    isCanvasGamePage: false,
    activeGameTab: 0,
    imageDescriptionsShowing: false,
    showChangeLayoutModeToggle: false,
    isChangeLayoutMode: false,
    showPageLayoutMenu: false,
    isCustomPageLayout: false,
};

let currentState: IAbovePageControlsState = defaultState;
const stateListeners = makeListeners();

// How tall the bar is, in pixels, when its controls fit on one line. It is that tall even when it
// has no controls, so that the page frame keeps its height, and the page doesn't jump, from one
// page to the next. Only when the bar is so short of room that its controls' text wraps does it
// grow taller, so that the page frame below does not cover their second line. The Change Layout
// switch, with its click area, is 37px tall, so a lower minimum would leave the bar taller on pages
// that have the switch than on pages that don't.
const kBarMinHeight = 37;

// The state lives in the workspace's window. A copy of this module bundled into the page frame or
// the toolbox has a state of its own, which no bar shows, so a call there would silently do
// nothing.
function throwUnlessInWorkspace(): void {
    if (window !== window.top) {
        throw new Error(
            "The controls above the page belong to the workspace. Call this through getWorkspaceBundleExports().",
        );
    }
}

function setState(state: IAbovePageControlsState): void {
    // The toolbox is hidden in Change Layout mode (BL-16069), so it follows the bar's record of
    // the mode, however that changes: the switch, or the bar being set up for the next page.
    if (state.isChangeLayoutMode !== currentState.isChangeLayoutMode) {
        setToolboxEnabled(!state.isChangeLayoutMode);
    }
    currentState = state;
    stateListeners.notify();
}

/** Change some of what the bar above the page shows, leaving the rest as it is. */
export function updateAbovePageControls(
    stateUpdate: Partial<IAbovePageControlsState>,
): void {
    throwUnlessInWorkspace();
    // Leaving the state object as it is when nothing changes saves the bar from drawing itself again.
    if (
        Object.entries(stateUpdate).every(([key, value]) =>
            Object.is(
                currentState[key as keyof IAbovePageControlsState],
                value,
            ),
        )
    ) {
        return;
    }
    setState({ ...currentState, ...stateUpdate });
}

/**
 * Take every control out of the bar above the page, which is now for the page with this id (or
 * for no page).
 */
export function resetAbovePageControls(pageId: string | undefined): void {
    throwUnlessInWorkspace();
    setState({ ...defaultState, pageId });
}

/**
 * Show the label of a page of a template book in the bar, in the user's language when the label
 * has a translation. The box appears once the translation has been looked up, so the label never
 * changes from English into it.
 * @param l10nKey the label's data-i18n key, when it has one
 * @param english the label in English
 */
export function showTemplatePageLabel(
    l10nKey: string | undefined,
    english: string,
): void {
    throwUnlessInWorkspace();
    if (!l10nKey) {
        updateAbovePageControls({ templatePageLabel: english });
        return;
    }
    const pageId = currentState.pageId;
    theOneLocalizationManager
        .asyncGetText(l10nKey, english, undefined)
        .done((label: string) => {
            // The bar may have moved on to another page while the translation was looked up.
            if (currentState.pageId === pageId) {
                updateAbovePageControls({ templatePageLabel: label });
            }
        });
}

// Do what a control asks of the page. A control's click first stops anything the toolbox's tool is
// playing on the page (a Motion preview, which hides the page, or Talking Book playback): what
// the control does should be seen, not played over. The command reaches the page only if the page
// frame is still showing the page the controls are for, so a click as one page gives way to the
// next cannot change the wrong page.
function runPageCommand(command: (page: IPageFrameExports) => unknown): void {
    getToolboxBundleExports()?.stopToolPlayback();
    const page = getEditablePageBundleExports();
    if (
        !page ||
        currentState.pageId === undefined ||
        page.getPageId() !== currentState.pageId
    ) {
        return;
    }
    command(page);
}

// The game tabs ask the Game tool, in the toolbox, to show the page in another state of the game.
function chooseGameTab(tab: number): void {
    if (tab === playTabIndex && currentState.playsWithRestOfBook) {
        playInPlayer();
        return;
    }
    stopPlayingBook();
    runPageCommand(() => {
        getToolboxBundleExports()?.setActiveDragActivityTab(tab);
        getCanvasElementManager()?.setActiveElement(undefined);
    });
}

function playInPlayer(): void {
    runPageCommand(() => {
        getCanvasElementManager()?.setActiveElement(undefined);
        playBookFromPage(currentState.pageId!);
    });
}

export function useAbovePageControlsState(): IAbovePageControlsState {
    return React.useSyncExternalStore(
        stateListeners.listen,
        () => currentState,
    );
}

// The space between the controls and the edge of the bar, in pixels, at the least.
const kMinGap = 8;

// The space between an edge of the bar and the controls, as wide as the space between that edge of
// the page frame and the page, so that the controls line up with the page. Where the controls need
// more room than the page's width, the spaces give it up, all of it before the controls shrink, so
// the controls reach past the page's edges.
const PageEdgeSpace: React.FunctionComponent<{ gap: number | undefined }> = (
    props,
) => (
    <div
        css={css`
            flex-grow: 0;
            flex-shrink: 1000;
            min-width: ${kMinGap}px;
        `}
        // A style, not css: the gap changes as the window is resized or zoomed, and each css value
        // would add a rule to the document's stylesheet that stays for good.
        style={{ flexBasis: Math.max(props.gap ?? 0, kMinGap) }}
    />
);

/** The bar of controls above the page frame, as wide as the frame. */
export const AbovePageControls: React.FunctionComponent = () => {
    const state = useAbovePageControlsState();
    return (
        <div
            className="above-page-controls"
            css={css`
                flex: none;
                min-height: ${kBarMinHeight}px;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                background-color: ${kDarkestBackground};
                // EditTabPane's #left, which holds the bar, has no font size (it closes the gaps
                // between its inline-block columns), so text that inherits it is invisible and an
                // input cannot be typed in. This is the size the root window's theme gives text.
                font-size: ${lightTheme.typography.fontSize}px;
                line-height: normal;
            `}
        >
            <PageEdgeSpace gap={state.pageLeftGap} />
            <div
                css={css`
                    flex: 1 1 auto;
                    min-width: 0;
                    display: flex;
                    align-items: center;
                    // Until the page has been laid out there is nothing to line the controls up
                    // with, and they would jump when it is. (The page reports both gaps at once.)
                    visibility: ${state.pageLeftGap === undefined
                        ? "hidden"
                        : "visible"};
                `}
            >
                <AbovePageControlsContent state={state} />
            </div>
            <PageEdgeSpace gap={state.pageRightGap} />
        </div>
    );
};

// The narrowest the template page's label box gets, and the space between it and the controls
// to its right.
const kTemplatePageLabelMinWidth = 60;
const kTemplatePageLabelGap = 12;

// The controls the bar shows for the page.
const AbovePageControlsContent: React.FunctionComponent<{
    state: IAbovePageControlsState;
}> = (props) => {
    const state = props.state;
    const isPlayingBook = useIsPlayingBook();
    return (
        <>
            {state.templatePageLabel !== undefined && (
                <TemplatePageLabel text={state.templatePageLabel} />
            )}
            {state.isCanvasGamePage ? (
                <div
                    id={kIdForDragActivityTabControl}
                    css={css`
                        flex: 1 1 auto;
                        min-width: 0;
                        display: flex;
                        align-items: center;
                    `}
                >
                    <DragActivityTabControl
                        activeTab={
                            isPlayingBook ? playTabIndex : state.activeGameTab
                        }
                        isPlayDisabled={state.imageDescriptionsShowing}
                        onTabChosen={chooseGameTab}
                    />
                </div>
            ) : (
                <div
                    css={css`
                        margin-left: auto;
                        // These controls keep their width, each on one line, and the template
                        // page's label gives way when the bar is short of room. Only once the
                        // label is down to its minimum do they get narrower, and their text
                        // wraps: ugly, but it keeps them in the bar, where they can be clicked.
                        flex-shrink: 0;
                        max-width: ${state.templatePageLabel === undefined
                            ? "100%"
                            : `calc(100% - ${
                                  kTemplatePageLabelMinWidth +
                                  kTemplatePageLabelGap
                              }px)`};
                        display: flex;
                        align-items: center;
                        gap: 12px;
                    `}
                >
                    {state.showChangeLayoutModeToggle &&
                        !isPlayingBook &&
                        !state.imageDescriptionsShowing && (
                            // The class lets tests find the switch; BloomSwitch puts a class it is given
                            // on two of its elements.
                            <div className="change-layout-mode-toggle">
                                <BloomSwitch
                                    id="changeLayoutToggle"
                                    english="Change Layout"
                                    l10nKey="EditTab.CustomPage.ChangeLayout"
                                    checked={state.isChangeLayoutMode}
                                    onChange={(_event, on) =>
                                        runPageCommand((page) => {
                                            page.setChangeLayoutMode(on);
                                            updateAbovePageControls({
                                                isChangeLayoutMode: on,
                                            });
                                        })
                                    }
                                    css={css`
                                        margin-right: 3px;
                                        color: ${kBloomPurple};
                                        .MuiSwitch-thumb {
                                            background-color: ${kBloomPurple} !important;
                                        }
                                        .MuiSwitch-track {
                                            background-color: ${kBloomPurple} !important;
                                        }
                                    `}
                                />
                            </div>
                        )}
                    {state.showPageLayoutMenu && (
                        <CustomPageLayoutMenu
                            isCustom={state.isCustomPageLayout}
                            disableCustomPage={state.disableCustomPage}
                            setCustom={(selection, keep) =>
                                runPageCommand((page) =>
                                    page.chooseCoverLayout(selection, keep),
                                )
                            }
                        />
                    )}
                    {/* Last, so that they stay in their place when Play hides the others. */}
                    {state.playsWithRestOfBook && (
                        <EditAndPlayTabs
                            isPlaying={isPlayingBook}
                            isPlayDisabled={
                                state.imageDescriptionsShowing ||
                                state.isChangeLayoutMode
                            }
                            onEdit={stopPlayingBook}
                            onPlay={playInPlayer}
                        />
                    )}
                </div>
            )}
        </>
    );
};

// The label of a page of a template book, which the template's author can type over.
const TemplatePageLabel: React.FunctionComponent<{
    text: string;
}> = (props) => {
    const editingDisabled = useEditingDisabled();
    return (
        <input
            className="template-page-label"
            value={props.text}
            disabled={editingDisabled}
            // Every change goes into the page at once, as typing in a text box does, so that the
            // page has it whenever Bloom saves the page, however the author leaves it. Both the
            // page and the box keep the text less the characters a label may not have.
            onChange={(event) => {
                const typed = event.target.value;
                const kept = cleanTemplatePageLabel(typed);
                runPageCommand((page) => {
                    page.setTemplatePageLabel(typed);
                    if (kept !== typed) {
                        // Put the kept text in the box ourselves, with the caret after what is
                        // left of the text that was before it. React then finds the box already
                        // holds the text it draws, so it leaves the caret alone.
                        const caret =
                            event.target.selectionStart ?? typed.length;
                        const at = cleanTemplatePageLabel(
                            typed.slice(0, caret),
                        ).length;
                        event.target.value = kept;
                        event.target.setSelectionRange(at, at);
                    }
                    updateAbovePageControls({ templatePageLabel: kept });
                });
            }}
            css={css`
                // As wide as its text, up to a point, so that it takes no room it doesn't need;
                // when the bar is short of room it narrows, and the text scrolls inside it. (It
                // keeps the default flex-shrink, and the controls beside it have none, so it is
                // the label that narrows.)
                field-sizing: content;
                // so that the minimum width is the whole box, as the controls beside it assume
                box-sizing: border-box;
                min-width: ${kTemplatePageLabelMinWidth}px;
                max-width: 300px;
                margin-right: ${kTemplatePageLabelGap}px;
                padding: 1px 4px;
                // an input does not take the font of the bar by itself
                font: inherit;
                color: ${kBloomPurple};
                background-color: transparent;
                border: 1px solid transparent;
                border-radius: 2px;
                outline: none;
                &:hover {
                    border-color: ${kBloomPurple};
                }
                &:focus {
                    border-color: ${kBloomPurple};
                    color: white;
                }
            `}
        />
    );
};
