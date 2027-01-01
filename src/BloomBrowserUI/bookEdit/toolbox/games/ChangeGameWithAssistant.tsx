import { css } from "@emotion/react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import * as React from "react";
import { useGetFeatureStatus } from "../../../react_components/featureStatus";
import { Span } from "../../../react_components/l10nComponents";
import { useL10n } from "../../../react_components/l10nHooks";
import { getWorkspaceBundleExports } from "../../js/workspaceFrames";

/**
 * Opens the Assistant with the beginning of a request to change the game, which the author finishes. Only the Assistant can
 * change a script that plays a game (see scriptedGames.ts), or give one to a game that has none. Nothing while the author does
 * not have the Assistant.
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
