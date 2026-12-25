import { css } from "@emotion/react";
import * as React from "react";
import SentimentVeryDissatisfiedIcon from "@mui/icons-material/SentimentVeryDissatisfied";
import SentimentVerySatisfiedIcon from "@mui/icons-material/SentimentVerySatisfied";
import UndoIcon from "@mui/icons-material/Undo";
import { Button, Dialog, IconButton } from "@mui/material";
import * as MarkdownItNS from "markdown-it";
import {
    kBloomBlue,
    kBloomBlueTextBackground,
} from "../../bloomMaterialUITheme";
import { useMountEffect } from "../../utils/useMountEffect";
import { ClaudeAvatar, kClaudeAvatarSize } from "./ClaudeAvatar";
import { post, postJson, postString } from "../../utils/bloomApi";
import {
    kChatBorder,
    kChatBubble,
    kChatLink,
    kChatQuietText,
} from "./aiChatTheme";
import {
    IAiChatConversation,
    IAiChatMessage,
    kAssistantNames,
    splitIntoParts,
    urlOfLocalFile,
} from "./aiChatConversation";

// markdown.tsx explains this way of getting the constructor.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MarkdownIt = (MarkdownItNS as any).default || MarkdownItNS;
const markdown = new MarkdownIt({ breaks: true, linkify: true });

// The room at the left for the avatar, with the gap after it.
const kAvatarColumn = kClaudeAvatarSize + 8;

// How far from the end, in pixels, still counts as reading the end.
const kNearEnd = 80;

function isFromAi(message?: IAiChatMessage): boolean {
    return message?.kind === "assistant" || message?.kind === "permission";
}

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

    const isClaude = props.conversation.assistant === "claude";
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
                        <Message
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
                {(status === "starting" || status === "working") &&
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
                            <Thinking
                                label={
                                    status === "starting" &&
                                    messages.length === 0
                                        ? `${kAssistantNames[props.conversation.assistant || "claude"]} is getting ready`
                                        : undefined
                                }
                            />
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

// Memoized, because the conversation changes with every few words that the AI says, and working out the
// Markdown of all the earlier messages each time makes a long one stutter.
const Message = React.memo<{
    message: IAiChatMessage;
    canUndo: boolean;
    busy: boolean;
    canStartAgain: boolean;
    enlarge: (url: string) => void;
}>((props) => {
    const message = props.message;
    switch (message.kind) {
        case "person":
            return (
                <>
                    {message.images.map((path) => (
                        <Picture
                            key={path}
                            url={urlOfLocalFile(path)}
                            enlarge={props.enlarge}
                        />
                    ))}
                    {message.text && (
                        <Bubble fromPerson={true}>
                            <div
                                css={css`
                                    white-space: pre-wrap;
                                `}
                            >
                                {message.text}
                            </div>
                        </Bubble>
                    )}
                </>
            );
        case "assistant":
            return (
                <>
                    {splitIntoParts(message.text).map((part, index) => {
                        if (part.kind === "words")
                            return (
                                <Bubble key={index}>
                                    <Words text={part.text} />
                                </Bubble>
                            );
                        if (part.kind === "picture")
                            return (
                                <Picture
                                    key={index}
                                    url={urlOfLocalFile(part.path)}
                                    enlarge={props.enlarge}
                                />
                            );
                        return (
                            <WebPage
                                key={index}
                                url={urlOfLocalFile(part.path)}
                                enlarge={props.enlarge}
                            />
                        );
                    })}
                    <UndoRow
                        message={message}
                        canUndo={props.canUndo}
                        busy={props.busy}
                    />
                    {message.feedback && <Feedback message={message} />}
                </>
            );
        case "permission":
            return <Permission message={message} />;
        case "problem":
            return (
                <div
                    css={css`
                        color: #ffd2cb;
                        background: #5a2f2a;
                        border-radius: 14px;
                        padding: 10px 14px;
                        white-space: pre-wrap;
                        overflow-wrap: anywhere;
                    `}
                >
                    {message.text || "The AI program stopped."}
                    {props.canStartAgain && (
                        <div>
                            <Button
                                size="small"
                                onClick={() => post("aiChat/start")}
                            >
                                Start again
                            </Button>
                        </div>
                    )}
                </div>
            );
    }
});
Message.displayName = "Message";

const Bubble: React.FunctionComponent<{
    fromPerson?: boolean;
    children: React.ReactNode;
}> = (props) => (
    <div
        css={css`
            max-width: ${props.fromPerson ? 85 : 95}%;
            box-sizing: border-box;
            padding: 8px 13px;
            border-radius: 18px;
            overflow-wrap: anywhere;
            ${props.fromPerson
                ? `background: ${kBloomBlueTextBackground}; color: white; border-bottom-right-radius: 5px;`
                : `background: ${kChatBubble}; border-top-left-radius: 5px;`}
        `}
    >
        {props.children}
    </div>
);

// What an AI wrote, in Markdown. Any HTML in it shows as text (markdown-it's default).
const Words: React.FunctionComponent<{ text: string }> = (props) => (
    <div
        css={css`
            p,
            ul,
            ol,
            pre,
            table {
                margin: 0 0 8px;
            }
            > :last-child {
                margin-bottom: 0;
            }
            ul,
            ol {
                padding-left: 20px;
            }
            h1,
            h2,
            h3,
            h4 {
                font-size: 1em;
                margin: 0 0 4px;
            }
            pre {
                overflow-x: auto;
            }
            code {
                font-size: 12px;
            }
            a {
                color: ${kChatLink};
            }
            table {
                display: block;
                overflow-x: auto;
                border-collapse: collapse;
            }
            td,
            th {
                border-bottom: 1px solid ${kChatBorder};
                padding: 3px 8px 3px 0;
                text-align: left;
            }
        `}
        onClick={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            if (!link) return;
            // Following it here would replace Bloom.
            e.preventDefault();
            postString("link", link.href);
        }}
        dangerouslySetInnerHTML={{ __html: markdown.render(props.text) }}
    />
);

