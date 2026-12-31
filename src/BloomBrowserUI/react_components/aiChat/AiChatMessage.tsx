import { css } from "@emotion/react";
import * as React from "react";
import SentimentVeryDissatisfiedIcon from "@mui/icons-material/SentimentVeryDissatisfied";
import SentimentVerySatisfiedIcon from "@mui/icons-material/SentimentVerySatisfied";
import UndoIcon from "@mui/icons-material/Undo";
import { Button, IconButton } from "@mui/material";
import {
    kBloomBlue,
    kBloomBlueTextBackground,
} from "../../bloomMaterialUITheme";
import { getBloomLocalFileUrl, postJson } from "../../utils/bloomApi";
import { kChatBubble, kChatProblemText, kChatQuietText } from "./aiChatTheme";
import { AiChatHow } from "./AiChatHow";
import { AiChatCheckBoxes } from "./AiChatCheckBoxes";
import { AiChatChoices, PictureOrName } from "./AiChatChoices";
import { AiChatConnect } from "./AiChatConnect";
import { AiChatCorrect, AiChatReturn } from "./AiChatCorrect";
import { AiChatUpload } from "./AiChatUpload";
import { IAiChatMessage, openChat, splitIntoParts } from "./aiChatConversation";
import { AiChatPlainWords, AiChatWords } from "./AiChatWords";

export function describeAnswer(answer: IAiChatMessage["answer"]): string {
    return answer === "allowed" ? "You allowed this" : "You did not allow this";
}

export function describeProblem(message: IAiChatMessage): string {
    return message.text || "The AI program stopped.";
}

// One thing in the conversation, without the avatar beside it.
//
// Memoized, because the conversation changes with every few words that the AI says, and working out the
// Markdown of all the earlier messages each time makes a long one stutter.
export const AiChatMessage = React.memo<{
    message: IAiChatMessage;
    canUndo: boolean;
    busy: boolean;
    canStartAgain: boolean;
    // The AI has said nothing after this.
    isLatestAnswer: boolean;
    // Nobody has said anything after this, the person and Bloom included.
    isLatestMessage: boolean;
    // See IAiChatConversation.
    returnTo?: string | null;
    aiIsWaiting: boolean;
    // The AI is still writing this.
    isGrowing: boolean;
    // Of an answer with choices or check boxes: whether the person can answer now, and whether the time for that has passed.
    canChoose: boolean;
    choicesAreLocked: boolean;
    // What the person chose, in the answer that offered it and in their own message. The picture is the path of its file.
    chosenName?: string;
    chosenPicture?: string;
    // What the person said right after an answer with check boxes.
    replyToCheckBoxes?: string;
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
                            url={getBloomLocalFileUrl(path)}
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
                                {props.chosenPicture ? (
                                    <div
                                        css={css`
                                            width: 64px;
                                        `}
                                    >
                                        <PictureOrName
                                            path={props.chosenPicture}
                                            name={message.text}
                                        />
                                    </div>
                                ) : (
                                    <AiChatPlainWords text={message.text} />
                                )}
                            </div>
                        </Bubble>
                    )}
                </>
            );
        case "assistant": {
            const parts = splitIntoParts(message.text, props.isGrowing);
            const lastWords = parts.findLast((part) => part.kind === "words");
            const showPart = (part: (typeof parts)[number], index: number) => {
                if (part.kind === "words")
                    return (
                        <Bubble key={index}>
                            <AiChatWords text={part.text} />
                            {part === lastWords && (
                                <AiChatHow how={message.how} />
                            )}
                        </Bubble>
                    );
                if (part.kind === "picture")
                    return (
                        <Picture
                            key={index}
                            url={getBloomLocalFileUrl(part.path)}
                            enlarge={props.enlarge}
                        />
                    );
                if (part.kind === "choices")
                    return (
                        <AiChatChoices
                            key={index}
                            choices={part.choices}
                            canChoose={props.canChoose}
                            isLocked={props.choicesAreLocked}
                            chosenName={props.chosenName}
                        />
                    );
                if (part.kind === "checkBoxes")
                    return (
                        <AiChatCheckBoxes
                            key={index}
                            items={part.items}
                            canSend={props.canChoose}
                            isLocked={props.choicesAreLocked}
                            reply={props.replyToCheckBoxes}
                        />
                    );
                if (part.kind === "connect")
                    return (
                        <AiChatConnect
                            key={index}
                            serviceId={part.service}
                            isLatestAnswer={props.isLatestAnswer}
                            aiIsWaiting={props.aiIsWaiting}
                        />
                    );
                if (part.kind === "correct")
                    return (
                        props.isLatestMessage && (
                            <AiChatCorrect
                                key={index}
                                address={part.address}
                                aiIsWaiting={props.aiIsWaiting}
                            />
                        )
                    );
                if (part.kind === "upload")
                    return (
                        props.isLatestMessage && (
                            <AiChatUpload
                                key={index}
                                folder={part.folder}
                                aiIsWaiting={props.aiIsWaiting}
                            />
                        )
                    );
                if (part.kind === "return")
                    return (
                        props.isLatestAnswer &&
                        props.returnTo && (
                            <AiChatReturn
                                key={index}
                                collectionName={props.returnTo}
                                aiIsWaiting={props.aiIsWaiting}
                            />
                        )
                    );
                return (
                    <WebPage
                        key={index}
                        url={getBloomLocalFileUrl(part.path)}
                        enlarge={props.enlarge}
                    />
                );
            };
            return (
                <>
                    {(lastWords ? parts : parts.slice(0, -1)).map(showPart)}
                    {!lastWords && parts.length > 0 && (
                        // Such as only a picture.
                        <div
                            css={css`
                                position: relative;
                                align-self: stretch;
                                display: flex;
                                flex-direction: column;
                                align-items: flex-start;
                            `}
                        >
                            {showPart(
                                parts[parts.length - 1],
                                parts.length - 1,
                            )}
                            <AiChatHow how={message.how} />
                        </div>
                    )}
                    <RowBelowAnswer
                        message={message}
                        canUndo={props.canUndo}
                        busy={props.busy}
                    />
                </>
            );
        }
        case "permission":
            return <Permission message={message} />;
        case "note":
            return (
                <div
                    css={css`
                        color: ${kChatQuietText};
                        font-size: 12px;
                    `}
                >
                    <AiChatPlainWords text={message.text} />
                </div>
            );
        case "problem":
            return (
                <div
                    css={css`
                        color: ${kChatProblemText};
                        background: #5a2f2a;
                        border-radius: 14px;
                        padding: 10px 14px;
                        white-space: pre-wrap;
                        overflow-wrap: anywhere;
                    `}
                >
                    <AiChatPlainWords text={describeProblem(message)} />
                    {props.canStartAgain && (
                        <div>
                            <Button size="small" onClick={() => openChat()}>
                                Start again
                            </Button>
                        </div>
                    )}
                </div>
            );
    }
});
AiChatMessage.displayName = "AiChatMessage";

