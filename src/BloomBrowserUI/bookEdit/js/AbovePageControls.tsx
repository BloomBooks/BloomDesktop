import { css } from "@emotion/react";
import * as React from "react";
import { BloomSwitch } from "../../react_components/BloomSwitch";
import { kBloomPurple, kDarkestBackground } from "../../bloomMaterialUITheme";
import { CustomPageLayoutMenu } from "../toolbox/canvas/customPageLayoutMenu";
import {
    DragActivityTabControl,
    kIdForDragActivityTabControl,
} from "../toolbox/games/DragActivityTabControl";
import { abovePageControlTypography } from "./abovePageControlStyles";
import { makeListeners } from "../../utils/listeners";
import { cleanTemplatePageLabel } from "./templatePageLabel";
import { useEditingDisabled } from "../workspaceRoot";
import {
    getEditablePageBundleExports,
    getToolboxBundleExports,
} from "./workspaceFrames";
import type { IPageFrameExports } from "../editablePage";
import { getCanvasElementManager } from "../toolbox/canvas/canvasElementPageBridge";

// The bar of controls the Edit tab shows above the page being edited: the Change Layout switch, a
// cover's Standard/Custom layout menu, a game page's tabs (Start, Correct, Wrong, Play), and, in a
// template book, the page's label, which the template's author can rename. It is
// part of the workspace (EditTabPane), directly above the page frame, so nothing in the page can
// scroll under it, and the page frame's window is exactly the part of the page a person can see.
//
// The page decides what the bar shows. Its code reaches this module through the workspace exports
// (getWorkspaceBundleExports().updateAbovePageControls), never by importing it, because the state
// must be the one copy in the workspace's window. The state is data only. What the controls do,
// they ask of the page through the page frame's exports (see runPageCommand), so nothing the bar
// holds belongs to a page that has gone. The workspace starts the bar afresh, for the page it is
// about to load, each time it loads one (prepareForPageLoad in workspaceRoot.ts).

export interface IAbovePageControlsState {
    // The page the controls are for, which commands go to (see runPageCommand). Undefined when the
    // page frame is not showing a page of the book.
    pageId?: string;
    isDragGamePage: boolean;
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
}

const defaultState: IAbovePageControlsState = {
    isDragGamePage: false,
    activeGameTab: 0,
    imageDescriptionsShowing: false,
    showChangeLayoutModeToggle: false,
    isChangeLayoutMode: false,
    showPageLayoutMenu: false,
    isCustomPageLayout: false,
};

let currentState: IAbovePageControlsState = defaultState;
const stateListeners = makeListeners();

// How tall the bar is, in pixels. It is there even when it has no controls, so that the page frame
// keeps its height, and the page doesn't jump, from one page to the next.
const kBarHeight = 36;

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

// Do what a control asks of the page. A control's click ends a Motion preview first: the page is
// hidden while one plays, and what the control does should be seen, not played over. The command
// reaches the page only if the page frame is still showing the page the controls are for, so a
// click as one page gives way to the next cannot change the wrong page.
function runPageCommand(command: (page: IPageFrameExports) => unknown): void {
    getToolboxBundleExports()?.stopMotionPreview();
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
    runPageCommand(() => {
        getToolboxBundleExports()?.setActiveDragActivityTab(tab);
        getCanvasElementManager()?.setActiveElement(undefined);
    });
}

function useAbovePageControlsState(): IAbovePageControlsState {
    return React.useSyncExternalStore(
        stateListeners.listen,
        () => currentState,
    );
}

