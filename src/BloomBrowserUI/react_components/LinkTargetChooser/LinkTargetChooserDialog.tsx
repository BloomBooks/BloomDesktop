import * as React from "react";
import { useState, useCallback, useEffect } from "react";
import { css } from "@emotion/react";
import {
    BloomDialog,
    DialogTitle,
    DialogMiddle,
    DialogBottomButtons,
} from "../BloomDialog/BloomDialog";
import { LinkTargetChooser } from "./LinkTargetChooser";
import { DialogCancelButton } from "../BloomDialog/commonDialogComponents";
import BloomButton from "../bloomButton";
import { useL10n } from "../l10nHooks";
import { useSetupBloomDialog } from "../BloomDialog/BloomDialogPlumbing";
import { postBoolean } from "../../utils/bloomApi";
import {
    findLevel,
    getGameWithLevelsAt,
} from "../../bookEdit/toolbox/games/gamesOfBook";
import { LevelChooser } from "./LevelChooser";

export const LinkTargetChooserDialog: React.FunctionComponent<{
    currentURL: string;
    // For levelId, see showLinkTargetChooserDialog.
    onSetUrl?: (url: string, levelId?: string) => void;
    currentLevelId?: string;
}> = (props) => {
    const { closeDialog, propsForBloomDialog } = useSetupBloomDialog({
        initiallyOpen: true,
        dialogFrameProvidedExternally: false,
    });

    const [currentUrl, setCurrentUrl] = useState<string>("");
    const [chosenLevelId, setChosenLevelId] = useState<string>();
    const [hasError, setHasError] = useState<boolean>(false);
    const [hasUserInteracted, setHasUserInteracted] = useState<boolean>(false);

    // Reset state when dialog opens/closes or currentURL changes
    useEffect(() => {
        if (propsForBloomDialog.open) {
            setCurrentUrl(props.currentURL);
            setChosenLevelId(props.currentLevelId);
            setHasError(false);
            setHasUserInteracted(false);
        }
    }, [propsForBloomDialog.open, props.currentURL, props.currentLevelId]);

    // Force the dialog to be fully modal.
    useEffect(() => {
        if (propsForBloomDialog.open !== undefined) {
            postBoolean("editView/setModalState", propsForBloomDialog.open);
        }
    }, [propsForBloomDialog.open]);

    const handleURLChanged = useCallback((url: string, hasError: boolean) => {
        setCurrentUrl(url);
        setHasError(hasError);
        setHasUserInteracted(true);
    }, []);

    const url = currentUrl.trim();
    // The game whose levels are played on the page to which the link leads now.
    const game =
        props.currentLevelId === undefined
            ? undefined
            : getGameWithLevelsAt(url);
    const level = findLevel(game, chosenLevelId);

    const handleOK = useCallback(() => {
        if (props.onSetUrl) {
            props.onSetUrl(url, level?.id);
        }
        closeDialog();
    }, [url, level, props, closeDialog]);

    const dialogTitle = useL10n(
        "Choose Link Target",
        "LinkTargetChooser.Dialog.Title",
        "Title of the dialog used to pick the destination for a link.",
    );

    return (
        <BloomDialog
            {...propsForBloomDialog}
            onClose={closeDialog}
            onCancel={() => {
                closeDialog();
            }}
            css={css`
                .MuiDialog-paper {
                    max-width: 1200px;
                }
            `}
        >
            <DialogTitle title={dialogTitle} />
            <DialogMiddle
                css={css`
                    display: flex;
                    flex-direction: column;
                    height: 600px;
                `}
            >
                <LinkTargetChooser
                    currentURL={currentUrl}
                    onURLChanged={handleURLChanged}
                    belowPages={
                        game &&
                        level &&
                        game.levels!.length > 1 && (
                            <LevelChooser
                                game={game}
                                selectedLevel={level}
                                onSelectLevel={(one) =>
                                    setChosenLevelId(one.id)
                                }
                            />
                        )
                    }
                />
            </DialogMiddle>
            <DialogBottomButtons>
                <DialogCancelButton />
                <BloomButton
                    onClick={handleOK}
                    enabled={!hasError && hasUserInteracted}
                    l10nKey="Common.OK"
                    hasText={true}
                    className="initialFocus"
                >
                    OK
                </BloomButton>
            </DialogBottomButtons>
        </BloomDialog>
    );
};