const Picture: React.FunctionComponent<{
    url: string;
    enlarge: (url: string) => void;
}> = (props) => (
    <button
        type="button"
        aria-label="See this picture large"
        onClick={() => props.enlarge(props.url)}
        css={css`
            max-width: 85%;
            padding: 0;
            border: none;
            border-radius: 8px;
            overflow: hidden;
            background: white;
            cursor: zoom-in;
        `}
    >
        <img
            src={props.url}
            alt=""
            css={css`
                display: block;
                max-width: 100%;
                max-height: 320px;
            `}
        />
    </button>
);

// A web page that the AI made to show something. It may not run scripts (the sandbox), but it counts as
// one of our own pages, so that we can see its height and notice clicks on its pictures.
const WebPage: React.FunctionComponent<{
    url: string;
    enlarge: (url: string) => void;
}> = (props) => {
    const [height, setHeight] = React.useState(120);

    const handleLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
        const page = e.currentTarget.contentDocument!;
        const measure = () => setHeight(page.documentElement.scrollHeight);
        page.querySelectorAll("img").forEach((img) => {
            img.style.cursor = "zoom-in";
            img.addEventListener("load", measure);
            img.addEventListener("click", () => props.enlarge(img.src));
            // The browser does not let a page from a server show a file by its file: address.
            if (img.src.startsWith("file:///"))
                img.src = urlOfLocalFile(
                    decodeURIComponent(img.src.substring("file:///".length)),
                );
        });
        // Following a link would lose what the AI wanted to show.
        page.addEventListener("click", (event) => {
            if ((event.target as HTMLElement).closest("a"))
                event.preventDefault();
        });
        measure();
    };

    return (
        <iframe
            title="Something that the AI made to show you"
            src={props.url}
            sandbox="allow-same-origin"
            onLoad={handleLoad}
            css={css`
                width: 100%;
                height: ${height}px;
                max-height: 480px;
                box-sizing: border-box;
                border: none;
                border-radius: 8px;
                // So that a page that sets no colors of its own gets the usual dark on white.
                color-scheme: light;
                background: white;
            `}
        />
    );
};

const UndoRow: React.FunctionComponent<{
    message: IAiChatMessage;
    canUndo: boolean;
    busy: boolean;
}> = (props) => {
    const { id, undo } = props.message;
    if (undo === "undone")
        return (
            <div
                css={css`
                    color: ${kChatQuietText};
                    font-size: 12px;
                    padding-left: 13px;
                `}
            >
                Undone
            </div>
        );
    if (!props.canUndo) return null;
    const changedSince = undo === "changedSince";
    return (
        <>
            {changedSince && (
                <div
                    css={css`
                        padding-left: 13px;
                    `}
                >
                    You have changed this book since then. Undoing this would
                    undo your changes too.
                </div>
            )}
            <Button
                size="small"
                variant="outlined"
                startIcon={<UndoIcon />}
                disabled={props.busy}
                onClick={() =>
                    postJson("aiChat/undo", {
                        id,
                        overwriteLaterEdits: changedSince,
                    })
                }
                data-testid="ai-chat-undo"
                css={css`
                    border-radius: 16px;
                    padding: 2px 12px;
                `}
            >
                {undo === "undoing" && "Undoing…"}
                {undo === "available" && "Undo"}
                {changedSince && "Undo both"}
            </Button>
        </>
    );
};

