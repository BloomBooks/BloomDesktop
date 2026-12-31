import { css } from "@emotion/react";
import * as React from "react";
import BloomButton from "../../../react_components/bloomButton";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Div, Span } from "../../../react_components/l10nComponents";
import {
    getEditablePageBundleExports,
    getWorkspaceBundleExports,
} from "../../js/workspaceFrames";

/** Opens the table of the rounds of a scripted game. */
export const EditRoundsButton: React.FunctionComponent = () => (
    <div className="tool-setting">
        <BloomButton
            css={css`
                // The toolbox colors every span.
                && span {
                    color: white;
                }
            `}
            l10nKey="EditTab.Toolbox.GameTool.LevelsAndRoundsButton"
            enabled={true}
            hasText={true}
            data-testid="edit-rounds"
            onClick={() =>
                getEditablePageBundleExports()!.showEditRoundsDialog()
            }
        >
            Levels and Rounds...
        </BloomButton>
    </div>
);

/**
 * Says that the game has a script (see scriptedGames.ts), which is why the usual options are not there, and who can change
 * it.
 */
export const ScriptedGameInfo: React.FunctionComponent = () => {
    const assistantIsAvailable = useGetFeatureStatus("AiAssistant")?.visible;
    return (
        <div className="tool-setting" data-testid="scripted-game-info">
            <Div
                className="tool-settings-text"
                l10nKey="EditTab.Toolbox.GameTool.HasOwnRules"
            >
                This game has its own rules.
            </Div>
            {assistantIsAvailable && (
                <button
                    type="button"
                    css={css`
                        border: none;
                        padding: 0;
                        background: transparent;
                        text-align: start;
                        cursor: pointer;
                        && span {
                            color: #7fd3dd;
                            font-size: 12px;
                            text-decoration: underline;
                        }
                    `}
                    onClick={() => getWorkspaceBundleExports().openAiChat()}
                >
                    <Span l10nKey="EditTab.Toolbox.GameTool.ChangeRulesWithAssistant">
                        Change them with the Assistant
                    </Span>
                </button>
            )}
        </div>
    );
};
