import { css } from "@emotion/react";
import { ThemeProvider } from "@mui/material/styles";
import { useCallback, useRef, useState } from "react";
import * as React from "react";
import {
    getToolboxBundleExports,
    getWorkspaceBundleExports,
} from "../../../js/workspaceFrames";
import { get, postBoolean } from "../../../../utils/bloomApi";
import {
    BloomDialog,
    DialogBottomLeftButtons,
    DialogBottomButtons,
    DialogMiddle,
    DialogTitle,
} from "../../../../react_components/BloomDialog/BloomDialog";
import {
    DialogCancelButton,
    DialogHelpButton,
    DialogOkButton,
} from "../../../../react_components/BloomDialog/commonDialogComponents";
import { useL10n } from "../../../../react_components/l10nHooks";
import { useMountEffect } from "../../../../utils/useMountEffect";
import type { ReaderSettings } from "../ReaderSettings";
import { ReaderStage } from "../ReaderSettings";
import { getTheOneReaderToolsModel } from "../readerToolsModel";
import { DecodableStagesSetup } from "./DecodableStagesSetup";
import {
    cloneReaderSettings,
    prepareSettingsForSave,
} from "./decodableStagesUtils";
import { kBloomBlue } from "../../../../utils/colorUtils";
import { lightTheme } from "../../../../bloomMaterialUITheme";

let closeDialog: () => void = () => {};

const DecodableReaderSetupDialogLauncher: React.FunctionComponent<{
    editingForbiddenMessage?: string;
}> = (props) => {
    const model = getTheOneReaderToolsModel();

    const [open, setOpen] = useState(true);
    // 2 is the Decodable Stages tab, which is the one this dialog opens on.
    const [curTab, setCurTab] = useState(2);
    const [settings, setSettings] = useState<ReaderSettings>(() => {
        const source = model.synphony?.source;
        if (!source) {
            throw new Error(
                "The reader settings must load before opening setup.",
            );
        }

        const copy = cloneReaderSettings(source);
        if (copy.stages.length === 0) {
            copy.stages.push(new ReaderStage("1"));
        }
        return copy;
    });
    const initialSettings = useRef(settings);

    // Lock the edit view from here rather than from showDecodableReaderSetupDialog, so that the
    // same component owns both turning the lock on and (in close, below) turning it off. If the
    // settings check above throws, this never runs, and the user is not left staring at an edit
    // view they cannot touch with no dialog to dismiss.
    useMountEffect(() => {
        postBoolean("editView/setModalState", true);
    });

    const hasClosed = useRef(false);
    // Stable (it uses only a ref and a state setter), so the effect below publishes it just once.
    const close = useCallback(() => {
        // Closing twice must not post the unlock twice. Closing does not unmount this
        // component, so the handle below stays live afterwards; without this guard a later
        // closeSetupDialog() would re-unlock the edit view even though something else may by
        // then be relying on it staying locked.
        if (hasClosed.current) {
            return;
        }
        hasClosed.current = true;
        setOpen(false);
        postBoolean("editView/setModalState", false);
    }, []);

    // Publish the close handle from an effect, not from the render body: assigning module-level
    // state while rendering runs again on every re-render (and twice under StrictMode). Cleared
    // on unmount.
    useMountEffect(() => {
        closeDialog = close;
        return () => {
            closeDialog = () => {};
        };
    });

    const save = () => {
        const toolboxBundle = getToolboxBundleExports();
        if (!toolboxBundle) {
            throw new Error(
                "The reader settings must load before they can be saved.",
            );
        }
        const settingsToSave = prepareSettingsForSave(settings);
        // Compare like with like: what we save has been normalized, so the "what did it
        // look like before?" baseline has to be normalized the same way. Otherwise stored
        // settings that happen to contain a comma or a doubled space look changed every
        // time, and we needlessly re-read every sample text file.
        const initialForComparison = prepareSettingsForSave(
            initialSettings.current,
        );
        void toolboxBundle
            .beginSaveChangedSettings(
                settingsToSave,
                initialForComparison.moreWords,
                initialForComparison.letters,
                initialForComparison.useAllowedWords,
            )
            .then(close);
    };

    let helpId =
        "Tasks/Edit_tasks/Decodable_Reader_Tool/Decodable_Stages_tab.htm";
    if (curTab === 0) {
        helpId = "Tasks/Edit_tasks/Decodable_Reader_Tool/Letters_tab.htm";
    } else if (curTab === 1) {
        helpId = "Tasks/Edit_tasks/Decodable_Reader_Tool/Words_tab.htm";
    }

    const title = useL10n(
        "Set up Decodable Reader Tool",
        "ReaderSetup.SetUpDecodableReaderTool",
    );

    return (
        <ThemeProvider theme={lightTheme}>
            <BloomDialog
                open={open}
                onClose={close}
                onCancel={close}
                maxWidth={false}
                data-testid="decodable-reader-setup-dialog"
                css={css`
                    .MuiPaper-root {
                        border-radius: 8px;
                        box-shadow: 0 12px 32px rgb(0 0 0 / 24%);
                    }
                    .MuiButton-containedPrimary {
                        background-color: ${kBloomBlue};
                    }
                    .MuiButton-outlinedPrimary {
                        border-color: ${kBloomBlue};
                        color: ${kBloomBlue};
                    }
                `}
            >
                <DialogTitle title={title} />
                <DialogMiddle
                    css={css`
                        height: min(600px, calc(100vh - 190px));
                        width: min(1000px, calc(100vw - 64px));
                        margin-left: -24px;
                        margin-right: -24px;
                        padding: 20px 24px;
                        box-sizing: border-box;
                        background-color: #f4f5f5;
                        border-top: 1px solid #e5e5e5;
                    `}
                >
                    {props.editingForbiddenMessage ? (
                        <div
                            css={css`
                                white-space: pre-line;
                            `}
                        >
                            {props.editingForbiddenMessage}
                        </div>
                    ) : (
                        <DecodableStagesSetup
                            settings={settings}
                            setSettings={setSettings}
                            languageFont={{
                                name: model.fontName,
                                toolSizeInPoints: model.toolFontSizeInPoints,
                            }}
                            maxAllowedWords={model.maxAllowedWords}
                            curTab={curTab}
                            setCurTab={setCurTab}
                        />
                    )}
                </DialogMiddle>
                <DialogBottomButtons
                    css={css`
                        margin-left: -24px;
                        margin-right: -24px;
                        margin-bottom: -10px;
                        padding: 14px 24px;
                        width: calc(100% + 48px);
                        box-sizing: border-box;
                        background-color: white;
                        border-top: 1px solid #e5e5e5;
                    `}
                >
                    <DialogBottomLeftButtons>
                        <DialogHelpButton helpId={helpId} />
                    </DialogBottomLeftButtons>
                    {!props.editingForbiddenMessage && (
                        <DialogOkButton default={true} onClick={save} />
                    )}
                    <DialogCancelButton />
                </DialogBottomButtons>
            </BloomDialog>
        </ThemeProvider>
    );
};