const Bubble: React.FunctionComponent<{
    fromPerson?: boolean;
    children: React.ReactNode;
}> = (props) => (
    <div
        css={css`
            position: relative; // for AiChatHow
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
                img.src = getBloomLocalFileUrl(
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

const UndoButton: React.FunctionComponent<{
    message: IAiChatMessage;
    busy: boolean;
}> = (props) => {
    const { id, undo } = props.message;
    const changedSince = undo === "changedSince";
    return (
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
                flex-shrink: 0;
                border-radius: 16px;
                padding: 2px 12px;
            `}
        >
            {undo === "undoing" && "Undoing…"}
            {undo === "available" && "Undo"}
            {changedSince && "Undo both"}
        </Button>
    );
};

// The yellow of the usual smiley.
const kChosenFace = "#f2c94c";

// What goes with an answer, in one row: undoing what the AI did, how the person likes it, and what it took of their
// plan. If they do not like it, they can then tell the developers more.
const RowBelowAnswer: React.FunctionComponent<{
    message: IAiChatMessage;
    canUndo: boolean;
    busy: boolean;
}> = (props) => {
    const { id, undo, feedback, usedOfWeek } = props.message;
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

    const showUndoButton = props.canUndo && undo !== "undone";
    if (!showUndoButton && undo !== "undone" && !feedback) return null;

    return (
        <>
            {showUndoButton && undo === "changedSince" && (
                <div
                    css={css`
                        padding-left: 13px;
                    `}
                >
                    You have changed this book since then. Undoing this would
                    undo your changes too.
                </div>
            )}
            <div
                css={css`
                    align-self: stretch;
                    display: flex;
                    align-items: center;
                    gap: 4px;
                    padding-left: ${showUndoButton ? 0 : 8}px;
                `}
            >
                {showUndoButton && (
                    <UndoButton message={props.message} busy={props.busy} />
                )}
                {undo === "undone" && (
                    <div
                        css={css`
                            color: ${kChatQuietText};
                            font-size: 12px;
                            padding: 0 5px;
                        `}
                    >
                        Undone
                    </div>
                )}
                {feedback && (
                    <>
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
                    </>
                )}
                {usedOfWeek && (
                    <div
                        data-testid="ai-chat-used-of-week"
                        title="How much of your plan’s weekly limit this took. It includes anything else that you did with the same plan at the same time."
                        css={css`
                            margin-left: auto;
                            text-align: right;
                            color: ${kChatQuietText};
                            font-size: 12px;
                        `}
                    >
                        {usedOfWeek} of week
                    </div>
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
            <div>
                <AiChatPlainWords text={props.message.text} />
            </div>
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
                    {describeAnswer(props.message.answer)}
                </div>
            )}
        </div>
    );
};
