import { css } from "@emotion/react";
import * as React from "react";
import { ButtonBase } from "@mui/material";
import { get } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { kChatBubble, kChatQuietText } from "./aiChatTheme";

interface IChatInList {
    id: string;
    name: string;
    // In milliseconds since 1970: when the person last asked for something in it.
    lastUsed: number;
}

// The chats that the person has had about the books of the open collection, the latest first.
export const AiChatList: React.FunctionComponent<{
    open: (id: string) => void;
}> = (props) => {
    const [chats, setChats] = React.useState<IChatInList[]>();
    useMountEffect(() => {
        get("aiChat/chats", (result) => setChats(result.data));
    });
    return (
        <div
            data-testid="ai-chat-list"
            css={css`
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                scrollbar-width: thin;
                padding: 8px;
                color: ${kChatQuietText};
            `}
        >
            {chats?.length === 0 && (
                <div
                    css={css`
                        padding: 8px;
                    `}
                >
                    There are no chats about this collection yet.
                </div>
            )}
            {chats?.map((chat) => (
                <ButtonBase
                    key={chat.id}
                    title={chat.name}
                    onClick={() => props.open(chat.id)}
                    css={css`
                        display: flex;
                        width: 100%;
                        gap: 12px;
                        padding: 9px 8px;
                        border-radius: 8px;
                        font: inherit;
                        &:hover,
                        &:focus-visible {
                            background: ${kChatBubble};
                        }
                    `}
                >
                    <span
                        css={css`
                            flex: 1;
                            overflow: hidden;
                            text-align: start;
                            text-overflow: ellipsis;
                            white-space: nowrap;
                            color: white;
                        `}
                    >
                        {chat.name || "Picture"}
                    </span>
                    <span
                        css={css`
                            font-size: 12px;
                            white-space: nowrap;
                        `}
                    >
                        {describeAge(Date.now() - chat.lastUsed)}
                    </span>
                </ButtonBase>
            ))}
        </div>
    );
};

// Such as "3 hours ago".
export function describeAge(milliseconds: number): string {
    const minutes = Math.floor(milliseconds / 60000);
    if (minutes < 1) return "just now";
    const inUnits: [number, string][] = [
        [minutes / (60 * 24 * 365), "year"],
        [minutes / (60 * 24 * 30), "month"],
        [minutes / (60 * 24), "day"],
        [minutes / 60, "hour"],
        [minutes, "minute"],
    ];
    const [count, unit] = inUnits.find(([n]) => n >= 1)!;
    const whole = Math.floor(count);
    return `${whole} ${unit}${whole === 1 ? "" : "s"} ago`;
}
