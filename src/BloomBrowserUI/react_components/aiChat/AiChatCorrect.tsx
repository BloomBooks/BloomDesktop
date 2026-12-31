import { css } from "@emotion/react";
import * as React from "react";
import { Button } from "@mui/material";
import { post, postJson } from "../../utils/bloomApi";
import { AiChatDoOrCancel } from "./AiChatDoOrCancel";

/**
 * The buttons with which the person agrees that Bloom gets a book from Bloom Library into a new collection, in order to correct
 * it, and goes on with the chat there. Bloom does all of that itself. The AI only gives the address of the book's page.
 */
export const AiChatCorrect: React.FunctionComponent<{
    address: string;
    // The AI is neither working nor gone.
    aiIsWaiting: boolean;
}> = (props) => (
    <AiChatDoOrCancel
        label="Switch and continue"
        progressLabel="Getting the book from Bloom Library"
        doIt={async () => {
            // The reply comes when Bloom has the book. If it is true, Bloom closes this page soon. Otherwise the chat says why.
            const reply = await postJson("aiChat/correctBook", {
                address: props.address,
            });
            return !!reply?.data;
        }}
        aiIsWaiting={props.aiIsWaiting}
    />
);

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
