import { css } from "@emotion/react";
import * as React from "react";
import { useL10n } from "../../react_components/l10nHooks";
import {
    kBloomPurple,
    kDarkestBackground,
    kPanelBackground,
} from "../../bloomMaterialUITheme";
import { CustomPageLayoutMenu } from "../toolbox/canvas/customPageLayoutMenu";
import {
    DragActivityTabControl,
    kIdForDragActivityTabControl,
} from "../toolbox/games/DragActivityTabControl";
import { abovePageControlTypography } from "./abovePageControlStyles";

// The bar of controls the Edit tab shows above the page being edited: the Change Layout switch, a
// cover's Standard/Custom layout menu, a game page's tabs (Start, Correct, Wrong, Play), and, in a
// template book, the page's label, which the template's author can rename. It is
// part of the workspace (EditTabPane), directly above the page frame, so nothing in the page can
// scroll under it, and the page frame's window is exactly the part of the page a person can see.
//
// The page decides what the bar shows. Its code reaches this module through the workspace exports
// (getWorkspaceBundleExports().updateAbovePageControls), never by importing it, because the state
// must be the one copy in the workspace's window. The functions in the state, such as
// onChangeLayoutModeToggle, belong to the page frame; the frames share an origin, so the bar can
// call them. They must not outlive their page, so the page resets the bar as it unloads
// (pageUnloading in bloomEditing.ts) and again as the next one loads.

export interface IAbovePageControlsState {
    isDragGamePage: boolean;
    activeGameTab: number;
    // While image descriptions show, a game's Play tab is not available (see the note above
    // isGamePageInPlay in GameTool.tsx) and the Change Layout switch is hidden.
    imageDescriptionsShowing: boolean;
    showChangeLayoutModeToggle: boolean;
    isChangeLayoutMode: boolean;
    onChangeLayoutModeToggle?: () => void;
    showPageLayoutMenu: boolean;
    isCustomPageLayout: boolean;
    disableCustomPage?: boolean;
    onSetCustom?: (
        value: "standard" | "custom",
        keepCustomLayoutDataWhenSwitchingToStandard: boolean,
    ) => void;
    // A page of a template book has a label that its author can rename. The page keeps the label
    // (div.pageLabel); setText changes it there.
    templatePageLabel?: { text: string; setText: (text: string) => void };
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
const stateListeners = new Set<() => void>();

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
    stateListeners.forEach((listener) => listener());
}

/** Change some of what the bar above the page shows, leaving the rest as it is. */
export function updateAbovePageControls(
    stateUpdate: Partial<IAbovePageControlsState>,
): void {
    throwUnlessInWorkspace();
    setState({ ...currentState, ...stateUpdate });
}

/** Take every control out of the bar above the page, and forget the page's functions. */
export function resetAbovePageControls(): void {
    throwUnlessInWorkspace();
    setState(defaultState);
}

function useAbovePageControlsState(): IAbovePageControlsState {
    return React.useSyncExternalStore(
        (listener) => {
            stateListeners.add(listener);
            return () => stateListeners.delete(listener);
        },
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
            {state.templatePageLabel && (
                <TemplatePageLabel
                    text={state.templatePageLabel.text}
                    setText={state.templatePageLabel.setText}
                />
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
                            <ChangeLayoutModeToggle
                                isChecked={state.isChangeLayoutMode}
                                onChange={state.onChangeLayoutModeToggle}
                            />
                        )}
                    {state.showPageLayoutMenu && state.onSetCustom && (
                        <CustomPageLayoutMenu
                            isCustom={state.isCustomPageLayout}
                            disableCustomPage={state.disableCustomPage}
                            setCustom={state.onSetCustom}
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
    setText: (text: string) => void;
}> = (props) => {
    const [text, setText] = React.useState(props.text);
    const [textFromPage, setTextFromPage] = React.useState(props.text);
    // The page can change the label too (localizing it, or cleaning up what was typed).
    if (props.text !== textFromPage) {
        setTextFromPage(props.text);
        setText(props.text);
    }
    const commit = () => {
        if (text !== props.text) {
            props.setText(text);
        }
    };
    return (
        <input
            className="template-page-label"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
                if (event.key === "Enter") {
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

const kSwitchWidth = 60;
const kSwitchBorder = 2;

// The switch is a hidden checkbox with a label drawn as a sliding track and knob (originally from
// proto.io). Clicking the label toggles the checkbox.
const ChangeLayoutModeToggle: React.FunctionComponent<{
    isChecked: boolean;
    onChange?: () => void;
}> = (props) => {
    const label = useL10n("Change Layout", "EditTab.CustomPage.ChangeLayout");

    return (
        <div
            className="change-layout-mode-toggle"
            css={[
                abovePageControlTypography,
                css`
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    cursor: pointer;
                    margin-right: 19px;
                    color: ${kBloomPurple};
                `,
            ]}
        >
            <div>{label}</div>
            <div
                css={css`
                    display: inline-block;
                    position: relative;
                    width: ${kSwitchWidth}px;
                    user-select: none;
                `}
            >
                <input
                    type="checkbox"
                    name="onoffswitch"
                    id="changeLayoutToggle"
                    css={css`
                        display: none;
                        &:checked + label {
                            background-color: ${kBloomPurple};
                            transition: background-color 0.4s ease-in-out 0s;
                            .switch-track {
                                margin-left: 0;
                            }
                            .switch-knob {
                                right: 1px;
                                background-color: ${kPanelBackground};
                            }
                        }
                    `}
                    checked={props.isChecked}
                    onChange={() => props.onChange?.()}
                />
                <label
                    htmlFor="changeLayoutToggle"
                    css={css`
                        display: block;
                        overflow: hidden;
                        cursor: pointer;
                        height: 17px;
                        border: ${kSwitchBorder}px solid ${kBloomPurple};
                        border-radius: 10px;
                    `}
                >
                    <span
                        className="switch-track"
                        css={css`
                            display: block;
                            width: 200%;
                            margin-left: -100%;
                            transition: margin 0.3s ease-in-out 0s;
                            &::before,
                            &::after {
                                content: "";
                                display: block;
                                float: left;
                                width: 50%;
                                height: 22px;
                                margin: -${kSwitchBorder}px;
                                box-sizing: border-box;
                                border: ${kSwitchBorder}px solid transparent;
                                background-clip: padding-box;
                            }
                            &::before {
                                background-color: ${kBloomPurple};
                            }
                        `}
                    ></span>
                    <span
                        className="switch-knob"
                        css={css`
                            display: block;
                            width: 14px;
                            margin: 1px;
                            background-color: ${kBloomPurple};
                            position: absolute;
                            top: 0;
                            bottom: 0;
                            right: 39px;
                            transition: all 0.3s ease-in-out 0s;
                            border-radius: 8px;
                        `}
                    ></span>
                </label>
            </div>
        </div>
    );
};
