import * as React from "react";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import { IconButton, Menu, MenuItem } from "@mui/material";
import { postJson } from "../../utils/bloomApi";
import { IAiChatConversation } from "./aiChatConversation";
import { makeTranscript } from "./aiChatTranscript";
import { addLatestPagePicture } from "./transcriptPageCapture";

// What the person can do with the chat that shows, and does not need often.
export const AiChatMenu: React.FunctionComponent<{
    conversation: IAiChatConversation;
}> = (props) => {
    const [anchor, setAnchor] = React.useState<HTMLElement>();
    const saveTranscript = async () => {
        setAnchor(undefined);
        // Bloom asks the person where to save it.
        postJson("aiChat/saveTranscript", {
            html: await makeTranscript(
                await addLatestPagePicture(props.conversation),
            ),
        });
    };
    return (
        <>
            <IconButton
                size="small"
                title="More"
                data-testid="ai-chat-menu"
                onClick={(e) => setAnchor(e.currentTarget)}
            >
                <MoreHorizIcon fontSize="small" />
            </IconButton>
            <Menu
                anchorEl={anchor}
                open={!!anchor}
                onClose={() => setAnchor(undefined)}
            >
                <MenuItem
                    data-testid="ai-chat-save-transcript"
                    // Before the person says something, the chat has no name, and only news from Bloom can be in it.
                    disabled={
                        !props.conversation.messages.some(
                            (m) => m.kind === "person",
                        )
                    }
                    onClick={saveTranscript}
                >
                    Save transcript...
                </MenuItem>
            </Menu>
        </>
    );
};
