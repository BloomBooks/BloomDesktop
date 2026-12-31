import * as React from "react";
import { Div } from "../../../react_components/l10nComponents";
import { ToolSettingsGroup } from "../ToolSettings";
import { GameType } from "./GameInfo";

const GameIntroText: React.FunctionComponent<{
    gameType: GameType;
}> = (props) => {
    let gameDetails = { instructionsL10nKey: "", headingL10nKey: "" };
    switch (props.gameType) {
        case GameType.DragLetterToTarget:
            // These are currently commented out in the .xlf since this
            // template is turned off for now.
            gameDetails = {
                instructionsL10nKey:
                    "EditTab.Toolbox.DragActivity.DragLetterInstructions",
                headingL10nKey:
                    "EditTab.Toolbox.DragActivity.DragLetterHeading",
            };
            break;
        case GameType.DragSortSentence:
            // These are currently commented out in the .xlf.
            // Decided not to show this for now, following the same
            // pattern as DragLetterToTarget.
            // See comment below.
            // gameDetails = {
            //     instructionsL10nKey:
            //         "EditTab.Toolbox.DragActivity.OrderSentenceInstructions",
            //     headingL10nKey:
            //         "EditTab.Toolbox.DragActivity.OrderSentenceHeading"
            // };
            break;
        case GameType.DragImageToTarget:
            // For now, we just aren't displaying instructions for this game.
            // It is actually a whole set of game templates now, and
            // "DragImageToTarget" is a misnomer for most.
            // Thus, the header and instructions are also not correct for most.
            // (The strings are commented out in the .xlf file.)
            // gameDetails = {
            //     instructionsL10nKey:
            //         "EditTab.Toolbox.DragActivity.DragImageInstructions",
            //     headingL10nKey: "EditTab.Toolbox.DragActivity.DragImageHeading"
            // };
            break;
        case GameType.ChooseImageFromWord:
            gameDetails = {
                instructionsL10nKey:
                    "EditTab.Toolbox.GameTool.ChooseImageFromWordInstructions",
                headingL10nKey:
                    "EditTab.Toolbox.GameTool.ChooseImageFromWordHeading",
            };
            break;
        case GameType.ChooseWordFromImage:
            gameDetails = {
                instructionsL10nKey:
                    "EditTab.Toolbox.GameTool.ChooseWordFromImageInstructions",
                headingL10nKey:
                    "EditTab.Toolbox.GameTool.ChooseWordFromImageHeading",
            };
            break;
        case GameType.CheckboxQuiz:
            gameDetails = {
                instructionsL10nKey:
                    "EditTab.Toolbox.GameTool.CheckboxQuizInstructions",
                headingL10nKey: "EditTab.Toolbox.GameTool.CheckboxQuizHeading",
            };
            break;
        case GameType.MultipleChoice:
            gameDetails = {
                instructionsL10nKey:
                    "EditTab.Toolbox.GameTool.MultipleChoiceInstructions",
                headingL10nKey:
                    "EditTab.Toolbox.GameTool.MultipleChoiceHeading",
            };
            break;
    }
    if (!gameDetails.headingL10nKey) return null;
    return (
        <ToolSettingsGroup headingL10nKey={gameDetails.headingL10nKey}>
            <Instructions l10nKey={gameDetails.instructionsL10nKey} />
        </ToolSettingsGroup>
    );
};

export const Instructions: React.FunctionComponent<{
    l10nKey: string;
    l10nTitleKey?: string;
}> = (props) => {
    return <Div className="tool-settings-text" l10nKey={props.l10nKey}></Div>;
};

export default GameIntroText;