/** Shows the React-hosted decodable reader setup dialog. */
export const showDecodableReaderSetupDialog = (): void => {
    // The dialog cannot be built without the collection's reader settings: the component
    // reads them in its very first useState and throws if they are not there. The tool that
    // owns this button normally loads them when it is activated, but we have no guarantee
    // that has happened (or has survived -- the model lives on the top window and is replaced
    // when the frame that made it reloads) by the time the button is clicked. Without this,
    // clicking "Set Up Stages" appears to do nothing at all, which is the same complaint that
    // BL-16732 fixed for the legacy dialog in showSetupDialog. Loading is cheap when the
    // settings are already in the model in hand.
    //
    // The setTimeout builds the dialog outside the promise chain, for the reason given in that
    // same fix: a jQuery promise turns anything thrown inside a callback into a rejection
    // nobody is listening for, so a failure in here would be swallowed and would once again
    // look like a button that does nothing. Outside the chain it reaches our error reporting.
    const toolboxBundle = getToolboxBundleExports();
    if (!toolboxBundle) {
        throw new Error(
            "The toolbox frame must be present to open reader setup.",
        );
    }
    toolboxBundle
        .beginLoadSynphonySettings()
        .always(() => window.setTimeout(beginShowSetupDialog, 0));
};

/** Builds and shows the dialog, once the reader settings are known to be loaded. */
const beginShowSetupDialog = (): void => {
    get("readers/io/readerSettingsEditForbidden", (result) => {
        // The edit view's modal lock is set by the dialog component itself, on mount.
        getWorkspaceBundleExports().ShowEditViewDialog(
            <DecodableReaderSetupDialogLauncher
                editingForbiddenMessage={result.data || undefined}
            />,
        );
    });
};

/** Closes the React-hosted decodable reader setup dialog. */
export const closeDecodableReaderSetupDialog = (): void => {
    closeDialog();
};
