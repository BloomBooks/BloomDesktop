import { css } from "@emotion/react";
import { MenuItem } from "@mui/material";
import * as React from "react";
import { useState } from "react";
import { kBloomBlue } from "../../../bloomMaterialUITheme";
import { Div } from "../../../react_components/l10nComponents";
import { postJsonAsync } from "../../../utils/bloomApi";
import { isGameValueChoiceOf, setGameValue } from "../../js/repeatedPictures";
import { getEditablePageBundleExports } from "../../js/workspaceFrames";
import {
    CanvasElementItemRow,
    CanvasElementSvgItem,
    CanvasElementTextItem,
} from "../canvas/CanvasElementItem";
import { kRepeatAttribute } from "../canvas/canvasElementConstants";
import { ToolSelect, ToolSetting } from "../ToolSettings";
import { kGameButtonAttribute } from "./gamesOfBook";

// The parts of the Game Tool that are for the end of a game: its score, and the ways to go on from there. A page that is in
// a game and is not played can have them.

const kId = "EditTab.Toolbox.GameTool.ScorePage";
const kDisk = 40;

/** What an author can drag onto such a page. The template's Score Page has one of each but the words. */
export const ScoreItems: React.FunctionComponent = () => (
    <>
        <CanvasElementItemRow extraCss="height: auto; align-items: flex-start; justify-content: space-around;">
            <PaletteItem l10nKey={kId + ".Picture"} label="Score">
                <CanvasElementSvgItem
                    canvasElementType="image"
                    testId="palette-score-picture"
                    size={`${kDisk}px`}
                    extraAction={(element) => {
                        element.style.width = element.style.height = "90px";
                        void holdSavesDuring(async () => {
                            await showPicture(element, "star.svg");
                            setGameValue(
                                element,
                                getPictureChoice("mostPoints"),
                            );
                        });
                    }}
                >
                    <Icon path="M12 1.500l3.200 6.700 7.300 1-5.300 5.100 1.300 7.300L12 18.100l-6.500 3.500 1.300-7.300L1.500 9.200l7.300-1z" />
                </CanvasElementSvgItem>
            </PaletteItem>
            <PaletteItem l10nKey={kId + ".Words"} label="Score in words">
                <div
                    css={css`
                        height: ${kDisk}px;
                        display: flex;
                        align-items: center;
                    `}
                >
                    <CanvasElementTextItem
                        css={css`
                            color: ${kBloomBlue};
                            background-color: white;
                            border: 2px dotted ${kBloomBlue};
                            padding: 4px 0.5em;
                            white-space: nowrap;
                        `}
                        l10nKey={kId + ".WordsExample"}
                        contentL10nKey={kId + ".WordsText"}
                        addClasses="bloom-noAutoHeight"
                        extraAction={(element) => {
                            // Room for one line, also in a longer language.
                            element.style.width = "300px";
                            element.style.height = "46px";
                        }}
                        userDefinedStyleName="GameTextSmallCenter"
                    />
                </div>
            </PaletteItem>
        </CanvasElementItemRow>
        <CanvasElementItemRow extraCss="height: auto; align-items: flex-start; justify-content: space-around;">
            <GameButtonItem
                action="playAgain"
                l10nKey="EditTab.Toolbox.DragActivity.PlayAgainButton"
                label="Play again"
                file="game-play-again.svg"
                icon="M12 5V1L7 6l5 5V7c3.310 0 6 2.690 6 6s-2.690 6-6 6-6-2.690-6-6H4c0 4.420 3.580 8 8 8s8-3.580 8-8-3.580-8-8-8z"
            />
            <GameButtonItem
                action="menu"
                l10nKey={kId + ".Menu"}
                label="Menu"
                file="game-menu.svg"
                icon="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"
            />
        </CanvasElementItemRow>
        <PaletteDivider />
    </>
);

/** A line between the items that are only for the pages of a game and the ones that other pages have too. */
export const PaletteDivider: React.FunctionComponent = () => (
    <div
        css={css`
            width: 100%;
            margin: 7px 0;
            border-bottom: 1px solid ${kBloomBlue}40;
        `}
    />
);

