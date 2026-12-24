import { css } from "@emotion/react";
import * as React from "react";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import BloomButton from "../../bloomButton";
import { ConnectMyAiDialog } from "./ConnectMyAiDialog";

// The sparkle in the top bar, by which a person gives their own AI the guide to working on their books.
export const ConnectMyAiButton: React.FunctionComponent = () => {
    const [dialogOpen, setDialogOpen] = React.useState(false);

    return (
        <>
            <BloomButton
                id="connectMyAiButton"
                l10nKey="ConnectMyAi.Button"
                temporarilyDisableI18nWarning={true} // not in the XLF files while this is a prototype
                enabled={true}
                hasText={true}
                variant="text"
                startIcon={<AutoAwesomeIcon />}
                onClick={() => setDialogOpen(true)}
                css={css`
                    // The icon is above the words, as on the Collection tab's buttons beside it.
                    flex-direction: column;
                    font-size: 12px;
                    line-height: 1.2;
                    padding: 8px 4px 0;
                    text-transform: none;
                    white-space: nowrap;
                    .MuiButton-startIcon {
                        margin: 0 0 4px;
                    }
                    .MuiButton-startIcon > svg {
                        font-size: 26px;
                    }
                `}
            >
                Use my own AI
            </BloomButton>
            {dialogOpen && (
                <ConnectMyAiDialog closeDialog={() => setDialogOpen(false)} />
            )}
        </>
    );
};
