import { css } from "@emotion/react";
import * as React from "react";
import { useState } from "react";
import { kBloomBlue } from "../../../bloomMaterialUITheme";
import { useMountEffect } from "../../../utils/useMountEffect";
import {
    CanvasElementItemRegion,
    CanvasElementSvgItem,
} from "../canvas/CanvasElementItem";
import {
    getLevelButtonsOfGame,
    kGameAttribute,
    kLevelAttribute,
    kLevelNumberAttribute,
    LevelButton,
    listenForGames,
    loadGamesOfBook,
} from "./gamesOfBook";
import { PaletteDivider, PaletteItem, showPicture } from "./ScorePageControls";
import { useLevelLabel } from "./useLevelLabel";

/** Make a new picture button start this level, and show its number until the author puts a picture on it. */
export function setUpLevelButton(
    element: HTMLElement,
    button: LevelButton,
    number: number,
): void {
    element.setAttribute("data-href", button.link);
    if (button.levelId) element.setAttribute(kLevelAttribute, button.levelId);
    element.setAttribute(kLevelNumberAttribute, String(number));
    element.style.width = "150px";
    element.style.height = "120px";
}

/** What an author can drag onto the menu of a game: a button for each of its levels (none before the game has a page to play), then the children. */
export const MenuPagePalette: React.FunctionComponent<{
    page: HTMLElement;
    children?: React.ReactNode;
}> = (props) => {
    const getLabel = useLevelLabel();
    // The levels, and the game that the page is in, change while the palette shows.
    const [, setChanges] = useState(0);
    useMountEffect(() => {
        const stop = listenForGames(() => setChanges((old) => old + 1));
        void loadGamesOfBook();
        return stop;
    });
    const buttons = getLevelButtonsOfGame(
        props.page.getAttribute(kGameAttribute) ?? "",
    );
    return (
        <CanvasElementItemRegion l10nKey="" theme="blueOnTan">
            {buttons.length > 0 && (
                <div
                    css={css`
                        display: grid;
                        width: 100%;
                        box-sizing: border-box;
                        grid-template-columns: repeat(3, 1fr);
                        gap: 10px 4px;
                        padding: 5px 0;
                    `}
                >
                    {buttons.map((button, i) => (
                        <PaletteItem
                            key={button.levelId ?? ""}
                            label={getLabel(i + 1)}
                        >
                            <CanvasElementSvgItem
                                canvasElementType="navigation-image-button"
                                testId={`palette-level-${i + 1}`}
                                size="auto"
                                extraAction={(element) => {
                                    setUpLevelButton(element, button, i + 1);
                                    void showPicture(element, "game-level.svg");
                                }}
                            >
                                <div
                                    css={css`
                                        width: 50px;
                                        height: 40px;
                                        box-sizing: border-box;
                                        border: 2px solid ${kBloomBlue};
                                        border-radius: 7px;
                                        background-color: white;
                                        color: ${kBloomBlue};
                                        display: flex;
                                        align-items: center;
                                        justify-content: center;
                                        font-size: 20px;
                                        font-weight: bold;
                                        cursor: grab;
                                    `}
                                >
                                    {i + 1}
                                </div>
                            </CanvasElementSvgItem>
                        </PaletteItem>
                    ))}
                </div>
            )}
            {buttons.length > 0 && <PaletteDivider />}
            {props.children}
        </CanvasElementItemRegion>
    );
};
