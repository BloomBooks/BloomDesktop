import { css } from "@emotion/react";
import * as React from "react";
import BloomButton from "../../../react_components/bloomButton";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Div } from "../../../react_components/l10nComponents";
import { getWorkspaceBundleExports } from "../../js/workspaceFrames";

// What the Game tool says on the page of a scripted game (see scriptedGames.ts): why the usual options
// are not there, and who can change the game.
export const ScriptedGameInfo: React.FunctionComponent = () => {
    const assistantIsAvailable = useGetFeatureStatus("AiAssistant")?.visible;
    return (
        <div
            data-testid="scripted-game-info"
            css={css`
                margin: 5px 10px 10px 0;
            `}
        >
            <Div
                css={css`
                    font-weight: bold;
                    font-size: larger;
                `}
                l10nKey="EditTab.Toolbox.GameTool.ScriptedGame"
            >
                Scripted Game
            </Div>
            <Div
                css={css`
                    margin-top: 5px;
                `}
                l10nKey="EditTab.Toolbox.GameTool.ScriptedGameInfo"
            >
                This game has its own rules. You can change its words,
                recordings and pictures, rearrange it, and add your own objects.
            </Div>
            {assistantIsAvailable && (
                <>
                    <Div
                        css={css`
                            margin: 5px 0 8px;
                        `}
                        l10nKey="EditTab.Toolbox.GameTool.ScriptedGameAskAssistant"
                    >
                        To change how it plays, ask the Assistant.
                    </Div>
                    <BloomButton
                        css={css`
                            // The toolbox colors every span.
                            && span {
                                color: white;
                            }
                        `}
                        l10nKey="EditTab.Toolbox.GameTool.AskTheAssistant"
                        enabled={true}
                        hasText={true}
                        onClick={() => getWorkspaceBundleExports().openAiChat()}
                    >
                        Ask the Assistant
                    </BloomButton>
                </>
            )}
        </div>
    );
};
