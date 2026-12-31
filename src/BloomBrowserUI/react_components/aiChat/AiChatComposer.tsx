import { css } from "@emotion/react";
import * as React from "react";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import StopRoundedIcon from "@mui/icons-material/StopRounded";
import { IconButton } from "@mui/material";
import {
    kBloomBlue,
    kBloomBlueTextBackground,
    kDarkestBackground,
    kUiFontStack,
} from "../../bloomMaterialUITheme";
import { useMonitorBookSelection } from "../../app/selectedBook";
import { post, postJson } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { AiChatStatus, IUnsent, sendToAi } from "./aiChatConversation";
import { openAiChat } from "./aiChatOpen";
import { kChatBorder, kChatQuietText } from "./aiChatTheme";

// The kinds of picture that both AIs can read.
const kPictureTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

// What the person has typed and pasted and not sent. It is kept out here because the composer goes away
// while the settings show, and with the sidebar.
// Bloom keeps it too, for after a restart.
let unsent: { text: string; images: string[] } = { text: "", images: [] };

// The id of what Bloom has, which is in unsent already.
let idOfTakenBack: string | undefined;

// Put what no AI got before anything that the person has typed since. Does so only once.
function takeBack(givenBack: IUnsent | null | undefined) {
    if (!givenBack || givenBack.id === idOfTakenBack) return;
    idOfTakenBack = givenBack.id;
    unsent = {
        text: [givenBack.text, unsent.text].filter((t) => t).join("\n\n"),
        images: [...givenBack.images, ...unsent.images],
    };
}

// Shows what is in unsent now. Undefined while there is no composer.
let showUnsent: ((andFocus?: boolean) => void) | undefined;

// Put words in the message box, after what the person has typed. They can change them before they send them.
export function addToMessage(words: string) {
    unsent = {
        ...unsent,
        text: [unsent.text, words].filter((t) => t).join("\n"),
    };
    showUnsent?.(true);
}

// Open the Assistant with the beginning of a message, which the person finishes. Does not add what is there already.
export function startMessageToAi(words: string) {
    if (unsent.text.includes(words)) focusMessageBox();
    else addToMessage(words);
    openAiChat();
}

// Let the person type the next message.
export function focusMessageBox() {
    showUnsent?.(true);
}

