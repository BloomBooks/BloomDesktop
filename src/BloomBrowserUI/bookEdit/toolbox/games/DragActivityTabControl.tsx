import { css } from "@emotion/react";
import * as React from "react";
import { kBloomBlue, kDarkestBackground } from "../../../bloomMaterialUITheme";
import { useL10n } from "../../../react_components/l10nHooks";
import { playTabIndex } from "./GameInfo";
import BloomButton from "../../../react_components/bloomButton";

// The Game Setup mode tabs of a game page (Start, Correct, Wrong, Play). Although the code seems to
// belong in this folder with the other Game code, it is not part of the toolbox: it is in the bar
// of controls above the page, which is part of the workspace (AbovePageControls.tsx).
//
// The "Edit Word to Spell" button of the spelling game (drag-letter-to-target) is not here. It was
// always hidden, and the game is not shipping. If that game is turned on, this is where a button
// to open its prompt dialog belongs: the page names the button's label in the
// data-prompt-button-l10nid of its .bloom-game-prompt, and the dialog is opened by the page frame's
// showGamePromptDialog(false). Until then GameTool opens the dialog only while the word is empty.
export const DragActivityTabControl: React.FunctionComponent<{
    activeTab: number;
    // Play is not available while image descriptions are showing (see the note above
    // isGamePageInPlay in GameTool.tsx).
    isPlayDisabled: boolean;
    onTabChosen: (tab: number) => void;
}> = (props) => {
    const setupMode = useL10n(
        "Game Setup mode:",
        "EditTab.Toolbox.DragActivity.SetupMode",
    );
    const startLabel = useL10n("Start", "EditTab.Toolbox.DragActivity.Start");
    const correctLabel = useL10n(
        "Correct",
        "EditTab.Toolbox.DragActivity.Correct",
    );
    const wrongLabel = useL10n("Wrong", "EditTab.Toolbox.DragActivity.Wrong");
    const playLabel = useL10n("Play", "EditTab.Toolbox.DragActivity.Play");

    return (
        <div
            css={css`
                width: 100%;
                display: flex;
                align-items: center;
                // The mockup seems to have this a little dimmer than white, but I haven't found an existing constant
                // that seems appropriate. This will do for a first approximation.
                color: lightgray;
                height: 24px;
            `}
        >
            <div
                // right-aligns what comes after it.
                css={css`
                    flex-grow: 1;
                `}
            ></div>
            <div
                css={css`
                    margin-right: 20px;
                    // Wrapped, it is taller than the bar; so when the bar is narrow, it gives up
                    // the room the tabs need and is cut short instead.
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    min-width: 0;
                `}
            >
                {setupMode}
            </div>
            <Tabs
                value={props.activeTab}
                onChange={props.onTabChosen}
                labels={[startLabel, correctLabel, wrongLabel, playLabel]}
                disabledTabs={props.isPlayDisabled ? [playTabIndex] : []}
            />
        </div>
    );
};

// The tabs of a page that is no game but leads to other pages, such as a menu.
export const EditAndPlayTabs: React.FunctionComponent<{
    isPlaying: boolean;
    isPlayDisabled: boolean;
    onEdit: () => void;
    onPlay: () => void;
}> = (props) => {
    const editLabel = useL10n("Edit", "EditTab.Edit");
    const playLabel = useL10n("Play", "EditTab.Toolbox.DragActivity.Play");
    return (
        <Tabs
            value={props.isPlaying ? 1 : 0}
            onChange={(tab) => (tab === 1 ? props.onPlay() : props.onEdit())}
            labels={[editLabel, playLabel]}
            disabledTabs={props.isPlayDisabled ? [1] : []}
        />
    );
};

const buttonCss = css`
    width: auto; // override MUI's 100%
    height: 24px;
    min-width: 32px; // override MUI's 64px
    font-family: Roboto, NotoSans, sans-serif;
    font-size: 9pt;
    font-weight: 400;
    line-height: 16px;
    padding: 0px 6px;
`;

export const kIdForDragActivityTabControl = "drag-activity-tab-control";

export const Tabs: React.FunctionComponent<{
    value: number;
    onChange: (newValue: number) => void;
    labels: string[];
    // indexes of tabs shown but not available to choose
    disabledTabs?: number[];
    className?: string;
}> = (props) => {
    const changeHandler = (index: number) => {
        props.onChange(index);
    };
    return (
        <div
            css={css`
                display: flex;
                background-color: ${kDarkestBackground};
                align-items: center;
                height: 24px;
            `}
            className={props.className}
        >
            {props.labels.map((label, index) => {
                const selected = index === props.value;
                return (
                    <BloomButton
                        key={label}
                        onClick={() => changeHandler(index)}
                        css={[
                            buttonCss,
                            css`
                                color: ${selected ? "white" : "lightgray"};
                                background-color: ${selected
                                    ? kBloomBlue
                                    : kDarkestBackground};
                                margin-left: 4px;
                            `,
                        ]}
                        enabled={!props.disabledTabs?.includes(index)}
                        l10nKey=""
                        alreadyLocalized={true}
                    >
                        {label}
                    </BloomButton>
                );
            })}
        </div>
    );
};

// return true if the element is part of the content of a Game
// that is currently being played
export function playingBloomGame(element: HTMLElement): boolean {
    return !!element.closest(".drag-activity-play");
}
