import { css } from "@emotion/react";
import * as React from "react";
import { Button } from "@mui/material";
import { focusMessageBox } from "./AiChatComposer";
import { sendToAi } from "./aiChatConversation";
import { Progress } from "./aiChatParts";

/** Two buttons: one with which the person has Bloom do something that takes a while, and one that tells the AI "Cancel". */
export const AiChatDoOrCancel: React.FunctionComponent<{
    label: string;
    // Shows while Bloom does it.
    progressLabel: string;
    // Returns when that is over, with false if the person can try again.
    doIt: () => Promise<boolean>;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => {
    const [isAtWork, setIsAtWork] = React.useState(false);
    const [hasCancelled, setHasCancelled] = React.useState(false);
    const start = async () => {
        setIsAtWork(true);
        if (!(await props.doIt())) setIsAtWork(false);
    };
    const cancel = async () => {
        setHasCancelled(true);
        // The button that had the focus cannot keep it.
        focusMessageBox();
        // If Bloom did not take it, the chat says why, and the person can try again.
        setHasCancelled(await sendToAi("Cancel", [], true));
    };
    const disabled = !props.aiIsWaiting || isAtWork || hasCancelled;
    return (
        <div
            css={css`
                align-self: stretch;
                display: flex;
                flex-direction: column;
                gap: 8px;
            `}
        >
            <div
                css={css`
                    display: flex;
                    gap: 8px;
                `}
            >
                <Button
                    size="small"
                    variant="contained"
                    disabled={disabled}
                    onClick={start}
                >
                    {props.label}
                </Button>
                <Button size="small" disabled={disabled} onClick={cancel}>
                    Cancel
                </Button>
            </div>
            {isAtWork && <Progress label={props.progressLabel} />}
        </div>
    );
};
