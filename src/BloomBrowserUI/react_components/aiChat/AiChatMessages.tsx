import { css } from "@emotion/react";
import * as React from "react";
import { Button } from "@mui/material";
import HistoryIcon from "@mui/icons-material/History";
import { useMountEffect } from "../../utils/useMountEffect";
import { ClaudeAvatar, kClaudeAvatarSize } from "./ClaudeAvatar";
import { AiChatExamples } from "./AiChatExamples";
import { AiChatLargePicture } from "./AiChatLargePicture";
import { AiChatMessage } from "./AiChatMessage";
import { kChatBubble, kChatQuietText } from "./aiChatTheme";
import {
    getStateOfAnswer,
    IAiChatConversation,
    IAiChatMessage,
    IPreviousChat,
    openChat,
    readChoosing,
} from "./aiChatConversation";

// The room at the left for the avatar, with the gap after it.
const kAvatarColumn = kClaudeAvatarSize + 8;

// How far from the end, in pixels, still counts as reading the end.
const kNearEnd = 80;

function isFromAi(message?: IAiChatMessage): boolean {
    return message?.kind === "assistant" || message?.kind === "permission";
}

// What Bloom itself says at the top of each chat. The AI says nothing before the person has asked for something, because
// they pay for that, and it is told not to repeat this (AssistantSkills.cs).
const kGreeting =
    "What would you like to change, check or make in your books? Bloom keeps a copy of them, so you can undo what the Assistant does.";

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

    // What the AI had changed before its program ended is reported after the problem, so this need not be the last message.
    const latestProblem = messages.findLast((m) => m.kind === "problem");

    const latestAnswer = messages.findLast((m) => m.kind === "assistant");
    // A problem, such as that Bloom could not get a book, answers nothing.
    const latestMessage = messages.findLast((m) => m.kind !== "problem");
    const choosing = readChoosing(messages);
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
                // Bloom turns this off for each element (bloomUI.less), so the elements inside need it too.
                &,
                & *:not(button, button *) {
                    user-select: text;
                }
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
                {props.conversation.previousChat &&
                    !messages.some((m) => m.kind === "person") && (
                        <ContinuePreviousChat
                            chat={props.conversation.previousChat}
                        />
                    )}
                <div
                    data-testid="ai-chat-greeting"
                    css={css`
                        padding-bottom: 8px;
                        color: ${kChatQuietText};
                    `}
                >
                    {kGreeting}
                </div>
                {messages.length === 0 && <AiChatExamples />}
                {messages.map((message, index) => {
                    const chosen = choosing.chosen[index];
                    return (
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
                                !isFromAi(messages[index - 1]) && (
                                    <AvatarAtLeft />
                                )}
                            <AiChatMessage
                                message={message}
                                canUndo={message === undoable}
                                // While the AI works, it may be changing the same books.
                                busy={status !== "idle" && status !== "off"}
                                canStartAgain={
                                    status === "off" &&
                                    message === latestProblem
                                }
                                isLatestAnswer={message === latestAnswer}
                                isLatestMessage={message === latestMessage}
                                returnTo={props.conversation.returnTo}
                                aiIsWaiting={status === "idle"}
                                {...getStateOfAnswer(
                                    messages,
                                    index,
                                    status,
                                    choosing,
                                )}
                                chosenName={chosen?.name}
                                chosenPicture={chosen?.path}
                                replyToCheckBoxes={
                                    choosing.repliesToCheckBoxes[index]
                                }
                                enlarge={setLargePicture}
                            />
                        </div>
                    );
                })}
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
                            <WhatItDoes
                                messages={messages}
                                activity={props.conversation.activity}
                            />
                        </div>
                    )}
            </div>
            <AiChatLargePicture
                url={largePicture}
                close={() => setLargePicture(undefined)}
            />
        </div>
    );
};

// Bloom has started a new chat because the person opened another book. This is the way back.
const ContinuePreviousChat: React.FunctionComponent<{ chat: IPreviousChat }> = (
    props,
) => (
    <div
        css={css`
            margin-bottom: 14px;
            overflow-wrap: anywhere;
        `}
    >
        {/* Only as wide as its words, or it looks like a banner. */}
        <Button
            variant="outlined"
            data-testid="ai-chat-continue"
            startIcon={<HistoryIcon />}
            onClick={() => openChat(props.chat.id)}
            css={css`
                border-radius: 18px;
                text-align: start;
                line-height: 1.35;
            `}
        >
            {/* The list of chats calls a chat without words the same. */}
            Continue &ldquo;{props.chat.name || "Picture"}&rdquo;
        </Button>
        {props.chat.bookTitle && (
            <div
                css={css`
                    margin: 3px 0 0 16px;
                    color: ${kChatQuietText};
                    font-size: 12px;
                `}
            >
                from {props.chat.bookTitle}
            </div>
        )}
    </div>
);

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

// How many whole seconds ago `thing` last became another object.
function useSecondsSinceChange(thing: unknown): number {
    const [seconds, setSeconds] = React.useState(0);
    // An effect, because it runs a timer, which starts again with each change.
    React.useEffect(() => {
        const start = Date.now();
        setSeconds(0);
        const timer = window.setInterval(
            () => setSeconds(Math.floor((Date.now() - start) / 1000)),
            1000,
        );
        return () => window.clearInterval(timer);
    }, [thing]);
    return seconds;
}

// Words beside the dots, so that the person does not think that the AI is stuck: what it is doing, as far as we know, or
// else, when it has said nothing for a while, that it still works.
const WhatItDoes: React.FunctionComponent<{
    messages: IAiChatMessage[];
    activity?: { words: string };
}> = (props) => {
    const silentFor = useSecondsSinceChange(props.messages);
    const activityAge = useSecondsSinceChange(props.activity);
    const words = describeWait(
        silentFor,
        activityAge < kShortTime ? props.activity?.words : undefined,
    );
    return (
        <span
            data-testid="ai-chat-what-it-does"
            // A screen reader would read each change aloud. It has the status "Working" already.
            aria-hidden
            css={css`
                align-self: center;
                margin-left: 10px;
                color: ${kChatQuietText};
                font-size: 12px;
            `}
        >
            {words}
        </span>
    );
};

// In seconds: how long the AI can be silent before we say that it still works, and how long we go on showing what it
// began to do.
const kShortTime = 20;

function describeWait(secondsOfSilence: number, activity?: string): string {
    const minutes = Math.floor(secondsOfSilence / 60);
    const time = `${minutes} minute${minutes === 1 ? "" : "s"}`;
    if (activity) return minutes === 0 ? activity : `${activity} · ${time}`;
    if (secondsOfSilence < kShortTime) return "";
    return minutes === 0 ? "Still working" : `Still working, ${time}`;
}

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
