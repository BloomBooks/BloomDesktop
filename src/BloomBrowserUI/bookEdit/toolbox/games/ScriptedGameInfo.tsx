import { css } from "@emotion/react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import * as React from "react";
import BloomButton from "../../../react_components/bloomButton";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Span } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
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
 * For a game that a script plays (see scriptedGames.ts): only the Assistant can change what happens in it. This opens the
 * Assistant with the beginning of a request, which the author finishes. Nothing while the author does not have the Assistant.
 */
export const ChangeGameWithAssistant: React.FunctionComponent<{
    gameName: string;
}> = (props) => {
    const assistantIsAvailable = useGetFeatureStatus("AiAssistant")?.visible;
    const startOfRequest = useL10n(
        "Change how %0 works:",
        "EditTab.Toolbox.GameTool.ChangeRulesWithAssistant.Request",
        undefined,
        props.gameName,
    );
    if (!assistantIsAvailable) return null;
    return (
        <button
            type="button"
            data-testid="change-game-with-assistant"
            css={css`
                border: none;
                padding: 0;
                // Closer to the name of the game above it than to the setting below.
                margin-top: -8px;
                background: transparent;
                text-align: start;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 4px;
                color: #7fd3dd;
                && span {
                    color: inherit;
                    font-size: 12px;
                }
                &:hover span {
                    text-decoration: underline;
                }
            `}
            onClick={() =>
                getWorkspaceBundleExports().startMessageToAi(
                    startOfRequest + " ",
                )
            }
        >
            <AutoAwesomeIcon
                css={css`
                    // The size that MUI gives an icon is stronger than a plain rule.
                    && {
                        font-size: 14px;
                    }
                `}
            />
            <Span l10nKey="EditTab.Toolbox.GameTool.ChangeRulesWithAssistant">
                Change how this game works
            </Span>
        </button>
    );
};