// Where the person types, and pastes or drops pictures.
export const AiChatComposer: React.FunctionComponent<{
    status: AiChatStatus;
    // Bloom gives this back when it starts, when the person has to choose an AI again, and with a new chat after an AI
    // that ended.
    unsent?: IUnsent | null;
}> = (props) => {
    const [text, setText] = React.useState(() => {
        takeBack(props.unsent);
        return unsent.text;
    });
    // The pictures to send with the text, as data URLs.
    const [images, setImages] = React.useState<string[]>(unsent.images);
    unsent = { text, images };
    const textArea = React.useRef<HTMLTextAreaElement>(null);

    // An effect, because Bloom's answer to a message can come when another composer has taken the place of the one that
    // sent it.
    useMountEffect(() => {
        showUnsent = (andFocus) => {
            setText(unsent.text);
            setImages(unsent.images);
            // The browser puts the cursor at the end of a new text.
            if (andFocus) textArea.current!.focus();
        };
        // The browser puts the cursor before a text that is there from the start.
        const end = textArea.current!.value.length;
        textArea.current!.setSelectionRange(end, end);
        return () => {
            showUnsent = undefined;
        };
    });

    // An effect, because this changes what is kept outside of React. It puts nothing back that is there already.
    const idOfUnsent = props.unsent?.id;
    React.useEffect(() => {
        if (!idOfUnsent || idOfUnsent === idOfTakenBack) return;
        takeBack(props.unsent);
        showUnsent?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the id tells whether it is another
    }, [idOfUnsent]);

    // An effect with a timer, so that Bloom hears of it when the person has stopped typing for a moment.
    React.useEffect(() => {
        const timer = setTimeout(() => {
            idOfTakenBack ??= crypto.randomUUID();
            postJson("aiChat/unsent", { id: idOfTakenBack, text, images });
        }, 500);
        return () => clearTimeout(timer);
    }, [text, images]);

    // While no AI is running, there is nobody to send it to; what the person typed stays here.
    const canSend =
        props.status !== "off" && (text.trim() !== "" || images.length > 0);
    const working = props.status === "working";

    const send = async () => {
        if (!canSend) return;
        setText("");
        setImages([]);
        unsent = { text: "", images: [] };
        textArea.current!.focus();
        if (await sendToAi(text.trim(), images)) return;
        // Give it back, before anything that the person has typed since.
        unsent = {
            text: text + unsent.text,
            images: [...images, ...unsent.images],
        };
        showUnsent?.();
    };

    // Returns whether there were any pictures.
    const addPictures = (data: DataTransfer): boolean => {
        const files = Array.from(data.files).filter((f) =>
            kPictureTypes.includes(f.type),
        );
        files.forEach((file) => {
            const reader = new FileReader();
            reader.onload = () =>
                setImages((old) => [...old, reader.result as string]);
            reader.readAsDataURL(file);
        });
        return files.length > 0;
    };

    return (
        <div
            css={css`
                padding: 8px 12px 12px;
            `}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
                e.preventDefault();
                addPictures(e.dataTransfer);
            }}
        >
            <div
                css={css`
                    border: 1px solid ${kChatBorder};
                    border-radius: 16px;
                    padding: 6px;
                    background: ${kDarkestBackground};
                    &:focus-within {
                        border-color: ${kBloomBlue};
                    }
                `}
            >
                {images.length > 0 && (
                    <div
                        css={css`
                            display: flex;
                            flex-wrap: wrap;
                            gap: 8px;
                            padding: 8px 8px 4px;
                        `}
                    >
                        {images.map((image, index) => (
                            <PastedPicture
                                key={index}
                                src={image}
                                remove={() =>
                                    setImages((old) =>
                                        old.filter((_, i) => i !== index),
                                    )
                                }
                            />
                        ))}
                    </div>
                )}
                <div
                    css={css`
                        display: flex;
                        align-items: flex-end;
                        gap: 4px;
                    `}
                >
                    <textarea
                        ref={textArea}
                        data-testid="ai-chat-input"
                        aria-label="Message"
                        autoFocus={true}
                        rows={1}
                        value={text}
                        placeholder="How can I help?"
                        onChange={(e) => setText(e.target.value)}
                        onPaste={(e) => {
                            if (addPictures(e.clipboardData))
                                e.preventDefault();
                        }}
                        onKeyDown={(e) => {
                            // While an input method is composing, Enter is part of its own work.
                            if (
                                e.key === "Enter" &&
                                !e.shiftKey &&
                                !e.nativeEvent.isComposing
                            ) {
                                e.preventDefault();
                                send();
                            }
                        }}
                        css={css`
                            flex: 1;
                            field-sizing: content;
                            max-height: 160px;
                            resize: none;
                            border: none;
                            outline: none;
                            background: transparent;
                            padding: 6px 8px;
                            font-family: ${kUiFontStack};
                            font-size: 14px;
                            line-height: 20px;
                            color: inherit;
                        `}
                    />
                    {working && (
                        <RoundButton
                            title="Stop"
                            onClick={() => post("aiChat/stop")}
                        >
                            <StopRoundedIcon />
                        </RoundButton>
                    )}
                    {(canSend || !working) && (
                        <RoundButton
                            title="Send"
                            disabled={!canSend}
                            onClick={send}
                        >
                            <ArrowUpwardIcon />
                        </RoundButton>
                    )}
                </div>
            </div>
        </div>
    );
};

// Above the message box: which book the AI will take for "this book" when the person sends the next message.
export const SelectedBook: React.FunctionComponent = () => {
    const title = useMonitorBookSelection().title;
    if (!title) return null;
    return (
        <div
            title={title}
            data-testid="ai-chat-selected-book"
            css={css`
                padding: 4px 20px 0;
                margin-bottom: -4px;
                color: ${kChatQuietText};
                font-size: 12px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            `}
        >
            About: {title}
        </div>
    );
};

const RoundButton: React.FunctionComponent<{
    title: string;
    disabled?: boolean;
    onClick: () => void;
    children: React.ReactNode;
}> = (props) => (
    <IconButton
        aria-label={props.title}
        title={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
        css={css`
            width: 32px;
            height: 32px;
            color: white;
            background: ${kBloomBlueTextBackground};
            &:hover {
                background: ${kBloomBlue};
            }
            &.Mui-disabled {
                color: ${kChatQuietText};
                background: ${kChatBorder};
            }
            svg {
                font-size: 20px;
            }
        `}
    >
        {props.children}
    </IconButton>
);

const PastedPicture: React.FunctionComponent<{
    src: string;
    remove: () => void;
}> = (props) => (
    <div
        css={css`
            position: relative;
        `}
    >
        <img
            src={props.src}
            alt=""
            css={css`
                display: block;
                width: 64px;
                height: 64px;
                object-fit: cover;
                border-radius: 12px;
            `}
        />
        <IconButton
            aria-label="Remove picture"
            onClick={props.remove}
            css={css`
                position: absolute;
                top: -6px;
                right: -6px;
                padding: 2px;
                color: white;
                background: #3c4043;
                &:hover {
                    background: black;
                }
                svg {
                    font-size: 14px;
                }
            `}
        >
            <CloseIcon />
        </IconButton>
    </div>
);