/** Something to drag, with its name below it. */
export const PaletteItem: React.FunctionComponent<{
    // Without it, the label is in the language of the user already.
    l10nKey?: string;
    label: string;
    children: React.ReactNode;
}> = (props) => (
    <div
        css={css`
            flex: 1;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 4px;
            font-size: 12px;
            text-align: center;
            color: ${kBloomBlue};
        `}
    >
        {props.children}
        {props.l10nKey ? (
            <Div l10nKey={props.l10nKey}>{props.label}</Div>
        ) : (
            <div>{props.label}</div>
        )}
    </div>
);

const Icon: React.FunctionComponent<{ path: string; isOnDisk?: boolean }> = (
    props,
) => (
    <svg
        viewBox={props.isOnDisk ? "-7 -7 38 38" : "0 0 24 24"}
        css={css`
            width: 100%;
            height: 100%;
            cursor: grab;
        `}
    >
        {props.isOnDisk && <circle cx="12" cy="12" r="19" fill={kBloomBlue} />}
        <path d={props.path} fill={props.isOnDisk ? "white" : kBloomBlue} />
    </svg>
);

const GameButtonItem: React.FunctionComponent<{
    action: "playAgain" | "menu";
    l10nKey: string;
    label: string;
    file: string;
    icon: string;
}> = (props) => (
    <PaletteItem l10nKey={props.l10nKey} label={props.label}>
        <CanvasElementSvgItem
            canvasElementType="navigation-image-button"
            testId={`palette-${props.action}`}
            size={`${kDisk}px`}
            extraAction={(element) => {
                element.setAttribute(kGameButtonAttribute, props.action);
                element.style.width = element.style.height = "76px";
                void showPicture(element, props.file);
            }}
        >
            <Icon path={props.icon} isOnDisk={true} />
        </CanvasElementSvgItem>
    </PaletteItem>
);

// The toolbox has its own copy of pageContentDelays.ts, which no save waits for, so this goes to that of the page.
async function holdSavesDuring(work: () => Promise<void>): Promise<void> {
    const page = getEditablePageBundleExports();
    const delayId = "showPictureOfGamesTemplate";
    page?.addRequestPageContentDelay(delayId);
    try {
        await work();
    } finally {
        page?.removeRequestPageContentDelay(delayId);
    }
}

/** Shows one of the pictures that come with the Games template, which the book may not have yet. */
export const showPicture = (
    element: HTMLElement,
    file: string,
): Promise<void> =>
    holdSavesDuring(async () => {
        const nameInBook = await postJsonAsync("fileIO/addGamePicture", {
            file,
        });
        const img = element.querySelector<HTMLImageElement>(
            ".bloom-imageContainer img",
        )!;
        img.setAttribute("src", nameInBook!.data);
        await img.decode();
        // Until then, Bloom may have said there that the picture is missing.
        img.setAttribute("alt", "");
        img.classList.remove("bloom-imageLoadError");
    });

const getPictureChoice = (of: string) => ({ value: "points", of, label: "" });

const kNumbersOfPictures = ["mostPoints", "3", "5"];

const findScorePictures = (page: HTMLElement) =>
    Array.from(
        page.querySelectorAll<HTMLElement>(`[${kRepeatAttribute}="points"]`),
    );

/** Whether NumberOfScorePictures has anything to show for the page. */
export const hasScorePictures = (page: HTMLElement): boolean =>
    findScorePictures(page).length > 0;

/** How many pictures, such as stars, the page shows the score with. Nothing on a page without such a picture. */
export const NumberOfScorePictures: React.FunctionComponent<{
    page: HTMLElement;
}> = (props) => {
    const [, setChanges] = useState(0);
    const pictures = findScorePictures(props.page);
    if (!pictures.length) return null;
    const current = kNumbersOfPictures.find((of) =>
        isGameValueChoiceOf(pictures[0], getPictureChoice(of)),
    );
    return (
        <ToolSetting label="Pictures" l10nKey={kId + ".Pictures"}>
            <ToolSelect
                value={current ?? ""}
                onChange={(event) => {
                    const choice = getPictureChoice(
                        event.target.value as string,
                    );
                    pictures.forEach((one) => setGameValue(one, choice));
                    setChanges((old) => old + 1);
                }}
            >
                {kNumbersOfPictures.map((of) => (
                    <MenuItem key={of} value={of}>
                        {of === "mostPoints" ? (
                            <Div l10nKey={kId + ".Pictures.EachPoint"}>
                                One for each point
                            </Div>
                        ) : (
                            <div>{of}</div>
                        )}
                    </MenuItem>
                ))}
            </ToolSelect>
        </ToolSetting>
    );
};
