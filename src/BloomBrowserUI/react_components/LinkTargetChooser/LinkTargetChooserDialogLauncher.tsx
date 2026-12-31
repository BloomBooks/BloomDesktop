import * as React from "react";
import { ShowEditViewDialog } from "../../bookEdit/workspaceRoot";
import { LinkTargetChooserDialog } from "./LinkTargetChooserDialog";
import { loadGamesOfBook } from "../../bookEdit/toolbox/games/gamesOfBook";

// Call this only from the workspace root (from the page iframe, go through
// getWorkspaceBundleExports().showLinkTargetChooserDialog): ShowEditViewDialog renders in the
// calling frame's document, and only in the root does the dialog's backdrop cover the page list.
export const showLinkTargetChooserDialog = (
    currentUrl: string,
    // levelId is that of the level that the link starts on its page, if the page plays levels and the dialog offers them.
    onSetUrl: (url: string, levelId?: string) => void,
    // Given when the link can start one of the levels of a game: the one that it starts now, or "". That is for buttons: a
    // link in a text only goes to a page.
    currentLevelId?: string,
): void => {
    const show = () =>
        ShowEditViewDialog(
            <LinkTargetChooserDialog
                currentURL={currentUrl}
                onSetUrl={onSetUrl}
                currentLevelId={currentLevelId}
            />,
        );
    // The dialog cannot tell which pages have levels without the games.
    if (currentLevelId !== undefined) void loadGamesOfBook().then(show);
    else show();
};
