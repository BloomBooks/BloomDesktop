import { css } from "@emotion/react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import { SvgIcon } from "@mui/material";
import * as React from "react";
import BloomButton from "../../../react_components/bloomButton";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Div } from "../../../react_components/l10nComponents";
import { kBloomLightBlue } from "../../../utils/colorUtils";
import { getWorkspaceBundleExports } from "../../js/workspaceFrames";

// "code_blocks" from Google's Material Symbols (Apache license), which @mui/icons-material does not have.
const CodeBlocksIcon: React.FunctionComponent<{ className?: string }> = (
    props,
) => (
    <SvgIcon
        className={props.className}
        viewBox="0 -960 960 960"
        aria-hidden="true"
    >
        <path d="m384-336 56-57-87-87 87-87-56-57-144 144 144 144Zm192 0 144-144-144-144-56 57 87 87-87 87 56 57ZM200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm0-560v560-560Z" />
    </SvgIcon>
);

// What the Game tool says on the page of a scripted game (see scriptedGames.ts): why the usual options
// are not there, and who can change the game.
export const ScriptedGameInfo: React.FunctionComponent = () => {
    const assistantIsAvailable = useGetFeatureStatus("AiAssistant")?.visible;
    return (
        <div
            data-testid="scripted-game-info"
            css={css`
                margin: 12px 10px 16px 0;
                line-height: 1.4;
            `}
        >
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    gap: 4px;
                `}
            >
                <CodeBlocksIcon
                    css={css`
                        color: ${kBloomLightBlue};
                        // The drawing has this much space inside it, so this puts its edge above the text's.
                        margin-left: -3px;
                    `}
                />
                <Div
                    css={css`
                        font-weight: bold;
                        font-size: larger;
                    `}
                    l10nKey="EditTab.Toolbox.GameTool.ScriptedGame"
                >
                    Scripted Game
                </Div>
            </div>
            <Div
                css={css`
                    margin-top: 6px;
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
                            // Farther from what is above, because this belongs with the button.
                            margin: 14px 0 8px;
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
                        // The icon on the Assistant's own tab.
                        iconBeforeText={<AutoAwesomeIcon />}
                        onClick={() => getWorkspaceBundleExports().openAiChat()}
                    >
                        Ask the Assistant
                    </BloomButton>
                </>
            )}
        </div>
    );
};
