import { css } from "@emotion/react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import { SvgIcon } from "@mui/material";
import * as React from "react";
import BloomButton from "../../../react_components/bloomButton";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Div } from "../../../react_components/l10nComponents";
import { ToolSettingsGroup } from "../ToolSettings";
import { kBloomLightBlue } from "../../../utils/colorUtils";
import {
    getEditablePageBundleExports,
    getWorkspaceBundleExports,
} from "../../js/workspaceFrames";
import { getWhatGameScriptUses } from "./scriptedGames";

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
// are not there, and who can change the game. A game whose script says so has a button to edit its rounds.
export const ScriptedGameInfo: React.FunctionComponent<{
    page: HTMLElement;
}> = (props) => {
    const assistantIsAvailable = useGetFeatureStatus("AiAssistant")?.visible;
    return (
        <ToolSettingsGroup
            testId="scripted-game-info"
            heading="Scripted Game"
            headingL10nKey="EditTab.Toolbox.GameTool.ScriptedGame"
            headingIcon={
                <CodeBlocksIcon
                    css={css`
                        color: ${kBloomLightBlue};
                        // The drawing has this much space inside it.
                        margin: -5px 0 -5px -3px;
                    `}
                />
            }
        >
            <Div
                className="tool-settings-text"
                l10nKey="EditTab.Toolbox.GameTool.ScriptedGameInfo"
            >
                This game has its own rules. You can change its words,
                recordings and pictures, rearrange it, and add your own objects.
            </Div>
            {getWhatGameScriptUses(props.page).includes("rounds") && (
                <div className="tool-setting">
                    <BloomButton
                        css={css`
                            // The toolbox colors every span.
                            && span {
                                color: white;
                            }
                        `}
                        l10nKey="EditTab.Toolbox.GameTool.EditRoundsButton"
                        enabled={true}
                        hasText={true}
                        data-testid="edit-rounds"
                        onClick={() =>
                            getEditablePageBundleExports()!.showEditRoundsDialog()
                        }
                    >
                        Edit Rounds...
                    </BloomButton>
                </div>
            )}
            {assistantIsAvailable && (
                <div className="tool-setting">
                    <Div
                        className="tool-settings-text"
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
                </div>
            )}
        </ToolSettingsGroup>
    );
};