/** The bar of controls above the page frame, as wide as the frame. */
export const AbovePageControls: React.FunctionComponent = () => {
    const state = useAbovePageControlsState();
    return (
        <div
            className="above-page-controls"
            css={css`
                flex: none;
                height: ${kBarHeight}px;
                padding: 0 16px;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                background-color: ${kDarkestBackground};
            `}
        >
            {state.templatePageLabel !== undefined && (
                <TemplatePageLabel text={state.templatePageLabel} />
            )}
            {state.isDragGamePage ? (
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
                        activeTab={state.activeGameTab}
                        isPlayDisabled={state.imageDescriptionsShowing}
                        onTabChosen={chooseGameTab}
                    />
                </div>
            ) : (
                <div
                    css={css`
                        margin-left: auto;
                        display: flex;
                        align-items: center;
                        gap: 12px;
                    `}
                >
                    {state.showChangeLayoutModeToggle &&
                        !state.imageDescriptionsShowing && (
                            // The class lets tests find the switch; BloomSwitch puts a class it is given
                            // on two of its elements.
                            <div className="change-layout-mode-toggle">
                                <BloomSwitch
                                    id="changeLayoutToggle"
                                    english="Change Layout"
                                    l10nKey="EditTab.CustomPage.ChangeLayout"
                                    checked={state.isChangeLayoutMode}
                                    onChange={() =>
                                        runPageCommand((page) =>
                                            page.toggleChangeLayoutMode(),
                                        )
                                    }
                                    css={[
                                        abovePageControlTypography,
                                        css`
                                            margin-right: 3px;
                                            color: ${kBloomPurple};
                                            .MuiSwitch-thumb {
                                                background-color: ${kBloomPurple} !important;
                                            }
                                            .MuiSwitch-track {
                                                background-color: ${kBloomPurple} !important;
                                            }
                                        `,
                                    ]}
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
                </div>
            )}
        </div>
    );
};

// The label of a page of a template book, which the template's author can type over. The page gets
// the new label when the box loses the focus or Enter is pressed.
const TemplatePageLabel: React.FunctionComponent<{
    text: string;
}> = (props) => {
    const editingDisabled = useEditingDisabled();
    // The box keeps its own copy of the text, so typing is never held up waiting for the page to
    // report back. It follows the page when the page changes the label itself (localizing it, for
    // one).
    const [text, setText] = React.useState(props.text);
    const [textFromPage, setTextFromPage] = React.useState(props.text);
    if (props.text !== textFromPage) {
        setTextFromPage(props.text);
        setText(props.text);
    }
    // When the page drops a character just typed, React writing the shorter text puts the caret at
    // the end; this is where it belongs instead, until the effect below puts it there. It is a new
    // object each time, so that the box draws itself again (and the effect runs) even when the
    // text the page kept is the text the box already had.
    const input = React.useRef<HTMLInputElement>(null);
    const [caretAfterDrop, setCaretAfterDrop] = React.useState<{
        at: number;
    }>();
    // An effect because the caret can only be placed once React has written the new text into the
    // input, which happens after the change handler.
    React.useLayoutEffect(() => {
        if (caretAfterDrop) {
            input.current?.setSelectionRange(
                caretAfterDrop.at,
                caretAfterDrop.at,
            );
        }
    }, [caretAfterDrop]);
    return (
        <input
            ref={input}
            className="template-page-label"
            value={text}
            disabled={editingDisabled}
            // Every change goes into the page at once, as typing in a text box does, so that the
            // page has it whenever Bloom saves the page, however the author leaves it. The page
            // keeps the label less the characters a label may not have, and the box shows that.
            onChange={(event) => {
                const typed = event.target.value;
                const caret = event.target.selectionStart ?? typed.length;
                runPageCommand((page) => {
                    const kept = page.setTemplatePageLabel(typed);
                    setText(kept);
                    if (kept !== typed) {
                        // The caret stays after what is left of the text that was before it.
                        setCaretAfterDrop({
                            at: cleanTemplatePageLabel(typed.slice(0, caret))
                                .length,
                        });
                    }
                });
            }}
            onKeyDown={(event) => {
                // Enter finishes the label, unless an input method is using it to pick a
                // character.
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.currentTarget.blur();
                }
            }}
            css={[
                abovePageControlTypography,
                css`
                    flex: 0 1 300px;
                    min-width: 60px;
                    margin-right: 12px;
                    padding: 1px 4px;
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
                `,
            ]}
        />
    );
};
