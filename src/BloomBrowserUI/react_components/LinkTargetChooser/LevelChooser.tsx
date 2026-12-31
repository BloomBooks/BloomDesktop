import { css } from "@emotion/react";
import { Typography } from "@mui/material";
import * as React from "react";
import type {
    GameOfBook,
    LevelOfGame,
} from "../../bookEdit/toolbox/games/gamesOfBook";
import { useLevelLabel } from "../../bookEdit/toolbox/games/useLevelLabel";
import { useL10n } from "../l10nHooks";
import {
    headingStyle,
    itemBackgroundColor,
    selectedStyle,
} from "./sharedStyles";

// The values of the rounds, as far as they are numbers or words of the script, such as "3 + 4, 7 + 2".
function describeRounds(level: LevelOfGame): string {
    return level.rounds
        .filter((round) => !(round as { skip?: boolean }).skip)
        .map((round) =>
            Object.values(round.values ?? {})
                .filter((v) => typeof v === "number" || typeof v === "string")
                .join(" "),
        )
        .filter((words) => words)
        .join(", ");
}

/** Below the pages: which level of the game starts on the selected page. */
export const LevelChooser: React.FunctionComponent<{
    game: GameOfBook;
    selectedLevel: LevelOfGame;
    onSelectLevel: (level: LevelOfGame) => void;
}> = (props) => {
    const heading = useL10n(
        "{0} Level",
        "LinkTargetChooser.GameLevel",
        undefined,
        props.game.name,
    );
    const getLabel = useLevelLabel();
    return (
        <div
            role="radiogroup"
            aria-label={heading}
            data-testid="level-chooser"
            css={css`
                border: 1px solid #ccc;
                border-top: none;
                padding: 10px 10px 14px;
            `}
        >
            <Typography css={headingStyle}>{heading}</Typography>
            <div
                css={css`
                    display: flex;
                    flex-wrap: wrap;
                    // The outline of the selected one is 5px wide.
                    gap: 12px;
                    margin-top: 10px;
                    max-height: 100px;
                    overflow-y: auto;
                    padding: 5px;
                    margin-left: -5px;
                `}
            >
                {props.game.levels!.map((level, i) => {
                    const isSelected = level.id === props.selectedLevel.id;
                    return (
                        <button
                            key={level.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            data-testid={`level-${level.id}`}
                            onClick={() => props.onSelectLevel(level)}
                            css={css`
                                border: none;
                                border-radius: 2px;
                                padding: 7px 14px;
                                background-color: ${itemBackgroundColor};
                                color: white;
                                font: inherit;
                                font-size: 13px;
                                cursor: pointer;
                                ${isSelected ? selectedStyle : ""}
                            `}
                        >
                            {getLabel(i + 1)}
                            <div
                                css={css`
                                    max-width: 150px;
                                    overflow: hidden;
                                    text-overflow: ellipsis;
                                    white-space: nowrap;
                                    font-size: 11px;
                                    opacity: 0.8;
                                `}
                            >
                                {describeRounds(level)}
                            </div>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};
