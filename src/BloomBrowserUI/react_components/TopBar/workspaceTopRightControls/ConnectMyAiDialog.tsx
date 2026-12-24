import { css } from "@emotion/react";
import * as React from "react";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CircularProgress from "@mui/material/CircularProgress";
import {
    BloomDialog,
    DialogBottomButtons,
    DialogMiddle,
    DialogTitle,
} from "../../BloomDialog/BloomDialog";
import {
    DialogCancelButton,
    DialogCloseButton,
} from "../../BloomDialog/commonDialogComponents";
import BloomButton from "../../bloomButton";
import { Div, P } from "../../l10nComponents";
import { useL10n } from "../../l10nHooks";
import { postJson, useApiObject } from "../../../utils/bloomApi";
import { useSubscribeToWebSocketForEvent } from "../../../utils/WebSocketManager";

// Tells a person how to have their own AI work on their books, and gives them the words to paste into
// it. Mount it to open it. Bloom composes the words (ConnectMyAi.cs), in English, because they are for
// the AI. They hold a token made for this opening of the dialog, and ask the AI to send it back to Bloom.
// When it does, the dialog closes, and Bloom shows a toast. While this is a prototype, its own strings are not in the XLF files, hence
// temporarilyDisableI18nWarning.
export const ConnectMyAiDialog: React.FunctionComponent<{
    closeDialog: () => void;
}> = (props) => {
    const title = useL10n(
        "Work on your books with your own AI",
        "ConnectMyAi.Title",
        undefined,
        undefined,
        undefined,
        true, // temporarilyDisableI18nWarning
    );
    // Asking for the words makes the token, which replaces that of any earlier opening.
    const { words, token } = useApiObject(
        "external/connect-my-ai?waiting=true",
        { words: "", token: "" },
    );
    // Once the words have been copied, we are waiting to hear from the AI.
    const [copied, setCopied] = React.useState(false);

    const copyWords = () => {
        postJson("common/clipboardText", { text: words });
        setCopied(true);
    };

    // The person closes the dialog before the AI has called, so Bloom must refuse the call if it comes.
    const giveUp = () => {
        postJson("external/connect-my-ai", { stopWaitingFor: token });
        props.closeDialog();
    };

    // This can come before Copy is clicked, if the person copied the words by hand.
    useSubscribeToWebSocketForEvent(
        "connectMyAi",
        "aiConnected",
        props.closeDialog,
    );

    return (
        <BloomDialog
            open={true}
            onClose={giveUp}
            onCancel={giveUp}
            maxWidth={false}
        >
            <DialogTitle title={title} />
            <DialogMiddle
                css={css`
                    width: 600px;
                `}
            >
                <P
                    l10nKey="ConnectMyAi.WhatThisIs"
                    temporarilyDisableI18nWarning={true}
                >
                    An AI that you already use can work on the books on this
                    computer, one book or hundreds at a time. Bloom gives it a
                    guide to how Bloom books work.
                </P>
                <P
                    l10nKey="ConnectMyAi.WhichApps"
                    temporarilyDisableI18nWarning={true}
                >
                    It must be an AI app that can run commands on this computer,
                    such as the Code tab of the Claude desktop app, or Claude
                    Code. A chat in a web browser cannot do this.
                </P>
                <P
                    l10nKey="ConnectMyAi.PasteThis"
                    temporarilyDisableI18nWarning={true}
                >
                    Copy these words, and paste them into your AI:
                </P>
                <div
                    data-testid="connect-my-ai-words"
                    // So that a person can also select the words with the keyboard.
                    tabIndex={0}
                    css={css`
                        box-sizing: border-box;
                        height: 210px;
                        flex-shrink: 0;
                        overflow-y: auto;
                        padding: 10px;
                        border: solid 1px #bbb;
                        border-radius: 4px;
                        background-color: #f5f5f5;
                        font-size: 12px;
                        white-space: pre-wrap;
                        overflow-wrap: anywhere;
                        user-select: text;
                    `}
                >
                    {words}
                </div>
                <div
                    css={css`
                        display: flex;
                        align-items: center;
                        gap: 12px;
                        margin-top: 10px;
                        margin-bottom: 16px;
                    `}
                >
                    <BloomButton
                        id="copyConnectMyAiWords"
                        className="initialFocus"
                        l10nKey={
                            copied ? "ConnectMyAi.CopyAgain" : "Common.Copy"
                        }
                        temporarilyDisableI18nWarning={true}
                        enabled={words !== ""}
                        hasText={true}
                        startIcon={<ContentCopyIcon />}
                        onClick={copyWords}
                    >
                        {copied ? "Copy again" : "Copy"}
                    </BloomButton>
                    {copied && (
                        <div
                            role="status"
                            css={css`
                                display: grid;
                                grid-template-columns: 20px auto;
                                align-items: center;
                                gap: 4px 6px;
                            `}
                        >
                            <CheckIcon color="success" fontSize="small" />
                            <Div
                                l10nKey="ConnectMyAi.Copied"
                                temporarilyDisableI18nWarning={true}
                            >
                                Copied. Now paste it into your AI.
                            </Div>
                            <CircularProgress
                                size={16}
                                css={css`
                                    justify-self: center;
                                `}
                            />
                            <Div
                                l10nKey="ConnectMyAi.Waiting"
                                temporarilyDisableI18nWarning={true}
                            >
                                Waiting to hear from your AI…
                            </Div>
                        </div>
                    )}
                </div>
                <P
                    l10nKey="ConnectMyAi.SavesCopy"
                    temporarilyDisableI18nWarning={true}
                >
                    Your AI keeps a copy of your books as they were before it
                    started. If you do not like something that it did on this
                    computer, tell it to put things back. It cannot take back
                    what has left this computer, such as an upload to Bloom
                    Library.
                </P>
            </DialogMiddle>
            <DialogBottomButtons>
                {copied ? (
                    <DialogCancelButton />
                ) : (
                    <DialogCloseButton onClick={giveUp} default={false} />
                )}
            </DialogBottomButtons>
        </BloomDialog>
    );
};
