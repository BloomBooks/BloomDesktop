import { css } from "@emotion/react";
import * as React from "react";
import { Button } from "@mui/material";
import { post, postJson } from "../../utils/bloomApi";
import { focusMessageBox } from "./AiChatComposer";
import { sendToAi } from "./aiChatConversation";
import { Progress } from "./aiChatParts";

/**
 * The buttons with which the person agrees that Bloom gets a book from Bloom Library into a new collection, in order to correct
 * it, and goes on with the chat there. Bloom does all of that itself. The AI only gives the address of the book's page.
 */
export const AiChatCorrect: React.FunctionComponent<{
    address: string;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => {
    const [isGettingBook, setIsGettingBook] = React.useState(false);
    const [hasCancelled, setHasCancelled] = React.useState(false);
    const switchAndContinue = async () => {
        setIsGettingBook(true);
        // The reply comes when Bloom has the book. If it is true, Bloom closes this page soon. Otherwise the chat says why.
        const reply = await postJson("aiChat/correctBook", {
            address: props.address,
        });
        if (!(reply && reply.data)) setIsGettingBook(false);
    };
    const cancel = async () => {
        setHasCancelled(true);
        // The button that had the focus cannot keep it.
        focusMessageBox();
        // If Bloom did not take it, the chat says why, and the person can try again.
        setHasCancelled(await sendToAi("Cancel", [], true));
    };
    const disabled = !props.aiIsWaiting || isGettingBook || hasCancelled;
    return (
        <div
            data-testid="ai-chat-correct"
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
                    onClick={switchAndContinue}
                >
                    Switch and continue
                </Button>
                <Button size="small" disabled={disabled} onClick={cancel}>
                    Cancel
                </Button>
            </div>
            {isGettingBook && (
                <Progress label="Getting the book from Bloom Library" />
            )}
        </div>
    );
};

/** A button that leads back to the collection in which the chat was before Bloom switched because of AiChatCorrect. */
export const AiChatReturn: React.FunctionComponent<{
    collectionName: string;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => (
    <Button
        size="small"
        variant="contained"
        data-testid="ai-chat-return"
        disabled={!props.aiIsWaiting}
        onClick={() => post("aiChat/returnToCollection")}
        css={css`
            text-align: start;
            overflow-wrap: anywhere;
        `}
    >
        Return to {props.collectionName}
    </Button>
);
