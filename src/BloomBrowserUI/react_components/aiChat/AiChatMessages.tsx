import { css } from "@emotion/react";
import * as React from "react";
import { Button, Dialog } from "@mui/material";
import { useMountEffect } from "../../utils/useMountEffect";
import { ClaudeAvatar, kClaudeAvatarSize } from "./ClaudeAvatar";
import { addToMessage } from "./AiChatComposer";
import { AiChatMessage } from "./AiChatMessage";
import { kChatBubble, kChatQuietText } from "./aiChatTheme";
import { IAiChatConversation, IAiChatMessage } from "./aiChatConversation";

// The room at the left for the avatar, with the gap after it.
const kAvatarColumn = kClaudeAvatarSize + 8;

// How far from the end, in pixels, still counts as reading the end.
const kNearEnd = 80;

function isFromAi(message?: IAiChatMessage): boolean {
    return message?.kind === "assistant" || message?.kind === "permission";
}

// What Bloom itself says at the top of each chat. The AI says nothing before the person has asked for something, because
// they pay for that, and it is told not to repeat this (ConnectMyAi.cs).
const kGreeting =
    "What would you like to change, check or make in your books? Bloom keeps a copy of them, so you can undo what the Assistant does.";

// What the person could ask for, while the chat is empty.
const kExamples = [
    "Add a quiz at the end of this book",
    "Make a game from the words in this book",
    "Make a landscape version of this book",
    "Make a big book for reading to a class",
    "Make a black and white version for printing",
    "Look for spelling mistakes in all my books",
];

// The conversation so far, newest at the bottom.
export const AiChatMessages: React.FunctionComponent<{
    conversation: IAiChatConversation;
}> = (props) => {
    const [largePicture, setLargePicture] = React.useState<string>();
    const { status, messages } = props.conversation;

    // Keep the newest message in view, unless the person has scrolled up to read something older. An
    // observer, because pictures and web pages get their height some time after they are added.
    const scroller = React.useRef<HTMLDivElement>(null);
    const content = React.useRef<HTMLDivElement>(null);
    const followEnd = React.useRef(true);
    const previousTop = React.useRef(0);
    useMountEffect(() => {
        const observer = new ResizeObserver(() => {
            if (followEnd.current)
                scroller.current!.scrollTop = scroller.current!.scrollHeight;
        });
        observer.observe(content.current!);
        observer.observe(scroller.current!);
        return () => observer.disconnect();
    });

    // Only the latest change can be undone, since undoing an older one also takes back what came after.
    const undoable = [...messages]
        .reverse()
        .find((m) => m.undo && m.undo !== "undone");

    const isClaude = props.conversation.models.assistant === "claude";
    const waitingForPerson = messages.some((m) => m.answer === "asking");
    return (
        <div
            ref={scroller}
            data-testid="ai-chat-messages"
            onScroll={(e) => {
                const box = e.currentTarget;
                const nearEnd =
                    box.scrollHeight - box.scrollTop - box.clientHeight <
                    kNearEnd;
                // Being far from the end is not enough to stop, since a picture that has just loaded
                // moves the end away. The person must have scrolled up.
                if (nearEnd) followEnd.current = true;
                else if (box.scrollTop < previousTop.current)
                    followEnd.current = false;
                previousTop.current = box.scrollTop;
            }}
            css={css`
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                scrollbar-width: thin;
                user-select: text;
            `}
        >
            <div
                ref={content}
                role="log"
                css={css`
                    padding: 16px 12px 8px;
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                `}
            >
                <div
                    data-testid="ai-chat-greeting"
                    css={css`
                        padding-bottom: 8px;
                        color: ${kChatQuietText};
                    `}
                >
                    {kGreeting}
                </div>
                {messages.length === 0 &&
                    kExamples.map((example) => (
                        <Button
                            key={example}
                            variant="outlined"
                            size="small"
                            data-testid="ai-chat-example"
                            onClick={() => addToMessage(example)}
                            css={css`
                                align-self: flex-start;
                                text-align: left;
                            `}
                        >
                            {example}
                        </Button>
                    ))}
                {messages.map((message, index) => (
                    <div
                        key={message.id}
                        css={css`
                            position: relative;
                            padding-left: ${isClaude &&
                            message.kind !== "person"
                                ? kAvatarColumn
                                : 0}px;
                            display: flex;
                            flex-direction: column;
                            gap: 6px;
                            // More room where the speaker changes.
                            margin-top: ${index > 0 &&
                            messages[index - 1].kind !== message.kind
                                ? 8
                                : 0}px;
                            align-items: ${message.kind === "person"
                                ? "flex-end"
                                : "flex-start"};
                        `}
                    >
                        {isClaude &&
                            isFromAi(message) &&
                            !isFromAi(messages[index - 1]) && <AvatarAtLeft />}
                        <AiChatMessage
                            message={message}
                            canUndo={message === undoable}
                            // While the AI works, it may be changing the same books.
                            busy={status !== "idle" && status !== "off"}
                            canStartAgain={
                                status === "off" &&
                                index === messages.length - 1
                            }
                            enlarge={setLargePicture}
                        />
                    </div>
                ))}
                {(status === "working" ||
                    // The person has sent something before the AI's program was ready.
                    (status === "starting" &&
                        messages.some((m) => m.kind === "person"))) &&
                    !waitingForPerson && (
                        <div
                            css={css`
                                position: relative;
                                display: flex;
                                margin-top: 4px;
                                padding-left: ${isClaude ? kAvatarColumn : 0}px;
                            `}
                        >
                            {isClaude && !isFromAi(messages.at(-1)) && (
                                <AvatarAtLeft />
                            )}
                            <Thinking />
                        </div>
                    )}
            </div>
            <Dialog
                open={!!largePicture}
                onClose={() => setLargePicture(undefined)}
                maxWidth={false}
                PaperProps={{
                    onClick: () => setLargePicture(undefined),
                    style: { background: "white", margin: 24 },
                }}
            >
                <img
                    src={largePicture}
                    alt=""
                    data-testid="ai-chat-large-picture"
                    css={css`
                        display: block;
                        // Small pictures grow too, since that is why the person clicked.
                        min-width: min(60vw, 700px);
                        max-width: 92vw;
                        max-height: 92vh;
                        object-fit: contain;
                        cursor: zoom-out;
                    `}
                />
            </Dialog>
        </div>
    );
};

// Beside the first line of the first of several messages in a row from the AI.
const AvatarAtLeft: React.FunctionComponent = () => (
    <div
        css={css`
            position: absolute;
            left: 0;
            top: 6px;
        `}
    >
        <ClaudeAvatar />
    </div>
);

const Thinking: React.FunctionComponent = () => (
    <div
        role="status"
        aria-label="Working"
        css={css`
            display: flex;
            align-items: center;
            gap: 5px;
            padding: 11px 14px;
            border-radius: 18px;
            border-top-left-radius: 5px;
            background: ${kChatBubble};
            color: ${kChatQuietText};
            i {
                width: 7px;
                height: 7px;
                border-radius: 50%;
                background: ${kChatQuietText};
                animation: ai-chat-dot 1.2s infinite ease-in-out;
            }
            i:nth-of-type(2) {
                animation-delay: 0.15s;
            }
            i:nth-of-type(3) {
                animation-delay: 0.3s;
            }
            @keyframes ai-chat-dot {
                0%,
                60%,
                100% {
                    opacity: 0.35;
                    transform: none;
                }
                30% {
                    opacity: 1;
                    transform: translateY(-3px);
                }
            }
        `}
    >
        <i />
        <i />
        <i />
    </div>
);