// The yellow of the usual smiley.
const kChosenFace = "#f2c94c";

// Lets the person say how they like an answer, and then tell the developers more if they do not.
const Feedback: React.FunctionComponent<{ message: IAiChatMessage }> = (
    props,
) => {
    const { id, feedback } = props.message;
    const [asking, setAsking] = React.useState(false);

    const makeButton = (
        feeling: "happy" | "sad",
        title: string,
        icon: React.ReactNode,
    ) => (
        <IconButton
            size="small"
            title={title}
            aria-pressed={feedback === feeling}
            data-testid={`ai-chat-${feeling}`}
            onClick={() => {
                postJson("aiChat/feedback", { id, feeling });
                setAsking(feeling === "sad");
            }}
            css={css`
                padding: 3px;
                color: ${kChatQuietText};
                &[aria-pressed="true"] {
                    color: black;
                    background: ${kChosenFace};
                }
                svg {
                    font-size: 22px;
                }
            `}
        >
            {icon}
        </IconButton>
    );

    return (
        <>
            <div
                css={css`
                    display: flex;
                    gap: 4px;
                    margin-top: -3px;
                    padding-left: 8px;
                `}
            >
                {makeButton(
                    "happy",
                    "This helped",
                    <SentimentVerySatisfiedIcon />,
                )}
                {makeButton(
                    "sad",
                    "This did not help",
                    <SentimentVeryDissatisfiedIcon />,
                )}
            </div>
            {asking && (
                <div
                    data-testid="ai-chat-ask-feedback"
                    css={css`
                        padding-left: 13px;
                    `}
                >
                    Would you like to send feedback to the Bloom developers?
                    This chat will go with it.
                    <div
                        css={css`
                            // Bring the words of the buttons into line with the question.
                            margin-left: -5px;
                            button {
                                min-width: 0;
                            }
                        `}
                    >
                        <Button
                            size="small"
                            data-testid="ai-chat-send-feedback"
                            onClick={() => {
                                setAsking(false);
                                postJson("aiChat/reportProblem", { id });
                            }}
                        >
                            Yes
                        </Button>
                        <Button
                            size="small"
                            data-testid="ai-chat-no-feedback"
                            onClick={() => setAsking(false)}
                        >
                            No
                        </Button>
                    </div>
                </div>
            )}
        </>
    );
};

// The AI asks to do something that its own rules do not let it do unasked.
const Permission: React.FunctionComponent<{ message: IAiChatMessage }> = (
    props,
) => {
    const answer = (allow: boolean) =>
        postJson("aiChat/answerPermission", { id: props.message.id, allow });
    return (
        <div
            css={css`
                width: 100%;
                box-sizing: border-box;
                border: 1.5px solid ${kBloomBlue};
                border-radius: 18px;
                padding: 12px 14px;
                overflow-wrap: anywhere;
            `}
        >
            <div
                css={css`
                    font-weight: 600;
                `}
            >
                May I do this?
            </div>
            <div>{props.message.text}</div>
            {props.message.details && (
                <details
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    <summary>Details</summary>
                    <pre
                        css={css`
                            white-space: pre-wrap;
                            margin: 4px 0;
                        `}
                    >
                        {props.message.details}
                    </pre>
                </details>
            )}
            {props.message.answer === "asking" ? (
                <div
                    css={css`
                        display: flex;
                        gap: 8px;
                        margin-top: 8px;
                    `}
                >
                    <Button
                        size="small"
                        variant="contained"
                        onClick={() => answer(true)}
                    >
                        Allow
                    </Button>
                    <Button size="small" onClick={() => answer(false)}>
                        Don’t allow
                    </Button>
                </div>
            ) : (
                <div
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    {props.message.answer === "allowed"
                        ? "You allowed this"
                        : "You did not allow this"}
                </div>
            )}
        </div>
    );
};

const Thinking: React.FunctionComponent<{ label?: string }> = (props) => (
    <div
        role="status"
        aria-label={props.label ?? "Working"}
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
        {props.label && (
            <span
                css={css`
                    margin-right: 4px;
                `}
            >
                {props.label}
            </span>
        )}
        <i />
        <i />
        <i />
    </div>
);
